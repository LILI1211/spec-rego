// A small YAML subset, enough for OPA's METADATA blocks: block mappings, block sequences, nested
// maps and lists, plain/single/double-quoted scalars, numbers, booleans and null, flow collections,
// and literal/folded block scalars. What it does not do: anchors, aliases, tags, multi-line plain
// scalars, complex keys. A duplicate key in one mapping is an error, as yaml.v2 reports it.
// Scalars live in scalar.js; this file is the block structure.

import { parseScalar } from './scalar.js';

function fail(message) {
  throw new Error(message);
}

function lineParts(line) {
  let indent = 0;
  while (line[indent] === ' ') indent += 1;
  return { indent, content: line.slice(indent) };
}

function splitKey(content) {
  if (content.startsWith("'") || content.startsWith('"')) {
    const quote = content[0];
    let j = 1;
    while (j < content.length && content[j] !== quote) j += content[j] === '\\' ? 2 : 1;
    if (j >= content.length) return null;
    const key = parseScalar(content.slice(0, j + 1));
    const rest = content.slice(j + 1);
    if (rest === '') return { key, value: null, inline: false };
    if (!rest.startsWith(':')) return null;
    const after = rest.slice(1);
    if (after === '') return { key, value: null, inline: false };
    if (!after.startsWith(' ')) return null;
    return { key, value: after.slice(1), inline: true };
  }
  const m = /^([^:]+?):(?:\s+(.*)|\s*)$/.exec(content);
  if (m === null) return null;
  return { key: m[1].trim(), value: m[2] ?? null, inline: m[2] !== undefined };
}

function isMappingStart(content) {
  return splitKey(content) !== null;
}

// The YAML lines, with blanks and comment-only lines dropped, each {indent, content, number}.
function cleanLines(text) {
  return text.split('\n').map((line, idx) => ({ ...lineParts(line), number: idx + 1 }))
    .filter((l) => l.content !== '' && !l.content.startsWith('#'));
}

function blockScalar(lines, i, keyIndent, style) {
  const collected = [];
  let j = i;
  let base = null;
  while (j < lines.length) {
    const l = lines[j];
    if (l.indent <= keyIndent) break;
    if (base === null) base = l.indent;
    collected.push(l.content.padStart(l.content.length + (l.indent - base), ' '));
    j += 1;
  }
  let value = '';
  if (style === '|') {
    value = collected.join('\n');
  } else {
    let prevBlank = false;
    for (const line of collected) {
      if (line === '') {
        value += '\n';
        prevBlank = true;
      } else {
        if (value !== '' && !prevBlank) value += ' ';
        value += line;
        prevBlank = false;
      }
    }
  }
  if (collected.length > 0) value += '\n';
  return { value, next: j };
}

function parseBlock(lines, i, indent) {
  if (i >= lines.length) return { value: null, next: i };
  const first = lines[i];
  if (first.indent < indent) return { value: null, next: i };
  if (first.content === '-' || first.content.startsWith('- ')) return parseSequence(lines, i, first.indent);
  if (isMappingStart(first.content)) return parseMapping(lines, i, first.indent);
  return { value: parseScalar(first.content), next: i + 1 };
}

function parseSequence(lines, i, indent) {
  const out = [];
  while (i < lines.length) {
    const l = lines[i];
    if (l.indent !== indent || !(l.content === '-' || l.content.startsWith('- '))) break;
    const after = l.content === '-' ? '' : l.content.slice(2);
    if (after === '') {
      const nested = parseBlock(lines, i + 1, indent + 1);
      out.push(nested.value);
      i = nested.next;
      continue;
    }
    if (isMappingStart(after)) {
      const virtual = { indent: indent + 2, content: after, number: l.number };
      const map = parseMapping([virtual, ...lines.slice(i + 1)], 0, indent + 2);
      out.push(map.value);
      i = i + 1 + map.next - 1;
      continue;
    }
    out.push(parseScalar(after));
    i += 1;
  }
  return { value: out, next: i };
}

function parseMapping(lines, i, indent) {
  const out = Object.create(null);
  while (i < lines.length) {
    const l = lines[i];
    if (l.indent !== indent || !isMappingStart(l.content)) break;
    const split = splitKey(l.content);
    if (split === null) break;
    if (Object.hasOwn(out, split.key)) {
      fail(`mapping key "${split.key}" already defined at line ${l.number}`);
    }
    if (split.inline) {
      const v = split.value.trim();
      if (v === '|' || v === '>' || v.startsWith('| ') || v.startsWith('> ')) {
        const style = v[0];
        const block = blockScalar(lines, i + 1, indent, style);
        out[split.key] = block.value;
        i = block.next;
        continue;
      }
      out[split.key] = parseScalar(v);
      i += 1;
      continue;
    }
    const next = lines[i + 1];
    if (next !== undefined && next.indent > indent) {
      const nested = parseBlock(lines, i + 1, next.indent);
      out[split.key] = nested.value;
      i = nested.next;
    } else if (next !== undefined && next.indent === indent
      && (next.content === '-' || next.content.startsWith('- '))) {
      const nested = parseSequence(lines, i + 1, indent);
      out[split.key] = nested.value;
      i = nested.next;
    } else {
      out[split.key] = null;
      i += 1;
    }
  }
  return { value: out, next: i };
}

/** parseYaml(text): the value of the YAML document `text` (a mapping, list or scalar). */
export function parseYaml(text) {
  const lines = cleanLines(text);
  if (lines.length === 0) return null;
  const { value, next } = parseBlock(lines, 0, lines[0].indent);
  if (next !== lines.length) fail(`could not parse YAML at line ${lines[next].number}`);
  return value;
}

export { parseScalar };
