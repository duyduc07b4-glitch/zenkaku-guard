import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative, basename, extname } from 'node:path';

/** Directories never descended into by default. */
export const DEFAULT_IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '.cache',
  'vendor',
  '__pycache__',
]);

/**
 * Extensions scanned by default: code and config files, where a full-width
 * character in a code position is virtually always a bug. Prose formats
 * (Markdown, plain text) are excluded because full-width punctuation is
 * legitimate in Japanese prose; add them via `extensions` if you want them.
 */
export const DEFAULT_EXTENSIONS = new Set([
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'mts', 'cts',
  'json', 'yaml', 'yml', 'toml', 'ini', 'env', 'cfg', 'conf',
  'py', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'kts',
  'c', 'h', 'cpp', 'hpp', 'cs', 'swift',
  'sh', 'bash', 'zsh', 'fish', 'ps1',
  'sql', 'css', 'scss', 'less',
  'groovy', 'gradle', 'lua', 'pl', 'r',
]);

/** Extensionless files that are code/config by name. */
export const DEFAULT_BASENAMES = new Set([
  'Dockerfile',
  'Makefile',
  'Jenkinsfile',
  'Vagrantfile',
  // Shell startup files — the classic home of the U+3000 bug.
  '.zshrc',
  '.zprofile',
  '.zshenv',
  '.bashrc',
  '.bash_profile',
  '.profile',
  '.env',
]);

const MAX_FILE_BYTES = 1_000_000;

/**
 * Convert a simple glob to a RegExp.
 * Supports `**` (any number of path segments), `*` (within a segment) and
 * `?`. A pattern without a slash matches against the file's basename.
 *
 * @param {string} glob
 * @returns {RegExp}
 */
export function globToRegExp(glob) {
  const hasSlash = glob.includes('/');
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(hasSlash ? `^${re}$` : `(^|/)${re}$`);
}

/** @param {string} relPath forward-slash relative path */
export function matchesAnyGlob(relPath, globs) {
  return globs.some((g) => globToRegExp(g).test(relPath));
}

/**
 * Collect scannable files under the given roots (files or directories).
 *
 * @param {string[]} roots
 * @param {{extensions?: Set<string>, ignore?: string[]}} [options]
 * @returns {string[]} absolute file paths
 */
export function collectFiles(roots, options = {}) {
  const extensions = options.extensions ?? DEFAULT_EXTENSIONS;
  const ignore = options.ignore ?? [];
  /** @type {string[]} */
  const out = [];

  const isWanted = (absPath, rootForRel) => {
    const rel = relative(rootForRel, absPath).split('\\').join('/');
    if (ignore.length > 0 && matchesAnyGlob(rel, ignore)) return false;
    const ext = extname(absPath).replace('.', '').toLowerCase();
    if (ext !== '') return extensions.has(ext);
    return DEFAULT_BASENAMES.has(basename(absPath));
  };

  const visit = (absPath, rootForRel) => {
    let st;
    try {
      st = statSync(absPath);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      if (DEFAULT_IGNORE_DIRS.has(basename(absPath))) return;
      let entries;
      try {
        entries = readdirSync(absPath);
      } catch {
        return;
      }
      for (const entry of entries) visit(join(absPath, entry), rootForRel);
    } else if (st.isFile()) {
      if (st.size > MAX_FILE_BYTES) return;
      if (isWanted(absPath, rootForRel)) out.push(absPath);
    }
  };

  for (const root of roots) {
    let st;
    try {
      st = statSync(root);
    } catch {
      continue;
    }
    if (st.isFile()) {
      // An explicitly named file is always scanned.
      out.push(root);
    } else {
      visit(root, root);
    }
  }
  return out;
}

/**
 * Read a file as UTF-8 text, or return null when it looks binary.
 * @param {string} absPath
 * @returns {string|null}
 */
export function readTextFile(absPath) {
  const buf = readFileSync(absPath);
  const probe = buf.subarray(0, 8192);
  if (probe.includes(0)) return null; // NUL byte: binary
  return buf.toString('utf8');
}
