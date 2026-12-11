// L073-re2: character sets as sorted, disjoint [lo, hi] ranges over 0..0x10FFFF, Go's
// POSIX classes (ASCII), and the JS class source for a set. A set is emitted positive
// or negated, whichever is shorter, with every code point as \u{...} so no char needs
// escaping inside the class.

export const MAX_RUNE = 0x10ffff;

export function normRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  for (const [lo, hi] of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && lo <= last[1] + 1) {
      if (hi > last[1]) last[1] = hi;
    } else out.push([lo, hi]);
  }
  return out;
}

export function unionRanges(a, b) {
  return normRanges([...a, ...b]);
}

export function intersectRanges(a, b) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const lo = Math.max(a[i][0], b[j][0]);
    const hi = Math.min(a[i][1], b[j][1]);
    if (lo <= hi) out.push([lo, hi]);
    if (a[i][1] < b[j][1]) i += 1;
    else j += 1;
  }
  return out;
}

export function complementRanges(a) {
  const out = [];
  let next = 0;
  for (const [lo, hi] of a) {
    if (lo > next) out.push([next, lo - 1]);
    next = hi + 1;
  }
  if (next <= MAX_RUNE) out.push([next, MAX_RUNE]);
  return out;
}

/** One code point as a JS class escape (always \u{...}, so no char needs escaping). */
export function escCp(cp) {
  return `\\u{${cp.toString(16)}}`;
}

export function emitRanges(ranges) {
  return ranges.map(([lo, hi]) => (lo === hi ? escCp(lo) : `${escCp(lo)}-${escCp(hi)}`)).join('');
}

/** A JS class for `ranges`, positive or negated, whichever is shorter. */
export function emitClass(ranges) {
  const comp = complementRanges(ranges);
  if (comp.length < ranges.length) return `[^${emitRanges(comp)}]`;
  return `[${emitRanges(ranges)}]`;
}

// Go's POSIX classes are ASCII (regexp/syntax).
export const POSIX = {
  alnum: [[0x30, 0x39], [0x41, 0x5a], [0x61, 0x7a]],
  alpha: [[0x41, 0x5a], [0x61, 0x7a]],
  ascii: [[0, 0x7f]],
  blank: [[0x09, 0x09], [0x20, 0x20]],
  cntrl: [[0, 0x1f], [0x7f, 0x7f]],
  digit: [[0x30, 0x39]],
  graph: [[0x21, 0x7e]],
  lower: [[0x61, 0x7a]],
  print: [[0x20, 0x7e]],
  punct: [[0x21, 0x2f], [0x3a, 0x40], [0x5b, 0x60], [0x7b, 0x7e]],
  space: [[0x09, 0x0d], [0x20, 0x20]],
  upper: [[0x41, 0x5a]],
  word: [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]],
  xdigit: [[0x30, 0x39], [0x41, 0x46], [0x61, 0x66]],
};

export const DIGITS = [[0x30, 0x39]];
export const SPACE = [[0x09, 0x0d], [0x20, 0x20]];
export const WORD = [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]];
