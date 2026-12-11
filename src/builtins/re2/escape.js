// L073-re2: Go's parse failure ("error parsing regexp: <code>: `<expr>`"), the literal
// escaper, and one escape. `S` is the translator's state ({cps, n, pos}); parseEscape
// moves S.pos past the escape and returns {src, empty} — or, inside a class, a set
// member {set: true, ranges, negated, frag} for \d \D \s \S \w \W. \p stays JS text
// (\p{Name} / \P{Name}); \Q..\E is expanded to escaped literals.

import { CODES, regoError } from '../../core/errors.js';
import { DIGITS, MAX_RUNE, SPACE, WORD } from './ranges.js';

/** The RegoError of Go's parse failure: `error parsing regexp: <code>: \`<expr>\``. */
export function goError(code, expr) {
  throw regoError(CODES.evalBuiltin, `error parsing regexp: ${code}: \`${expr}\``);
}

export function isNameChar(ch) {
  return ch === '_' || /[\p{L}\p{N}]/u.test(ch);
}

export function isLetterOrDigit(ch) {
  return typeof ch === 'string' && /[\p{L}\p{N}]/u.test(ch);
}

/** A literal char as JS source: escapes keep it safe under the 'u' flag. */
export function escLiteral(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x20 || cp === 0x7f) return `\\x${cp.toString(16).padStart(2, '0')}`;
  if ('.*+?^${}()|[]\\'.includes(ch)) return `\\${ch}`;
  return ch;
}

/** One-letter escapes to a single character. */
const SIMPLE = { a: '\\x07', f: '\\x0c', t: '\\t', n: '\\n', r: '\\r', v: '\\x0b' };

/** Class escapes: their JS text outside a class, and their set inside one. */
const CLASS = {
  d: { src: '[0-9]', ranges: DIGITS, negated: false, frag: null },
  D: { src: '[^0-9]', ranges: DIGITS, negated: true, frag: '\\D' },
  s: { src: '[\\t\\n\\f\\r ]', ranges: SPACE, negated: false, frag: null },
  S: { src: '[^\\t\\n\\f\\r ]', ranges: SPACE, negated: true, frag: '\\S' },
  w: { src: '[0-9A-Za-z_]', ranges: WORD, negated: false, frag: null },
  W: { src: '[^0-9A-Za-z_]', ranges: WORD, negated: true, frag: '\\W' },
};

/** Zero-width escapes (an error inside a class). */
const ZERO = { B: '\\B', A: '(?<![\\s\\S])', z: '(?![\\s\\S])' };

/** An octal escape at S.pos (first digit): {src, empty}. */
function parseOctal(S) {
  let oct = '';
  while (S.pos < S.n && oct.length < 3 && S.cps[S.pos] >= '0' && S.cps[S.pos] <= '7') {
    oct += S.cps[S.pos];
    S.pos += 1;
  }
  const v = Number.parseInt(oct, 8);
  if (v > 0o377) goError('invalid escape sequence', `\\${oct[0]}`);
  return { src: `\\x${v.toString(16).padStart(2, '0')}`, empty: false };
}

/** A \x escape at S.pos ('x' first): {src, empty}. */
function parseHex(S) {
  S.pos += 1;
  if (S.cps[S.pos] === '{') {
    S.pos += 1;
    let hex = '';
    while (S.pos < S.n && S.cps[S.pos] !== '}') {
      hex += S.cps[S.pos];
      S.pos += 1;
    }
    if (S.cps[S.pos] !== '}' || hex === '' || !/^[0-9A-Fa-f]+$/.test(hex)) {
      goError('invalid escape sequence', '\\x');
    }
    S.pos += 1;
    const v = Number.parseInt(hex, 16);
    if (v > MAX_RUNE || (v >= 0xd800 && v <= 0xdfff)) goError('invalid escape sequence', '\\x');
    return { src: `\\u{${hex.toLowerCase()}}`, empty: false };
  }
  const h1 = S.cps[S.pos];
  const h2 = S.cps[S.pos + 1];
  if (h1 === undefined || h2 === undefined || !/^[0-9A-Fa-f]$/.test(h1) || !/^[0-9A-Fa-f]$/.test(h2)) {
    goError('invalid escape sequence', '\\x');
  }
  S.pos += 2;
  return { src: `\\x${h1}${h2}`.toLowerCase(), empty: false };
}

/** A \p or \P escape at S.pos ('p'/'P' first): {src, empty}. */
function parseUnicodeClass(S) {
  const c = S.cps[S.pos];
  const neg = c === 'P';
  S.pos += 1;
  let name = '';
  if (S.cps[S.pos] === '{') {
    S.pos += 1;
    while (S.pos < S.n && S.cps[S.pos] !== '}') {
      name += S.cps[S.pos];
      S.pos += 1;
    }
    if (S.cps[S.pos] !== '}' || name === '') goError('invalid character class', `\\${c}{${name}}`);
    S.pos += 1;
  } else {
    if (S.pos >= S.n || !isLetterOrDigit(S.cps[S.pos])) goError('invalid character class', `\\${c}`);
    name = S.cps[S.pos];
    S.pos += 1;
  }
  if (name === 'Any') return { src: neg ? '[^\\s\\S]' : '[\\s\\S]', empty: false };
  return { src: `\\${neg ? 'P' : 'p'}{${name}}`, empty: false };
}

/** A \Q...\E quotation at S.pos ('Q' first): {src, empty}. */
function parseQuoted(S) {
  S.pos += 1;
  let out = '';
  while (S.pos < S.n) {
    if (S.cps[S.pos] === '\\' && S.cps[S.pos + 1] === 'E') {
      S.pos += 2;
      return { src: out, empty: false };
    }
    out += escLiteral(S.cps[S.pos]);
    S.pos += 1;
  }
  return { src: out, empty: false };
}

/** An escape at S.pos ('\' first): {src, empty}, or a set member inside a class. */
export function parseEscape(S, inClass) {
  S.pos += 1;
  if (S.pos >= S.n) goError('trailing backslash at end of expression', '');
  const c = S.cps[S.pos];
  if (c >= '0' && c <= '7') return parseOctal(S);
  if (SIMPLE[c] !== undefined) {
    S.pos += 1;
    return { src: SIMPLE[c], empty: false };
  }
  if (c === 'x') return parseHex(S);
  if (c === 'p' || c === 'P') return parseUnicodeClass(S);
  if (c === 'Q') return parseQuoted(S);
  const cls = CLASS[c];
  if (cls !== undefined) {
    S.pos += 1;
    if (inClass) {
      return { src: '', ranges: cls.ranges, negated: cls.negated, frag: cls.frag, empty: false, set: true };
    }
    return { src: cls.src, empty: false };
  }
  if (c === 'b') {
    S.pos += 1;
    return inClass ? { src: '\\x08', empty: false } : { src: '\\b', empty: true };
  }
  if (ZERO[c] !== undefined) {
    if (inClass) goError('invalid escape sequence', `\\${c}`);
    S.pos += 1;
    return { src: ZERO[c], empty: true };
  }
  if (!isLetterOrDigit(c)) {
    S.pos += 1;
    return { src: escLiteral(c), empty: false };
  }
  goError('invalid escape sequence', `\\${c}`);
}
