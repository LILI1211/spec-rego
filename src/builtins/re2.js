// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match,
// regex.is_valid. Its row is in DESIGN.md "Leaves".
//
// compileRegex(pattern) translates the RE2 pattern to a JavaScript RegExp (the 'dgu'
// flags: d for indices, g, u for unicode) and returns {pattern, names, groupCount, exec,
// test}. exec(text, from) is the leftmost-first match at or after code point `from`,
// or null: {start, end, groups, indices} with start/end and indices in code points,
// groups[i] the text of group i (null when it did not participate), indices[i] its
// [start, end] (null likewise). An invalid pattern throws the RegoError of Go's parse
// message; callers rethrow it as their own builtin error.

import { RegoError } from '../core/errors.js';
import { isInteger, toFloat } from '../core/number.js';
import { builtinError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';
import { goError } from './re2/escape.js';
import { translateRe2 } from './re2/translate.js';

/** The compiled program of `pattern`, or the RegoError of Go's parse message. */
export function compileRegex(pattern) {
  const { source, names, groupCount } = translateRe2(pattern);
  let re;
  try {
    re = new RegExp(source, 'dgu');
  } catch {
    throw goError('invalid or unsupported Perl syntax', pattern);
  }
  return {
    pattern,
    names,
    groupCount,
    jsSource: source,
    test(text) {
      return this.exec(text, 0) !== null;
    },
    exec(text, from = 0) {
      const cps = [...text];
      // Code-point <-> UTF-16 maps (the JS engine works in UTF-16 units).
      const cpAt = new Array(text.length + 1);
      const utf16At = new Array(cps.length + 1);
      let u = 0;
      for (let i = 0; i < cps.length; i += 1) {
        cpAt[u] = i;
        utf16At[i] = u;
        u += cps[i].length;
      }
      cpAt[u] = cps.length;
      utf16At[cps.length] = u;
      re.lastIndex = utf16At[from] ?? text.length;
      const m = re.exec(text);
      if (m === null) return null;
      const groups = [];
      const indices = [];
      for (let i = 0; i < m.length; i += 1) {
        groups.push(m[i] === undefined ? null : m[i]);
        const pair = m.indices[i];
        // V8 reports a group that did not participate as undefined, not null.
        indices.push(pair === undefined || pair === null ? null : [cpAt[pair[0]], cpAt[pair[1]]]);
      }
      return { start: cpAt[m.indices[0][0]], end: cpAt[m.indices[0][1]], groups, indices };
    },
  };
}

/** compileRegex, rethrown as `name`'s builtin error (OPA reports the Go message). */
export function compileForBuiltin(name, pattern) {
  try {
    return compileRegex(pattern);
  } catch (err) {
    if (err instanceof RegoError) throw builtinError(name, err.message);
    throw err;
  }
}

/** An integer operand (OPA's IntOperand): a number operand, else an operand type error. */
export function intOperand(name, pos, v) {
  if (!isNumber(v)) throw operandTypeError(name, pos, v, 'number');
  if (!isInteger(v)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return toFloat(v);
}

defineBuiltin('regex.match', {
  fn: (args) => {
    const pattern = operandOf('regex.match', 1, args[0], 'string');
    const value = operandOf('regex.match', 2, args[1], 'string');
    return compileForBuiltin('regex.match', pattern).test(value);
  },
});

defineBuiltin('regex.is_valid', {
  fn: (args) => {
    const pattern = operandOf('regex.is_valid', 1, args[0], 'string');
    try {
      compileRegex(pattern);
      return true;
    } catch {
      return false;
    }
  },
});
