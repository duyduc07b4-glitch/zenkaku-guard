import { toHalfWidth } from './chars.js';

/**
 * @typedef {Object} FileResult
 * @property {string} path       path as displayed (relative to cwd)
 * @property {import('./scanner.js').Finding[]} findings
 */

function describeFinding(f) {
  const suggestion = f.fixable
    ? ` — did you mean '${toHalfWidth(f.codePoint)}'?`
    : ' (no safe automatic replacement)';
  return `full-width '${f.char}' (${f.codePointLabel}) in ${f.kind}${suggestion}`;
}

/** Human-readable grouped output. */
export function formatText(results) {
  const lines = [];
  for (const r of results) {
    if (r.findings.length === 0) continue;
    lines.push(r.path);
    for (const f of r.findings) {
      lines.push(`  ${f.line}:${f.column}  error  ${describeFinding(f)}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** Machine-readable JSON output. */
export function formatJson(results) {
  const files = results
    .filter((r) => r.findings.length > 0)
    .map((r) => ({
      path: r.path,
      findings: r.findings.map((f) => ({
        line: f.line,
        column: f.column,
        char: f.char,
        codePoint: f.codePointLabel,
        kind: f.kind,
        fixable: f.fixable,
        suggestion: f.fixable ? toHalfWidth(f.codePoint) : null,
      })),
    }));
  const count = files.reduce((sum, f) => sum + f.findings.length, 0);
  return JSON.stringify({ count, files }, null, 2);
}

/** SARIF 2.1.0 output, for GitHub code scanning and other SARIF consumers. */
export function formatSarif(results, version) {
  const sarifResults = [];
  for (const r of results) {
    for (const f of r.findings) {
      sarifResults.push({
        ruleId: 'zenkaku-guard/full-width-char',
        level: 'error',
        message: { text: describeFinding(f) },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: r.path.split('\\').join('/') },
              region: {
                startLine: f.line,
                startColumn: f.column,
                charLength: f.char.length,
              },
            },
          },
        ],
      });
    }
  }
  return JSON.stringify(
    {
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: 'zenkaku-guard',
              version,
              informationUri: 'https://github.com/zenkaku-guard/zenkaku-guard',
              rules: [
                {
                  id: 'zenkaku-guard/full-width-char',
                  shortDescription: {
                    text: 'Full-width (zenkaku) character in a code position',
                  },
                  fullDescription: {
                    text: 'A full-width character such as U+3000 (ideographic space) or a full-width ASCII variant appears where code or configuration is parsed. These characters are visually near-identical to their half-width equivalents and silently break shells, parsers and compilers.',
                  },
                },
              ],
            },
          },
          results: sarifResults,
        },
      ],
    },
    null,
    2,
  );
}
