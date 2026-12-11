// L073-re2's translator: Go's RE2 syntax (regexp/syntax, Perl flags) to a JavaScript RegExp
// source, run with the 'dgu' flags. Go and JS agree on leftmost-first matching, so the JS
// engine does the matching; this file only translates the syntax and rejects what Go
// rejects, with Go's error messages. A bare '(?flags)' directive has no JS form, so a
// concatenation is split into segments under one flag set each, and a segment whose
// flags differ from the ambient is wrapped in an inline flag group '(?i-m:...)'. Go's
// (?U) is baked into each quantifier's laziness, and \A / \z become zero-width
// lookarounds because JS ^ / $ change meaning under (?m). Capturing groups are
// renamed (?<gN>...) so a Go name JS would refuse still works; names are kept aside.

import { parseClass } from './charclass.js';
import { escLiteral, goError, isNameChar, parseEscape } from './escape.js';
import { applyFlags, flagSpec, isBareDirective, parseFlagSet, sameFlags } from './flags.js';

const MAX_REPEAT = 1000;
const MAX_DEPTH = 500;

/**
 * translateRe2(pattern): {source, names, groupCount} with `source` a JS RegExp source
 * for the 'dgu' flags and `names[i]` the Go name (or null) of capturing group i
 * (1-based), or throws the RegoError of Go's parse message for an invalid pattern.
 */
export function translateRe2(pattern) {
  const cps = [...pattern];
  const S = {
    cps,
    n: cps.length,
    pos: 0,
    flags: { i: false, m: false, s: false, U: false },
    groupCount: 0,
    names: [null],
    seenNames: new Set(),
    groupStack: [],
    depth: 0,
  };
  const rest = (from) => S.cps.slice(from).join('');
  const peek = (k = 0) => (S.pos + k < S.n ? S.cps[S.pos + k] : undefined);

  /**
   * A quantifier at S.pos, or null: {text, len, core, min, max, lazy}. A '{' that is
   * not a valid repeat shape is not a quantifier (it is a literal). Counts are not
   * checked here: parseItem checks them when the repeat is applied.
   */
  function quantifierAhead() {
    const ch = peek();
    if (ch === '*' || ch === '+' || ch === '?') {
      let text = ch;
      let len = 1;
      if (peek(1) === '?') {
        text += '?';
        len = 2;
      }
      return { text, len, core: ch, min: null, max: null, lazy: text.length === 2 };
    }
    if (ch === '{') {
      let i = S.pos + 1;
      let num = '';
      while (i < S.n && S.cps[i] >= '0' && S.cps[i] <= '9') {
        num += S.cps[i];
        i += 1;
      }
      if (num === '') return null;
      const min = Number(num);
      let max = min;
      if (S.cps[i] === ',') {
        i += 1;
        let num2 = '';
        while (i < S.n && S.cps[i] >= '0' && S.cps[i] <= '9') {
          num2 += S.cps[i];
          i += 1;
        }
        max = num2 === '' ? Infinity : Number(num2);
      }
      if (S.cps[i] !== '}') return null;
      i += 1;
      const core = S.cps.slice(S.pos, i).join('');
      let text = core;
      let len = i - S.pos;
      let lazy = false;
      if (S.cps[i] === '?') {
        text += '?';
        len += 1;
        lazy = true;
      }
      return { text, len, core, min, max, lazy };
    }
    return null;
  }

  /** One atom: {src, empty} where empty marks a zero-width atom (needs (?:...) to repeat). */
  function parseAtom() {
    const ch = peek();
    if (ch === '(') return parseGroup();
    if (ch === '[') return { src: parseClass(S), empty: false };
    if (ch === '.') {
      S.pos += 1;
      return { src: S.flags.s ? '[\\s\\S]' : '[^\\n]', empty: false };
    }
    if (ch === '^') {
      S.pos += 1;
      return { src: '^', empty: true };
    }
    if (ch === '$') {
      S.pos += 1;
      return { src: '$', empty: true };
    }
    if (ch === '\\') return parseEscape(S, false);
    S.pos += 1;
    return { src: escLiteral(ch), empty: false };
  }

  function parseItem() {
    const atom = parseAtom();
    const q = quantifierAhead();
    if (q === null) return { src: atom.src, quant: null };
    if (q.min !== null) {
      if (q.max !== Infinity && q.min > q.max) goError('invalid repeat count', q.core);
      if (q.min > MAX_REPEAT || q.max > MAX_REPEAT) goError('invalid repeat count', q.core);
    }
    S.pos += q.len;
    let src = atom.src;
    if (atom.empty) src = `(?:${src})`;
    const lazy = q.lazy !== S.flags.U;
    src += `${q.core}${lazy ? '?' : ''}`;
    return { src, quant: q.text };
  }

  /** A group name after '(?P<' or '(?<': the name, or a Go error. */
  function parseGroupName(start) {
    let name = '';
    while (S.pos < S.n && peek() !== '>') {
      if (!isNameChar(peek())) goError('invalid named capture group', rest(start));
      name += peek();
      S.pos += 1;
    }
    if (peek() !== '>' || name === '' || S.seenNames.has(name)) {
      goError('invalid named capture group', rest(start));
    }
    S.pos += 1;
    S.seenNames.add(name);
    return name;
  }

  /** A group at S.pos ('(' first): {src, empty: false}. */
  function parseGroup() {
    const start = S.pos;
    S.pos += 1;
    let capture = true;
    let name = null;
    let entry = { ...S.flags };
    if (peek() === '?') {
      if (peek(1) === 'P' && peek(2) === '<') {
        S.pos += 3;
        name = parseGroupName(start);
      } else if (peek(1) === '<') {
        if (peek(2) === '=' || peek(2) === '!') goError('invalid or unsupported Perl syntax', `(?<${peek(2)}`);
        S.pos += 2;
        name = parseGroupName(start);
      } else if (peek(1) === '=' || peek(1) === '!') {
        goError('invalid or unsupported Perl syntax', `(?${peek(1)}`);
      } else if (peek(1) === ':') {
        capture = false;
        S.pos += 2;
      } else {
        S.pos += 1;
        const set = parseFlagSet(S);
        if (peek() !== ':') goError('invalid or unsupported Perl syntax', rest(start));
        S.pos += 1;
        capture = false;
        entry = applyFlags(entry, set);
      }
    }
    let index = 0;
    if (capture) {
      S.groupCount += 1;
      index = S.groupCount;
      S.names[index] = name;
    }
    if (S.depth >= MAX_DEPTH) goError('expression nests too deeply', rest(start));
    S.depth += 1;
    S.groupStack.push({ start });
    const saved = S.flags;
    S.flags = entry;
    let body;
    try {
      body = parseAlt(entry);
    } finally {
      S.flags = saved;
      S.depth -= 1;
      S.groupStack.pop();
    }
    if (peek() !== ')') goError('missing closing )', rest(start));
    S.pos += 1;
    // The body was emitted bare against the group's entry flags, so the group
    // must establish exactly those flags on its own (the JS ambient may differ,
    // e.g. (?i:a(?-i:b))): wrap it in an inline flag group.
    const wrapped = `(${flagSpec(entry)}${body})`;
    if (!capture) return { src: `(?:${wrapped})`, empty: false };
    return { src: name === null ? `(${wrapped})` : `(?<g${index}>${wrapped})`, empty: false };
  }

  /**
   * One concatenation up to '|' , ')' or the end, as segments: each segment is a run
   * under one flag set, split by bare '(?flags)' directives.
   */
  function parseSeq() {
    const segments = [];
    let cur = { flags: { ...S.flags }, parts: [] };
    segments.push(cur);
    let prevQuant = null;
    while (S.pos < S.n) {
      const ch = peek();
      if (ch === '|' || ch === ')') break;
      if (isBareDirective(S)) {
        S.pos += 2;
        const set = parseFlagSet(S);
        S.pos += 1;
        S.flags = applyFlags(S.flags, set);
        cur = { flags: { ...S.flags }, parts: [] };
        segments.push(cur);
        prevQuant = null;
        continue;
      }
      const q = quantifierAhead();
      if (q !== null) {
        if (prevQuant !== null) goError('invalid nested repetition operator', prevQuant + q.text);
        goError('missing argument to repetition operator', q.text);
      }
      const item = parseItem();
      cur.parts.push(item.src);
      prevQuant = item.quant;
    }
    return segments;
  }

  function emitSegments(segments, established) {
    let out = '';
    for (const seg of segments) {
      const src = seg.parts.join('');
      if (sameFlags(seg.flags, established)) out += src;
      else out += `(${flagSpec(seg.flags)}${src})`;
    }
    return out;
  }

  /** An alternation up to ')' or the end, under the flags established at entry. */
  function parseAlt(entryFlags) {
    const branches = [];
    while (true) {
      const branchStart = { ...S.flags };
      const segments = parseSeq();
      let src = emitSegments(segments, branchStart);
      if (!sameFlags(branchStart, entryFlags)) src = `(${flagSpec(branchStart)}${src})`;
      branches.push(src);
      if (peek() === '|') {
        S.pos += 1;
        continue;
      }
      break;
    }
    return branches.join('|');
  }

  const entry = { ...S.flags };
  const source = parseAlt(entry);
  if (S.pos < S.n) goError('unexpected )', ')');
  if (S.groupStack.length > 0) goError('missing closing )', rest(S.groupStack[0].start));
  return { source, names: S.names, groupCount: S.groupCount };
}
