import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixText } from '../src/scanner.js';

test('fix replaces full-width digits in code with ASCII', () => {
  const { text, fixedCount } = fixText('const x = １２３;');
  assert.equal(text, 'const x = 123;');
  assert.equal(fixedCount, 3);
});

test('fix converts ideographic space indentation to a space', () => {
  const { text, fixedCount } = fixText('if (ok) {\n　return 1;\n}');
  assert.equal(text, 'if (ok) {\n return 1;\n}');
  assert.equal(fixedCount, 1);
});

test('fix leaves string contents untouched by default', () => {
  const src = 'const s = "価格は　３００円"; const n = ３;';
  const { text, fixedCount } = fixText(src);
  assert.equal(text, 'const s = "価格は　３００円"; const n = 3;');
  assert.equal(fixedCount, 1);
});

test('fix touches strings only when includeStrings is set', () => {
  const src = 'const s = "　";';
  assert.equal(fixText(src).fixedCount, 0);
  const { text, fixedCount } = fixText(src, { includeStrings: true });
  assert.equal(text, 'const s = " ";');
  assert.equal(fixedCount, 1);
});

test('fix never rewrites non-fixable characters (U+FFE5)', () => {
  const { text, fixedCount } = fixText('const p = ￥100;');
  assert.equal(text, 'const p = ￥100;');
  assert.equal(fixedCount, 0);
});

test('fix is idempotent on clean text', () => {
  const src = 'const x = 123; // fine';
  const { text, fixedCount } = fixText(src);
  assert.equal(text, src);
  assert.equal(fixedCount, 0);
});
