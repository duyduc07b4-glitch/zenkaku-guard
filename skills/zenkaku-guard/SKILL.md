---
name: zenkaku-guard
description: "Find full-width (zenkaku) characters hiding in code and config files — U+3000 ideographic spaces and full-width ASCII lookalikes such as ３, ： or ｉｆ, usually typed while a Japanese IME was active — and optionally auto-fix them. Use when scanning a repository or CI pipeline, or when a shell, YAML, or Python file fails with errors that point everywhere except the invisible culprit. Never treat legitimate Japanese prose as a finding: kanji, kana, and Japanese punctuation are not targets."
---

# zenkaku-guard

`zenkaku-guard` scans a repository for full-width characters sitting
**in code positions**: the ideographic space (U+3000), full-width ASCII
variants (U+FF01–U+FF5E), and full-width signs (U+FFE0–U+FFE6). These
characters look identical to their half-width equivalents, so a stray
`　` in a shell startup file or a `３００` in a numeric literal produces
parse and build errors that never name the real cause. A small built-in
lexer classifies each hit as *code*, *string*, or *comment*, so
Japanese UI text inside string literals is not a false positive.

Requires Node.js ≥ 18. Zero dependencies; run it in place from a clone
of the repository. It also ships as a GitHub Action (see the README).

## When to use

- A shell profile, YAML file, or Python file fails with unexplained
  errors after being edited on a machine with a Japanese IME.
- As a CI gate for repositories edited by people who type Japanese.
- A one-off audit of dotfiles and config files nobody has opened in
  months — exactly where these characters hide.

## When NOT to use

- Japanese prose (Markdown, documents): full-width punctuation is
  correct there, and prose formats are skipped by default.
- Shift_JIS / EUC-JP files: input is read as UTF-8 only; files
  containing NUL bytes are skipped as binary.

## Commands

Run from the repository clone:

```bash
node src/cli.js .                  # scan the current directory, text report
node src/cli.js --format json .    # machine-readable report (sarif is also supported)
node src/cli.js --fix .            # rewrite every safely fixable character in place
```

Exit codes: `0` clean · `1` findings · `2` usage or I/O error.

Example report:

```
app.yaml
  2:1  error  full-width '　' (U+3000) in code — did you mean ' '?

limit.js
  1:15  error  full-width '３' (U+FF13) in code — did you mean '3'?
```

## Verified behavior (smoke-tested 30/11/2026, fictional files)

- A JS file containing `const limit = ３００;` was reported with all
  three full-width digits in code, each with its half-width
  suggestion; a Japanese string literal in the same file was **not**
  flagged.
- A YAML file indented with U+3000 was reported as
  `full-width '　' (U+3000) in code — did you mean ' '?`; the scan
  exited 1 with 4 findings across the 2 files.
- `--format json` printed the same findings with line, column, code
  point, kind, and fixability per hit.
- `--fix` rewrote `３００` to `300` and the ideographic space to a
  regular space, left the Japanese string untouched, and a rescan
  exited 0.

## Guarantees (enforced by tests)

1. Kanji, kana, and Japanese punctuation are never flagged — they are
   legitimate text, not ASCII lookalikes.
2. Full-width signs (U+FFE0–U+FFE6) are reported but **never**
   auto-fixed — the right replacement is ambiguous.
3. `--fix` rewrites only the positions that were reported, and only
   characters with an unambiguous half-width equivalent.
4. Rare legitimate cases can be silenced with inline suppressions
   (`zenkaku-guard-disable-line`, `-disable-next-line`,
   `-disable-file`).

## Limitations

Honest list:

- Regex-literal detection is a heuristic (the usual previous-token
  rules); pathological code can confuse it.
- YAML plain (unquoted) scalars and HTML/Vue text nodes are treated
  as code — Japanese prose in those positions may be flagged. Use
  `--ignore` or suppression comments there.
- Shift_JIS / EUC-JP files are not decoded; input is read as UTF-8.
