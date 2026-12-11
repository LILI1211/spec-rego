// L073-re2: a character class, exact over code points. Members are range sets
// (positive or complemented: \D, \S, \W, [:^name:]) or a raw \p fragment; a class
// of range sets combines by set algebra (a complemented member unions as the
// complement of its base), while a \p member forces textual emission, where JS
// does the matching. A ']' first is a literal member, as in Go.

import { goError, parseEscape } from './escape.js';
import { POSIX, complementRanges, emitClass, emitRanges, intersectRanges, unionRanges } from './ranges.js';

/**
 * One class member: {kind: 'ranges', ranges, negated, frag} (frag is its JS text
 * when one exists, e.g. '\D'), {kind: 'char', cp}, or {kind: 'raw', text} (\p).
 */
function parseClassAtom(S) {
  const peek = (k = 0) => (S.pos + k < S.n ? S.cps[S.pos + k] : undefined);
  if (peek() === '[' && peek(1) === ':') {
    let i = S.pos + 2;
    let neg = false;
    if (S.cps[i] === '^') {
      neg = true;
      i += 1;
    }
    let name = '';
    while (i < S.n && !(S.cps[i] === ':' && S.cps[i + 1] === ']')) {
      name += S.cps[i];
      i += 1;
    }
    if (i < S.n && POSIX[name] !== undefined) {
      S.pos = i + 2;
      return { kind: 'ranges', ranges: POSIX[name], negated: neg, frag: null };
    }
    if (i < S.n) goError('invalid character class', S.cps.slice(S.pos, i + 2).join(''));
    // No ':]' ahead: the '[' is a literal char.
  }
  if (peek() === '\\' && peek(1) === 'Q') {
    S.pos += 2;
    const ranges = [];
    while (S.pos < S.n) {
      if (peek() === '\\' && peek(1) === 'E') {
        S.pos += 2;
        break;
      }
      ranges.push([peek().codePointAt(0), peek().codePointAt(0)]);
      S.pos += 1;
    }
    return { kind: 'ranges', ranges, negated: false, frag: null };
  }
  if (peek() === '\\') {
    const esc = parseEscape(S, true);
    if (esc.set) return { kind: 'ranges', ranges: esc.ranges, negated: esc.negated, frag: esc.frag };
    if (esc.src.startsWith('\\p') || esc.src.startsWith('\\P')) return { kind: 'raw', text: esc.src };
    return { kind: 'char', cp: decodeSingleEscape(esc.src) };
  }
  const cp = peek().codePointAt(0);
  S.pos += 1;
  return { kind: 'char', cp };
}

/** The code point of an escape that denotes one char (\x07, \t, \n, \], \\, ...). */
function decodeSingleEscape(src) {
  if (src === '\\t') return 0x09;
  if (src === '\\n') return 0x0a;
  if (src === '\\r') return 0x0d;
  if (src.startsWith('\\x')) return Number.parseInt(src.slice(2), 16);
  if (src.startsWith('\\u{')) return Number.parseInt(src.slice(3, -1), 16);
  if (src.startsWith('\\')) return src.slice(1).codePointAt(0);
  return src.codePointAt(0);
}

/** A character class at S.pos ('[' first): JS class source. */
export function parseClass(S) {
  const start = S.pos;
  const rest = (from) => S.cps.slice(from).join('');
  const peek = (k = 0) => (S.pos + k < S.n ? S.cps[S.pos + k] : undefined);
  S.pos += 1;
  let negated = false;
  if (peek() === '^') {
    negated = true;
    S.pos += 1;
  }
  const members = [];
  let first = true;
  let hasMember = false;
  while (true) {
    if (S.pos >= S.n) goError('missing closing ]', rest(start));
    if (peek() === ']' && !first) {
      S.pos += 1;
      break;
    }
    first = false;
    const atomStart = S.pos;
    const lo = parseClassAtom(S);
    if (lo.kind === 'char' && peek() === '-' && peek(1) !== ']' && S.pos + 1 < S.n) {
      S.pos += 1;
      const hi = parseClassAtom(S);
      if (hi.kind !== 'char') goError('invalid character class range', rest(atomStart));
      if (lo.cp > hi.cp) goError('invalid character class range', rest(atomStart));
      members.push({ kind: 'ranges', ranges: [[lo.cp, hi.cp]], negated: false, frag: null });
    } else if (lo.kind !== 'char' && peek() === '-' && peek(1) !== ']' && S.pos + 1 < S.n) {
      S.pos += 1;
      parseClassAtom(S);
      goError('invalid character class range', rest(atomStart));
    } else {
      members.push(lo);
    }
    hasMember = true;
  }
  if (!hasMember) goError('invalid character class', rest(start));
  return emitClassSource(members, negated);
}

function emitClassSource(members, negated) {
  if (members.some((m) => m.kind === 'raw')) return emitClassTextual(members, negated);
  let positive = [];
  let negative = [];
  for (const m of members) {
    if (m.negated) negative = unionRanges(negative, m.ranges);
    else positive = unionRanges(positive, m.ranges);
  }
  let set = positive;
  if (negative.length > 0) set = complementRanges(intersectRanges(complementRanges(positive), negative));
  if (negated) set = complementRanges(set);
  return emitClass(set);
}

function emitClassTextual(members, negated) {
  const bad = members.filter((m) => m.kind === 'ranges' && m.negated && m.frag === null);
  if (bad.length > 0 && !(members.length === 1 && bad.length === 1)) {
    goError('invalid character class', '[:^...:] with other members and \\p');
  }
  let body = '';
  let flip = negated;
  for (const m of members) {
    if (m.kind === 'raw') body += m.text;
    else if (m.negated && m.frag !== null) body += m.frag;
    else if (m.negated) {
      flip = !flip;
      body += emitRanges(m.ranges);
    } else body += emitRanges(m.ranges);
  }
  return `[${flip ? '^' : ''}${body}]`;
}
