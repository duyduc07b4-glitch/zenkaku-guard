import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanText } from '../src/scanner.js';

// Full-width characters used below, written as escapes on purpose:
// 　 = ideographic space, ２ = full-width digit two,
// １ = full-width digit one, ａ = full-width latin small a

test('flags a full-width digit in a code position', () => {
  const findings = scanText('const x = 1２;');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'code');
  assert.equal(findings[0].codePoint, 0xff12);
  assert.equal(findings[0].line, 1);
  assert.equal(findings[0].column, 12);
  assert.equal(findings[0].fixable, true);
});

test('flags ideographic space used as indentation', () => {
  const findings = scanText('def f():\n　　return 1\n');
  assert.equal(findings.length, 2);
  assert.ok(findings.every((f) => f.codePoint === 0x3000 && f.kind === 'code'));
  assert.equal(findings[0].line, 2);
  assert.equal(findings[0].column, 1);
  assert.equal(findings[1].column, 2);
});

test('does not flag full-width characters inside strings by default', () => {
  const src = 'const s = "住所は　東京です";';
  assert.equal(scanText(src).length, 0);
});

test('flags string contents when includeStrings is set', () => {
  const src = 'const s = "住所は　東京です";';
  const findings = scanText(src, { includeStrings: true });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'string');
});

test('does not flag comments by default; flags them with includeComments', () => {
  const src = '// total: １２３\nconst a = 1; /* note ４ */';
  assert.equal(scanText(src).length, 0);
  const findings = scanText(src, { includeComments: true });
  assert.equal(findings.length, 4);
  assert.ok(findings.every((f) => f.kind === 'comment'));
});

test('tracks block comments across lines', () => {
  const src = '/* first line\nsecond ５ line */\nconst ok = 1;';
  const findings = scanText(src, { includeComments: true });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 2);
});

test('code inside template literal ${} is code; literal text is string', () => {
  const src = 'const t = `値段は ${price + １} 円`;';
  const findings = scanText(src);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'code');
  assert.equal(findings[0].codePoint, 0xff11);
});

test('full-width characters inside a regex literal count as string', () => {
  const src = 'const re = /[０-９]+/g;';
  assert.equal(scanText(src).length, 0);
  const findings = scanText(src, { includeStrings: true });
  assert.equal(findings.length, 2);
  assert.ok(findings.every((f) => f.kind === 'string'));
});

test('division is not mistaken for a regex literal', () => {
  const src = 'const q = a / b / ２;';
  const findings = scanText(src);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, 'code');
});

test('hash comments (python / shell / yaml) are comments', () => {
  const src = 'x = 1  # 合計は　３\n';
  assert.equal(scanText(src).length, 0);
  const findings = scanText(src, { includeComments: true });
  assert.equal(findings.length, 2); // U+3000 and full-width 3
});

test('python triple-quoted strings are strings', () => {
  const src = 's = """説明　文"""\ny = ２';
  const findings = scanText(src);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 2);
  assert.equal(findings[0].kind, 'code');
});

test('escaped quotes do not end a string early', () => {
  const src = 'const s = "a\\"　b"; const x = ３;';
  const findings = scanText(src);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].codePoint, 0xff13);
});

test('inline suppression directives work', () => {
  const src = [
    'const a = １; // zenkaku-guard-disable-line',
    '// zenkaku-guard-disable-next-line',
    'const b = ２;',
    'const c = ３;',
  ].join('\n');
  const findings = scanText(src);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 4);
});

test('file-level suppression directive works', () => {
  const src = '// zenkaku-guard-disable-file\nconst a = １;';
  assert.equal(scanText(src).length, 0);
});

test('full-width signs U+FFE0-U+FFE6 are reported but not fixable', () => {
  const findings = scanText('const price = ￥100;');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].codePoint, 0xffe5);
  assert.equal(findings[0].fixable, false);
});

test('legitimate Japanese prose characters are not targets', () => {
  // Kanji, kana and Japanese punctuation are not full-width ASCII variants.
  const src = 'const label = "東京"; // ラベル';
  assert.equal(scanText(src).length, 0);
  assert.equal(scanText(src, { includeStrings: true, includeComments: true }).length, 0);
});
