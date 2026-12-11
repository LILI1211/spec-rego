// L036-interpolation: Template strings `$"…{expr}…"` and `` $`…` ``: values as text, escapes,
// undefined parts (DESIGN.md "Leaves").
//
// The lexeme scans a template into parts — literal text chunks (strings) and holes kept as
// their source text ({expr}) — because a hole is an arbitrary expression, and only the parser
// can read one. Holes nest: a hole may hold a string, a nested template, or braces of its own,
// so the hole scanner skips quoted strings and nested templates whole instead of counting
// braces blindly. The term syntax entry turns each hole's source text into a term by parsing
// it as a query body and taking its single expression (a `_` inside a hole is rebased past the
// wildcards the outer parse has already used). The Template node then evaluates its holes left
// to right, threading the env, and formats each value: strings raw, numbers by their text,
// anything else as canonical JSON (result.js's jsonOf, restated here — the lang layer may not
// import the api layer). A hole that is undefined makes the whole template undefined. The
// internal.template_string builtin is the same formatting over an array operand; the parser
// never builds a call of it (a Template node is evaluated directly), so the builtin is
// vestigial but registered, as the catalogue declares it.

import { walk } from '../core/ast-walk.js';
import { InternalError } from '../core/errors.js';
import { evaluate } from '../core/eval.js';
import { RegoNumber } from '../core/number.js';
import { defineBuiltin, defineLexeme, defineNode, defineSyntax } from '../core/registry.js';
import { RegoObject, RegoSet, compareStrings } from '../core/value.js';
import { parseQuery } from '../parser/parser.js';

const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const HEX4 = /^[0-9a-fA-F]{4}$/;
const WILDCARD = /^_\$([0-9]+)$/;

// One escape after a backslash, as src/lexer/scan.js reads it.
function readEscape(s) {
  if (s.eof()) s.fail('unterminated string');
  const ch = s.advance();
  if (ESCAPES[ch] !== undefined) return ESCAPES[ch];
  if (ch !== 'u') s.fail(`invalid escape \\${ch}`);
  const hex = s.source.slice(s.pos, s.pos + 4);
  if (!HEX4.test(hex)) s.fail('invalid \\u escape');
  for (let i = 0; i < 4; i++) s.advance();
  return String.fromCharCode(parseInt(hex, 16));
}

// A quoted string starting at the scanner's position, consumed whole (no holes inside).
function skipQuoted(s, quote) {
  s.advance();
  for (;;) {
    const ch = s.peek();
    if (ch === '') s.fail('unterminated string');
    if (ch === quote) {
      s.advance();
      return;
    }
    if (quote === '"' && ch === '\n') s.fail('invalid newline in string');
    if (quote === '"' && ch === '\\') {
      s.advance();
      readEscape(s);
      continue;
    }
    s.advance();
  }
}

// A template body after its opening quote: literal text and `${expr}` holes. `parts` takes the
// parts, or null to discard them (skipping a nested template inside a hole).
function scanTemplateBody(s, quote, parts) {
  let chunk = '';
  const flush = () => {
    if (chunk.length > 0) {
      if (parts !== null) parts.push(chunk.toWellFormed());
      chunk = '';
    }
  };
  for (;;) {
    const ch = s.peek();
    if (ch === '') s.fail('unterminated string');
    if (ch === quote) {
      s.advance();
      flush();
      return;
    }
    if (ch === '\r' && s.peek(1) === '\n') {
      chunk += '\r\n';
      s.advance();
      continue;
    }
    if (quote === '"' && ch === '\\') {
      s.advance();
      chunk += readEscape(s);
      continue;
    }
    if (ch === '$' && s.peek(1) === '{') {
      flush();
      s.advance();
      s.advance();
      const hole = scanHole(s);
      if (parts !== null) parts.push({ expr: hole });
      continue;
    }
    chunk += s.advance();
  }
}

// A nested template starting at the scanner's position, consumed whole.
function skipTemplate(s) {
  s.advance();
  const quote = s.peek();
  s.advance();
  scanTemplateBody(s, quote, null);
}

// The source text of a hole, with the scanner positioned just after `${`: up to the `}`
// matching it, skipping quoted strings and nested templates whole so their braces do not
// count. The closing `}` is consumed and excluded from the text.
function scanHole(s) {
  const start = s.pos;
  let depth = 1;
  for (;;) {
    const ch = s.peek();
    if (ch === '') s.fail('unterminated string');
    if (ch === '"' || ch === '`') {
      skipQuoted(s, ch);
      continue;
    }
    if (ch === '$' && (s.peek(1) === '"' || s.peek(1) === '`')) {
      skipTemplate(s);
      continue;
    }
    if (ch === '{') {
      depth += 1;
      s.advance();
      continue;
    }
    if (ch === '}') {
      depth -= 1;
      s.advance();
      if (depth === 0) return s.source.slice(start, s.pos - 1);
      continue;
    }
    s.advance();
  }
}

function lexTemplate(s, nl) {
  const { pos: start, line, col } = s;
  s.advance();
  const quote = s.peek();
  if (quote !== '"' && quote !== '`') s.fail('unexpected character "$"');
  s.advance();
  const parts = [];
  scanTemplateBody(s, quote, parts);
  return { type: 'template', value: parts, text: s.source.slice(start, s.pos), start, end: s.pos, line, col, nl };
}

// A `_` of a hole's own parse is `_$<n>` from zero, which can collide with a `_` the outer
// parse already used: shift the hole's wildcards past the outer parser's count.
function rebaseWildcards(term, p) {
  const base = p.wildcardCount;
  let max = -1;
  walk([term], (node) => {
    if (node.kind === 'Var') {
      const m = WILDCARD.exec(node.name);
      if (m !== null) {
        const n = Number(m[1]);
        if (n > max) max = n;
        node.name = `_$${base + n}`;
      }
    }
    return undefined;
  });
  if (max >= 0) p.wildcardCount = base + max + 1;
}

// One hole's source text as a term: a query body holding a single plain expression.
function parseHole(p, text) {
  const body = parseQuery(text);
  if (body.length !== 1 || body[0].kind !== 'Expr' || body[0].negated || (body[0].with ?? []).length > 0) {
    p.fail('expected expression in template string');
  }
  const term = body[0].term;
  rebaseWildcards(term, p);
  return term;
}

function parseTemplate(p, tok) {
  const parts = [];
  for (const part of tok.value) {
    if (typeof part === 'string') parts.push(part);
    else parts.push(parseHole(p, part.expr));
  }
  return { kind: 'Template', text: tok.text, parts, multiline: tok.text.startsWith('$`') };
}

// The canonical JSON text of a value (result.js's jsonOf, restated: a string is JSON-quoted,
// a set is its elements in compare() order, a non-string key is written as its JSON text).
function jsonOfValue(v) {
  if (v === null) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (v instanceof RegoNumber) return v.text;
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(jsonOfValue).join(',')}]`;
  if (v instanceof RegoSet) return `[${v.values().map(jsonOfValue).join(',')}]`;
  if (v instanceof RegoObject) {
    const byOutKey = new Map();
    for (const [k, x] of v.entries()) byOutKey.set(typeof k === 'string' ? k : jsonOfValue(k), x);
    const pairs = [...byOutKey.entries()].sort((a, b) => compareStrings(a[0], b[0]));
    return `{${pairs.map(([k, x]) => `${JSON.stringify(k)}:${jsonOfValue(x)}`).join(',')}}`;
  }
  throw new InternalError(`cannot format value as JSON: ${String(v)}`);
}

// One interpolated value as text: strings raw, numbers by their text, anything else JSON.
function formatPart(value) {
  if (typeof value === 'string') return value;
  if (value instanceof RegoNumber) return value.text;
  return jsonOfValue(value);
}

function* renderParts(parts, index, acc, env) {
  if (index === parts.length) {
    yield [acc, env];
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    yield* renderParts(parts, index + 1, acc + part, env);
    return;
  }
  for (const [value, e] of evaluate(part, env)) {
    yield* renderParts(parts, index + 1, acc + formatPart(value), e);
  }
}

function* evalTemplate(node, env) {
  yield* renderParts(node.parts, 0, '', env);
}

function templateString([parts]) {
  if (!Array.isArray(parts)) return undefined;
  let out = '';
  for (const part of parts) out += formatPart(part);
  return out;
}

defineLexeme('$', lexTemplate);
defineSyntax('term', 'template', parseTemplate);
defineNode('Template', evalTemplate);
defineBuiltin('internal.template_string', { fn: templateString });
