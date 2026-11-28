/**
 * Character classification for zenkaku-guard.
 *
 * A "full-width" (zenkaku) character, for the purposes of this tool, is a
 * character that visually resembles an ASCII character (or a space) but has a
 * different code point, so it silently breaks code, shells and config files:
 *
 *   - U+3000  IDEOGRAPHIC SPACE        (looks like a space)
 *   - U+FF01–U+FF5E                    (full-width variants of ! " # ... ~)
 *   - U+FFE0–U+FFE6                    (full-width signs: ￠ ￡ ￢ ￣ ￤ ￥ ￦)
 *
 * Full-width kana / kanji are legitimate Japanese text and are never flagged.
 */

/** @param {number} cp code point */
export function isFullWidthTarget(cp) {
  return (
    cp === 0x3000 ||
    (cp >= 0xff01 && cp <= 0xff5e) ||
    (cp >= 0xffe0 && cp <= 0xffe6)
  );
}

/**
 * Whether the character has a safe, mechanical half-width replacement.
 * U+FFE0–U+FFE6 have no unambiguous 1:1 ASCII equivalent (e.g. ￥ can mean a
 * yen sign or a backslash), so they are reported but never auto-fixed.
 *
 * @param {number} cp code point
 */
export function isAutoFixable(cp) {
  return cp === 0x3000 || (cp >= 0xff01 && cp <= 0xff5e);
}

/**
 * The half-width replacement for a code point, or null when not auto-fixable.
 * U+3000 becomes a single ASCII space; U+FF01–U+FF5E shift down by 0xFEE0.
 *
 * @param {number} cp code point
 * @returns {string|null}
 */
export function toHalfWidth(cp) {
  if (cp === 0x3000) return ' ';
  if (cp >= 0xff01 && cp <= 0xff5e) return String.fromCodePoint(cp - 0xfee0);
  return null;
}

/** Format a code point like "U+FF12". */
export function formatCodePoint(cp) {
  return 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
}
