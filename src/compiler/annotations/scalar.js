// The scalar half of the small YAML subset (see yaml.js): plain, single/double-quoted and flow
// scalars. Kept apart only to keep yaml.js under the 300-line gate.

function fail(message) {
  throw new Error(message);
}

function parseSingleQuoted(text) {
  if (text.length < 2 || !text.endsWith("'")) fail(`invalid single-quoted scalar: ${text}`);
  return text.slice(1, -1).replace(/''/g, "'");
}

function parseDoubleQuoted(text) {
  if (text.length < 2 || !text.endsWith('"')) fail(`invalid double-quoted scalar: ${text}`);
  const body = text.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const esc = body[i + 1];
    if (esc === 'n') out += '\n';
    else if (esc === 't') out += '\t';
    else if (esc === 'r') out += '\r';
    else if (esc === '0') out += '\0';
    else if (esc === '"') out += '"';
    else if (esc === '\\') out += '\\';
    else if (esc === 'u' || esc === 'U') {
      const len = esc === 'u' ? 4 : 8;
      const hex = body.slice(i + 2, i + 2 + len);
      if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== len) fail(`invalid escape in ${text}`);
      out += String.fromCodePoint(parseInt(hex, 16));
      i += len;
    } else if (esc !== undefined) out += esc;
    else fail(`invalid escape in ${text}`);
    i += 1;
  }
  return out;
}

function parseFlow(text) {
  let i = 0;
  const skipWs = () => {
    while (text[i] === ' ' || text[i] === '\t') i += 1;
  };
  function parseValue() {
    skipWs();
    if (text[i] === '[') {
      i += 1;
      const out = [];
      skipWs();
      if (text[i] === ']') {
        i += 1;
        return out;
      }
      for (;;) {
        out.push(parseValue());
        skipWs();
        if (text[i] === ',') {
          i += 1;
          continue;
        }
        if (text[i] === ']') {
          i += 1;
          return out;
        }
        fail(`invalid flow sequence: ${text}`);
      }
    }
    if (text[i] === '{') {
      i += 1;
      const out = Object.create(null);
      skipWs();
      if (text[i] === '}') {
        i += 1;
        return out;
      }
      for (;;) {
        const key = parseValue();
        skipWs();
        if (text[i] !== ':') fail(`invalid flow mapping: ${text}`);
        i += 1;
        out[String(key)] = parseValue();
        skipWs();
        if (text[i] === ',') {
          i += 1;
          continue;
        }
        if (text[i] === '}') {
          i += 1;
          return out;
        }
        fail(`invalid flow mapping: ${text}`);
      }
    }
    if (text[i] === "'") {
      const end = text.indexOf("'", i + 1);
      if (end === -1) fail(`invalid single-quoted scalar: ${text}`);
      let j = i + 1;
      let val = '';
      while (j < end) {
        if (text[j] === "'" && text[j + 1] === "'") {
          val += "'";
          j += 2;
        } else {
          val += text[j];
          j += 1;
        }
      }
      i = end + 1;
      return val;
    }
    if (text[i] === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (j >= text.length) fail(`invalid double-quoted scalar: ${text}`);
      const val = parseDoubleQuoted(text.slice(i, j + 1));
      i = j + 1;
      return val;
    }
    let end = i;
    while (end < text.length && text[end] !== ',' && text[end] !== ']' && text[end] !== '}') end += 1;
    const raw = text.slice(i, end).trim();
    i = end;
    return parsePlain(raw);
  }
  const value = parseValue();
  skipWs();
  if (i !== text.length) fail(`invalid flow value: ${text}`);
  return value;
}

function parsePlain(raw) {
  if (raw === '' || raw === 'null' || raw === 'Null' || raw === 'NULL' || raw === '~') return null;
  // yaml.v2 resolves the YAML 1.1 booleans, not just true/false.
  if (['true', 'True', 'TRUE', 'y', 'Y', 'yes', 'Yes', 'YES', 'on', 'On', 'ON'].includes(raw)) return true;
  if (['false', 'False', 'FALSE', 'n', 'N', 'no', 'No', 'NO', 'off', 'Off', 'OFF'].includes(raw)) return false;
  if (/^[-+]?[0-9]+$/.test(raw)) {
    const n = Number(raw);
    if (Number.isSafeInteger(n)) return n;
    return raw;
  }
  if (/^[-+]?([0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)([eE][-+]?[0-9]+)?$/.test(raw) && /[.eE]/.test(raw)) {
    return Number(raw);
  }
  return raw;
}

/** parseScalar(text): the value of the scalar `text` (quoted, flow, or plain). */
export function parseScalar(text) {
  const t = text.trim();
  if (t.startsWith("'")) return parseSingleQuoted(t);
  if (t.startsWith('"')) return parseDoubleQuoted(t);
  if (t.startsWith('[') || t.startsWith('{')) return parseFlow(t);
  const hash = t.indexOf(' #');
  return parsePlain(hash === -1 ? t : t.slice(0, hash).trim());
}
