import {
  isFullWidthTarget,
  isAutoFixable,
  formatCodePoint,
  toHalfWidth,
} from './chars.js';

/**
 * A lightweight, language-agnostic lexer that classifies every character of a
 * source file as `code`, `string` or `comment`, then reports full-width
 * characters together with their position class.
 *
 * It understands, across most C-like / scripting / config languages:
 *   - 'single', "double" and `template` strings (template ${...} nests code)
 *   - Python-style '''triple''' and """triple""" strings
 *   - // line comments, # line comments (shell / Python / Ruby / YAML ...)
 *   - block comments
 *   - regular-expression literals (heuristic, based on the previous token)
 *
 * Known limitations (documented in the README): regex detection is a
 * heuristic, HTML/Vue text nodes are treated as code, and YAML plain
 * (unquoted) scalars are treated as code.
 */

const REGEX_PREFIX_CHARS = new Set([
  '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';',
  '+', '-', '*', '%', '<', '>', '^', '~',
]);
const REGEX_PREFIX_WORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete',
  'void', 'case', 'do', 'else', 'yield', 'await',
]);

const DISABLE_FILE = 'zenkaku-guard-disable-file';
const DISABLE_LINE = 'zenkaku-guard-disable-line';
const DISABLE_NEXT_LINE = 'zenkaku-guard-disable-next-line';

/**
 * @typedef {Object} Finding
 * @property {number} line      1-based line number
 * @property {number} column    1-based column, counted in code points
 * @property {number} offset    UTF-16 offset into the source text
 * @property {string} char      the offending character
 * @property {number} codePoint its code point
 * @property {'code'|'string'|'comment'} kind  position classification
 * @property {boolean} fixable  has a safe half-width replacement
 */

/**
 * Compute the set of 1-based line numbers suppressed by inline directives.
 * @param {string[]} lines
 * @returns {{fileDisabled: boolean, suppressed: Set<number>}}
 */
function computeSuppressions(lines) {
  const suppressed = new Set();
  let fileDisabled = false;
  for (let idx = 0; idx < lines.length; idx++) {
    const text = lines[idx];
    const lineNo = idx + 1;
    if (idx < 5 && text.includes(DISABLE_FILE)) fileDisabled = true;
    if (text.includes(DISABLE_LINE)) suppressed.add(lineNo);
    if (text.includes(DISABLE_NEXT_LINE)) suppressed.add(lineNo + 1);
  }
  return { fileDisabled, suppressed };
}

/**
 * Scan one file's text.
 *
 * @param {string} text
 * @param {{includeStrings?: boolean, includeComments?: boolean}} [options]
 * @returns {Finding[]} findings in the position classes selected by options
 *   (code positions are always included).
 */
export function scanText(text, options = {}) {
  const includeStrings = options.includeStrings === true;
  const includeComments = options.includeComments === true;

  const lines = text.split('\n');
  const { fileDisabled, suppressed } = computeSuppressions(lines);
  if (fileDisabled) return [];

  /** @type {Finding[]} */
  const findings = [];

  // Lexer state.
  let mode = 'code'; // code | sq | dq | tpl | regex | lineComment | blockComment
  let triple = false; // inside a ''' or """ string
  // Stack for template literals: entries { braceDepth } for ${ ... } blocks.
  const tplStack = [];
  let regexCharClass = false;
  // Previous-token tracking for the regex/division heuristic.
  let currentWord = '';
  /** @type {''|'value'|'operator'|'keyword'} */
  let lastToken = '';
  let lastOpChar = '';

  let line = 1;
  let column = 1; // in code points
  let i = 0;
  const n = text.length;

  const kindForMode = (m) => {
    if (m === 'code') return 'code';
    if (m === 'lineComment' || m === 'blockComment') return 'comment';
    return 'string'; // sq, dq, tpl, regex
  };

  const regexAllowedHere = () => {
    if (lastToken === '' || lastToken === 'keyword') return true;
    if (lastToken === 'operator') return REGEX_PREFIX_CHARS.has(lastOpChar);
    return false; // after a value, '/' is division
  };

  const flushWord = () => {
    if (currentWord === '') return;
    lastToken = REGEX_PREFIX_WORDS.has(currentWord) ? 'keyword' : 'value';
    currentWord = '';
  };

  const noteCodeChar = (ch) => {
    if (/[A-Za-z0-9_$]/.test(ch)) {
      currentWord += ch;
      return;
    }
    flushWord();
    if (/\s/.test(ch)) return;
    if (ch === ')' || ch === ']') {
      lastToken = 'value';
      return;
    }
    lastToken = 'operator';
    lastOpChar = ch;
  };

  /** Skip an escaped character inside a string/regex. Returns true if consumed. */
  const skipEscaped = () => {
    // current char is a backslash; caller has already advanced past nothing.
    column += 1;
    i += 1;
    if (i < n) {
      if (text[i] === '\n') {
        line += 1;
        column = 1;
        i += 1;
      } else {
        const cp = text.codePointAt(i);
        column += 1;
        i += cp > 0xffff ? 2 : 1;
      }
    }
    return true;
  };

  while (i < n) {
    const cp = text.codePointAt(i);
    const chLen = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + chLen);
    const next = i + chLen < n ? text[i + chLen] : '';
    const next2 = i + chLen + 1 < n ? text[i + chLen + 1] : '';

    // --- record findings -------------------------------------------------
    if (isFullWidthTarget(cp) && !suppressed.has(line)) {
      const kind = kindForMode(mode);
      if (
        kind === 'code' ||
        (kind === 'string' && includeStrings) ||
        (kind === 'comment' && includeComments)
      ) {
        findings.push({
          line,
          column,
          offset: i,
          char: ch,
          codePoint: cp,
          codePointLabel: formatCodePoint(cp),
          kind,
          fixable: isAutoFixable(cp),
        });
      }
    }

    // --- newline bookkeeping ---------------------------------------------
    if (ch === '\n') {
      if (mode === 'lineComment' || mode === 'regex') mode = 'code';
      line += 1;
      column = 1;
      i += chLen;
      continue;
    }

    // --- state machine -----------------------------------------------------
    switch (mode) {
      case 'code': {
        if (ch === '/' && next === '/') {
          mode = 'lineComment';
        } else if (ch === '/' && next === '*') {
          mode = 'blockComment';
        } else if (
          ch === '#' &&
          (column === 1 || /\s/.test(text[i - 1] ?? ' '))
        ) {
          mode = 'lineComment';
        } else if (ch === "'" || ch === '"') {
          flushWord();
          triple = next === ch && next2 === ch;
          mode = ch === "'" ? 'sq' : 'dq';
        } else if (ch === '`') {
          flushWord();
          mode = 'tpl';
        } else if (ch === '/' && regexAllowedHere()) {
          mode = 'regex';
          regexCharClass = false;
        } else if (ch === '}' && tplStack.length > 0) {
          const top = tplStack[tplStack.length - 1];
          if (top.braceDepth === 0) {
            tplStack.pop();
            mode = 'tpl';
          } else {
            top.braceDepth -= 1;
            noteCodeChar(ch);
          }
        } else if (ch === '{' && tplStack.length > 0) {
          tplStack[tplStack.length - 1].braceDepth += 1;
          noteCodeChar(ch);
        } else {
          noteCodeChar(ch);
        }
        break;
      }
      case 'sq':
      case 'dq': {
        const quote = mode === 'sq' ? "'" : '"';
        if (ch === '\\') {
          skipEscaped();
          continue;
        }
        if (triple) {
          if (ch === quote && next === quote && next2 === quote) {
            mode = 'code';
            triple = false;
            lastToken = 'value';
            column += 3;
            i += 3;
            continue;
          }
        } else if (ch === quote) {
          mode = 'code';
          lastToken = 'value';
        }
        break;
      }
      case 'tpl': {
        if (ch === '\\') {
          skipEscaped();
          continue;
        }
        if (ch === '`') {
          mode = 'code';
          lastToken = 'value';
        } else if (ch === '$' && next === '{') {
          tplStack.push({ braceDepth: 0 });
          mode = 'code';
          lastToken = '';
          currentWord = '';
          column += 2;
          i += 2;
          continue;
        }
        break;
      }
      case 'regex': {
        if (ch === '\\') {
          skipEscaped();
          continue;
        }
        if (ch === '[') regexCharClass = true;
        else if (ch === ']') regexCharClass = false;
        else if (ch === '/' && !regexCharClass) {
          mode = 'code';
          lastToken = 'value';
        }
        break;
      }
      case 'lineComment': {
        break; // ends at newline, handled above
      }
      case 'blockComment': {
        if (ch === '*' && next === '/') {
          mode = 'code';
          column += 2;
          i += 2;
          continue;
        }
        break;
      }
    }

    column += 1;
    i += chLen;
  }

  return findings;
}

/**
 * Apply safe auto-fixes: replace every *reported* fixable character with its
 * half-width equivalent. Positions come from a fresh scan, so the same
 * options must be passed as for the scan whose findings should be fixed.
 *
 * @param {string} text
 * @param {{includeStrings?: boolean, includeComments?: boolean}} [options]
 * @returns {{text: string, fixedCount: number}}
 */
export function fixText(text, options = {}) {
  const findings = scanText(text, options).filter((f) => f.fixable);
  if (findings.length === 0) return { text, fixedCount: 0 };

  let out = '';
  let cursor = 0;
  for (const f of findings) {
    out += text.slice(cursor, f.offset);
    out += toHalfWidth(f.codePoint);
    cursor = f.offset + f.char.length;
  }
  out += text.slice(cursor);
  return { text: out, fixedCount: findings.length };
}
