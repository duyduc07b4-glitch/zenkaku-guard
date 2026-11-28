import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.js');

function runCli(args, cwd) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
}

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'zenkaku-guard-'));
  mkdirSync(join(dir, 'src'));
  // A shell-style file with the classic bug: U+3000 after a command.
  writeFileSync(join(dir, 'src', 'setup.sh'), 'echo hello　\necho done\n');
  // A JS file: full-width digit in code, legitimate Japanese in a string.
  writeFileSync(
    join(dir, 'src', 'app.js'),
    'const label = "東京";\nconst retries = ３;\n',
  );
  // A clean file.
  writeFileSync(join(dir, 'src', 'clean.py'), 'print("ok")\n');
  // A Markdown file with Japanese prose: not scanned by default.
  writeFileSync(join(dir, 'README.md'), '# 説明　文\n');
  return dir;
}

test('CLI exits 1 and reports findings in text format', () => {
  const dir = makeFixture();
  const res = runCli(['.'], dir);
  assert.equal(res.status, 1);
  assert.match(res.stdout, /setup\.sh/);
  assert.match(res.stdout, /app\.js/);
  assert.match(res.stderr, /2 full-width character\(s\)/);
});

test('CLI exits 0 on a clean tree', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zenkaku-guard-clean-'));
  writeFileSync(join(dir, 'a.js'), 'const x = 1;\n');
  const res = runCli(['.'], dir);
  assert.equal(res.status, 0);
});

test('CLI JSON output parses and counts findings', () => {
  const dir = makeFixture();
  const res = runCli(['--format', 'json', '.'], dir);
  assert.equal(res.status, 1);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.count, 2);
  const appJs = parsed.files.find((f) => f.path.endsWith('app.js'));
  assert.equal(appJs.findings[0].codePoint, 'U+FF13');
  assert.equal(appJs.findings[0].kind, 'code');
});

test('CLI SARIF output has the expected shape', () => {
  const dir = makeFixture();
  const res = runCli(['--format', 'sarif', '.'], dir);
  const sarif = JSON.parse(res.stdout);
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results.length, 2);
  assert.equal(
    sarif.runs[0].results[0].ruleId,
    'zenkaku-guard/full-width-char',
  );
});

test('CLI --fix rewrites files and then reports clean', () => {
  const dir = makeFixture();
  const res = runCli(['--fix', '.'], dir);
  assert.equal(res.status, 0);
  assert.equal(
    readFileSync(join(dir, 'src', 'app.js'), 'utf8'),
    'const label = "東京";\nconst retries = 3;\n',
  );
  assert.equal(
    readFileSync(join(dir, 'src', 'setup.sh'), 'utf8'),
    'echo hello \necho done\n',
  );
  const again = runCli(['.'], dir);
  assert.equal(again.status, 0);
});

test('CLI --ignore skips matching paths', () => {
  const dir = makeFixture();
  const res = runCli(['--ignore', 'src/setup.sh', '.'], dir);
  assert.equal(res.status, 1);
  assert.doesNotMatch(res.stdout, /setup\.sh/);
  assert.match(res.stderr, /1 full-width character\(s\)/);
});

test('CLI --no-fail exits 0 despite findings', () => {
  const dir = makeFixture();
  const res = runCli(['--no-fail', '.'], dir);
  assert.equal(res.status, 0);
});

test('CLI reads .zenkaku-guard.json config', () => {
  const dir = makeFixture();
  writeFileSync(
    join(dir, '.zenkaku-guard.json'),
    JSON.stringify({ ignore: ['src/app.js', 'src/setup.sh'] }),
  );
  const res = runCli(['.'], dir);
  assert.equal(res.status, 0);
});

test('CLI --help and --version work', () => {
  const help = execFileSync(process.execPath, [CLI, '--help'], {
    encoding: 'utf8',
  });
  assert.match(help, /zenkaku-guard/);
  const version = execFileSync(process.execPath, [CLI, '--version'], {
    encoding: 'utf8',
  });
  assert.match(version, /^0\.1\.0/);
});
