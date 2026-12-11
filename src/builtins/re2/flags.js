// L073-re2: RE2's flag letters (i, m, s, U) and the inline flag group that sets
// exactly a flag set in JS: `(?is-m:...)` (either side of the '-' may be empty).
// `S` is the translator's state ({cps, n, pos}).

const FLAG_LETTERS = ['i', 'm', 's'];

/** The inline flag group setting exactly `f`: `(?is-m:...)`. */
export function flagSpec(f) {
  const on = FLAG_LETTERS.filter((c) => f[c]).join('');
  const off = FLAG_LETTERS.filter((c) => !f[c]).join('');
  if (off === '') return `?${on}:`;
  if (on === '') return `?-${off}:`;
  return `?${on}-${off}:`;
}

/** Whether two flag sets agree on i, m and s (U is baked into quantifiers). */
export function sameFlags(a, b) {
  return a.i === b.i && a.m === b.m && a.s === b.s;
}

/** The flags after '(?': {on, off} of {i, m, s, U}; S.pos ends at the char after them. */
export function parseFlagSet(S) {
  const on = { i: false, m: false, s: false, U: false };
  const off = { i: false, m: false, s: false, U: false };
  let neg = false;
  while (S.pos < S.n) {
    const c = S.cps[S.pos];
    if (c === '-') {
      if (neg) break;
      neg = true;
      S.pos += 1;
      continue;
    }
    if (c === 'i' || c === 'm' || c === 's' || c === 'U') {
      (neg ? off : on)[c] = true;
      S.pos += 1;
      continue;
    }
    break;
  }
  return { on, off };
}

export function applyFlags(base, set) {
  const out = { ...base };
  for (const c of ['i', 'm', 's', 'U']) {
    if (set.on[c]) out[c] = true;
    if (set.off[c]) out[c] = false;
  }
  return out;
}

/** Whether '(?' here starts a bare flag directive '(?flags)' (not '(?flags:...)'). */
export function isBareDirective(S) {
  if (S.cps[S.pos] !== '(' || S.cps[S.pos + 1] !== '?') return false;
  let i = S.pos + 2;
  let seen = false;
  let neg = false;
  while (i < S.n) {
    const c = S.cps[i];
    if (c === '-') {
      if (neg) return false;
      neg = true;
      i += 1;
      continue;
    }
    if (c === 'i' || c === 'm' || c === 's' || c === 'U') {
      seen = true;
      i += 1;
      continue;
    }
    break;
  }
  return seen && S.cps[i] === ')';
}
