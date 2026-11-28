# zenkaku-guard

**Find full-width (zenkaku) characters hiding in your code — before they break your shell, your YAML, or your build.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

A full-width space (`　`, U+3000) looks exactly like a regular space. A full-width digit (`３`) looks exactly like `3`. When they slip into code or config files — usually while a Japanese IME is active — parsers, shells and compilers fail with errors that point everywhere except at the invisible culprit.

Real example, from a developer's `.zprofile` (October 2026):

```sh
eval "$(/opt/homebrew/bin/brew shellenv)"　
#                                        ^ U+3000 here
# => (eval):8: command not found: 　   ...on every shell start
```

`zenkaku-guard` scans your repository and reports these characters **in code positions**, distinguishes them from legitimate Japanese text in strings and comments, and can fix them automatically. It runs anywhere Node runs, and as a GitHub Action in CI.

## What it catches

| Character | Code point | Example bug |
|---|---|---|
| Ideographic space | U+3000 | Broken shell startup files, bad YAML indentation, Python `IndentationError` mysteries |
| Full-width ASCII variants | U+FF01–U+FF5E | `３００` in a numeric literal, `ｉｆ` as a keyword, full-width `：` in config |
| Full-width signs | U+FFE0–U+FFE6 | `￥` where a backslash/yen was meant (reported, never auto-fixed — the right replacement is ambiguous) |

Kanji, kana and Japanese punctuation are **never** flagged — they are legitimate text, not ASCII lookalikes.

## Features

- **Position-aware** — a small built-in lexer classifies each hit as *code*, *string* or *comment* (including template literals, regex literals, Python triple-quoted strings, `#` / `//` / `/* */` comments). Japanese UI text in your strings is not a false positive.
- **Safe auto-fix** (`--fix`) — rewrites only the positions that were reported, and only characters with an unambiguous half-width equivalent.
- **CI-native** — exit codes, JSON output, and **SARIF** output for GitHub code scanning.
- **Zero dependencies**, Node ≥ 18. Fast enough to run on every PR.
- **Inline suppressions** for the rare legitimate case.
- Ships with a **GitHub Action** (`action.yml`) — free to list on the Marketplace.

## Quick start

### CLI

```sh
# scan the current directory (no install)
npx zenkaku-guard .

# or install it in your project
npm install --save-dev zenkaku-guard
npx zenkaku-guard src/ config/

# auto-fix everything safely fixable
npx zenkaku-guard --fix .
```

Example output:

```
config/app.yaml
  2:1  error  full-width '　' (U+3000) in code — did you mean ' '?

limit.js
  1:13  error  full-width '１' (U+FF11) in code — did you mean '1'?
```

### GitHub Action

```yaml
name: zenkaku
on: [push, pull_request]
jobs:
  guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: duyduc07b4-glitch/zenkaku-guard@v1
```

With SARIF upload to code scanning:

```yaml
      - uses: duyduc07b4-glitch/zenkaku-guard@v1
        with:
          format: sarif
        # then upload the SARIF with github/codeql-action/upload-sarif
```

## Options

| Flag | Description |
|---|---|
| `--format <text\|json\|sarif>` | Output format (default: `text`) |
| `--fix` | Rewrite files, replacing reported fixable characters |
| `--include-strings` | Also report full-width characters inside string literals |
| `--include-comments` | Also report full-width characters inside comments |
| `--ext <a,b,c>` | File extensions to scan (overrides the built-in code/config set) |
| `--ignore <glob>` | Skip paths matching this glob (repeatable) |
| `--config <file>` | Config file (default: `.zenkaku-guard.json` in the cwd) |
| `--no-fail` | Exit 0 even when findings exist |
| `--quiet` | Print only the summary |

Exit codes: `0` clean · `1` findings · `2` usage or I/O error.

By default, code and config files are scanned (`.js`, `.ts`, `.py`, `.yaml`, `.sh`, `Dockerfile`, `.zshrc`, `.zprofile`, `.env`, …). Prose formats such as Markdown are skipped on purpose: full-width punctuation is correct in Japanese prose.

### Config file

`.zenkaku-guard.json`:

```json
{
  "ignore": ["fixtures/**", "src/legacy/**"],
  "extensions": ["js", "ts", "yaml"],
  "includeStrings": false,
  "includeComments": false
}
```

### Suppression comments

```js
const a = １; // zenkaku-guard-disable-line
// zenkaku-guard-disable-next-line
const b = ２;
// zenkaku-guard-disable-file   (within the first 5 lines: skip the file)
```

## How is this different from editor extensions?

Editor extensions (for example the excellent *zenkaku* VS Code extension, 750k+ installs) highlight full-width spaces **in the file you are looking at, in your editor**. zenkaku-guard is the missing CI half:

- scans the **whole repository**, including files nobody opens for months (dotfiles, YAML, shell scripts);
- understands **context**, so Japanese string content doesn't drown you in false positives;
- **fails the build** and emits SARIF for code scanning;
- **fixes** findings mechanically with `--fix`.

## Known limitations

- Regex-literal detection is a heuristic (the usual previous-token rules); pathological code can confuse it.
- YAML plain (unquoted) scalars and HTML/Vue text nodes are treated as code — Japanese prose in those positions may be flagged. Use `--ignore` or suppression comments there.
- Shift_JIS / EUC-JP files are not decoded; input is read as UTF-8 (files containing NUL bytes are skipped as binary).

## Roadmap

- v0.2 — editorconfig awareness, `--staged` mode for pre-commit hooks
- v0.3 — VS Code extension reusing the same engine
- v1.0 — additional invisible-character rules (zero-width spaces, NBSP, homoglyphs) as an opt-in ruleset

## Contributing

Issues and pull requests are welcome. Please run `npm test` before submitting — the test suite covers the lexer, the fixer and the CLI end to end.

## Sponsors

If zenkaku-guard saved you a debugging session, consider [sponsoring](https://github.com/sponsors/) its maintenance. Sponsors keep the tool free and dependency-less for everyone.

## License

[MIT](LICENSE)
