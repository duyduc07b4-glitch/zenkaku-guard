#!/usr/bin/env node
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { scanText, fixText } from './scanner.js';
import { collectFiles, readTextFile, DEFAULT_EXTENSIONS } from './walk.js';
import { formatText, formatJson, formatSarif } from './formatters.js';

const VERSION = '0.1.0';

const HELP = `zenkaku-guard ${VERSION} — find full-width (zenkaku) characters hiding in code.

Usage:
  zenkaku-guard [options] [path ...]        (default path: .)

Options:
  --format <text|json|sarif>   Output format (default: text)
  --fix                        Rewrite files, replacing reported fixable
                               characters with their half-width equivalents
  --include-strings            Also report full-width chars inside strings
  --include-comments           Also report full-width chars inside comments
  --ext <a,b,c>                File extensions to scan (overrides defaults)
  --ignore <glob>              Skip paths matching this glob (repeatable)
  --config <file>              Config file (default: .zenkaku-guard.json)
  --no-fail                    Exit 0 even when findings exist
  --quiet                      Print only the summary line
  -h, --help                   Show this help
  -v, --version                Show version

Exit codes: 0 = clean, 1 = findings, 2 = usage or I/O error.

Inline suppressions:
  zenkaku-guard-disable-line        suppress findings on this line
  zenkaku-guard-disable-next-line   suppress findings on the next line
  zenkaku-guard-disable-file        (in the first 5 lines) skip the file
`;

function parseArgs(argv) {
  const opts = {
    paths: [],
    format: 'text',
    fix: false,
    includeStrings: false,
    includeComments: false,
    extensions: null,
    ignore: [],
    config: null,
    noFail: false,
    quiet: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        console.log(HELP);
        process.exit(0);
        break;
      case '-v':
      case '--version':
        console.log(VERSION);
        process.exit(0);
        break;
      case '--format':
        opts.format = argv[++i];
        break;
      case '--fix':
        opts.fix = true;
        break;
      case '--include-strings':
        opts.includeStrings = true;
        break;
      case '--include-comments':
        opts.includeComments = true;
        break;
      case '--ext':
        opts.extensions = new Set(
          (argv[++i] || '')
            .split(',')
            .map((s) => s.trim().replace(/^\./, '').toLowerCase())
            .filter(Boolean),
        );
        break;
      case '--ignore':
        opts.ignore.push(argv[++i]);
        break;
      case '--config':
        opts.config = argv[++i];
        break;
      case '--no-fail':
        opts.noFail = true;
        break;
      case '--quiet':
        opts.quiet = true;
        break;
      default:
        if (a && a.startsWith('-')) {
          console.error(`zenkaku-guard: unknown option: ${a}`);
          process.exit(2);
        }
        if (a) opts.paths.push(a);
    }
  }
  return opts;
}

/** When running as a GitHub Action, read inputs from INPUT_* env vars. */
function applyActionInputs(opts) {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const env = (name) => process.env[name];
  if (opts.paths.length === 0 && env('INPUT_PATH')) {
    opts.paths = env('INPUT_PATH').split(/\s+/).filter(Boolean);
  }
  if (env('INPUT_FORMAT')) opts.format = env('INPUT_FORMAT');
  if (env('INPUT_INCLUDE-STRINGS') === 'true') opts.includeStrings = true;
  if (env('INPUT_INCLUDE-COMMENTS') === 'true') opts.includeComments = true;
  if (env('INPUT_FAIL-ON-FINDINGS') === 'false') opts.noFail = true;
}

function loadConfig(opts) {
  const configPath = opts.config
    ? resolve(opts.config)
    : resolve(process.cwd(), '.zenkaku-guard.json');
  if (!existsSync(configPath)) return;
  let cfg;
  try {
    cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (err) {
    console.error(`zenkaku-guard: cannot parse config ${configPath}: ${err.message}`);
    process.exit(2);
  }
  if (Array.isArray(cfg.ignore)) opts.ignore.push(...cfg.ignore);
  if (Array.isArray(cfg.extensions) && opts.extensions === null) {
    opts.extensions = new Set(
      cfg.extensions.map((s) => String(s).replace(/^\./, '').toLowerCase()),
    );
  }
  if (cfg.includeStrings === true) opts.includeStrings = true;
  if (cfg.includeComments === true) opts.includeComments = true;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  applyActionInputs(opts);
  loadConfig(opts);

  if (!['text', 'json', 'sarif'].includes(opts.format)) {
    console.error(`zenkaku-guard: invalid --format: ${opts.format}`);
    process.exit(2);
  }

  const roots = (opts.paths.length > 0 ? opts.paths : ['.']).map((p) =>
    resolve(p),
  );
  const files = collectFiles(roots, {
    extensions: opts.extensions ?? DEFAULT_EXTENSIONS,
    ignore: opts.ignore,
  });

  const scanOptions = {
    includeStrings: opts.includeStrings,
    includeComments: opts.includeComments,
  };

  const results = [];
  let totalFindings = 0;
  let totalFixed = 0;

  for (const absPath of files) {
    let text;
    try {
      text = readTextFile(absPath);
    } catch {
      continue;
    }
    if (text === null) continue; // binary

    if (opts.fix) {
      const { text: fixedText, fixedCount } = fixText(text, scanOptions);
      if (fixedCount > 0) {
        writeFileSync(absPath, fixedText);
        totalFixed += fixedCount;
        text = fixedText;
      }
    }

    const findings = scanText(text, scanOptions);
    totalFindings += findings.length;
    results.push({
      path: relative(process.cwd(), absPath) || absPath,
      findings,
    });
  }

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `findings-count=${totalFindings}\n`);
  }

  if (!opts.quiet) {
    if (opts.format === 'json') console.log(formatJson(results));
    else if (opts.format === 'sarif') console.log(formatSarif(results, VERSION));
    else {
      const body = formatText(results);
      if (body) console.log(body);
    }
  }

  const scannedCount = results.length;
  if (totalFindings > 0) {
    console.error(
      `zenkaku-guard: ${totalFindings} full-width character(s) in ${results.filter((r) => r.findings.length > 0).length} file(s) (${scannedCount} scanned)`,
    );
  } else if (!opts.quiet || opts.format === 'text') {
    console.error(`zenkaku-guard: no findings (${scannedCount} file(s) scanned)`);
  }
  if (totalFixed > 0) {
    console.error(`zenkaku-guard: auto-fixed ${totalFixed} character(s)`);
  }

  process.exit(totalFindings > 0 && !opts.noFail ? 1 : 0);
}

main();
