// L073-re2: regex.match, regex.is_valid. Expected outcomes are OPA v1.23.0's.
// Run: node --test test/L073-re2.js

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query) => rego({ query });

/** The canonical result text of a query whose one expression binds `bindings`. */
function row(query, bindings) {
  const expr = { text: query, value: true };
  const r = bindings === undefined ? { expressions: [expr] } : { bindings, expressions: [expr] };
  return JSON.stringify([r]);
}

/** A query that errors in strict mode, with OPA's code and message. */
function throwsError(query, code, message, extra = {}) {
  assert.throws(() => rego({ query, strict: true, ...extra }), (err) => err.code === code && err.message === message, query);
}

test('regex.match finds a leftmost-first match', () => {
  assert.equal(run('x := regex.match("a.c", "abc")'), row('x := regex.match("a.c", "abc")', { x: true }));
  assert.equal(run('x := regex.match("^a+$", "aaa")'), row('x := regex.match("^a+$", "aaa")', { x: true }));
  assert.equal(run('x := regex.match("b", "abc")'), row('x := regex.match("b", "abc")', { x: true }));
  assert.equal(run('x := regex.match("z", "abc")'), row('x := regex.match("z", "abc")', { x: false }));
  assert.equal(run('x := regex.match("a|b", "b")'), row('x := regex.match("a|b", "b")', { x: true }));
  assert.equal(run('x := regex.match("[0-9]+", "a42b")'), row('x := regex.match("[0-9]+", "a42b")', { x: true }));
  assert.equal(run('x := regex.match("\\\\d+", "a42")'), row('x := regex.match("\\\\d+", "a42")', { x: true }));
  assert.equal(run('x := regex.match("<.+?>", "<a><b>")'), row('x := regex.match("<.+?>", "<a><b>")', { x: true }));
});

test('regex.match honours named groups and flags', () => {
  assert.equal(
    run('x := regex.match("(?P<word>[a-z]+)@(?P<domain>[a-z]+)", "a@b")'),
    row('x := regex.match("(?P<word>[a-z]+)@(?P<domain>[a-z]+)", "a@b")', { x: true }),
  );
  assert.equal(run('x := regex.match("(?i)abc", "ABC")'), row('x := regex.match("(?i)abc", "ABC")', { x: true }));
  assert.equal(run('x := regex.match("(?m)^b", "a\\nb")'), row('x := regex.match("(?m)^b", "a\\nb")', { x: true }));
  assert.equal(run('x := regex.match("(?s)a.b", "a\\nb")'), row('x := regex.match("(?s)a.b", "a\\nb")', { x: true }));
  assert.equal(run('x := regex.match("a.b", "a\\nb")'), row('x := regex.match("a.b", "a\\nb")', { x: false }));
  assert.equal(run('x := regex.match("\\\\Aa", "a")'), row('x := regex.match("\\\\Aa", "a")', { x: true }));
  assert.equal(run('x := regex.match("a\\\\z", "a\\n")'), row('x := regex.match("a\\\\z", "a\\n")', { x: false }));
  assert.equal(run('x := regex.match("a$", "a\\n")'), row('x := regex.match("a$", "a\\n")', { x: false }));
  assert.equal(run('x := regex.match("(?i:a)b", "Ab")'), row('x := regex.match("(?i:a)b", "Ab")', { x: true }));
  assert.equal(run('x := regex.match("(?i:a)b", "AB")'), row('x := regex.match("(?i:a)b", "AB")', { x: false }));
  assert.equal(run('x := regex.match("(?i:abc)", "ABC")'), row('x := regex.match("(?i:abc)", "ABC")', { x: true }));
  assert.equal(run('x := regex.match("(?i:a(?-i:b))", "AB")'), row('x := regex.match("(?i:a(?-i:b))", "AB")', { x: false }));
  assert.equal(run('x := regex.match("(?i:a(?-i:b))", "Ab")'), row('x := regex.match("(?i:a(?-i:b))", "Ab")', { x: true }));
  assert.equal(run('x := regex.match("\\\\p{L}+", "abc")'), row('x := regex.match("\\\\p{L}+", "abc")', { x: true }));
});

test('regex.is_valid reports Go parse failures', () => {
  assert.equal(run('x := regex.is_valid("[a-z]+")'), row('x := regex.is_valid("[a-z]+")', { x: true }));
  assert.equal(run('x := regex.is_valid("")'), row('x := regex.is_valid("")', { x: true }));
  assert.equal(run('x := regex.is_valid("[a-")'), row('x := regex.is_valid("[a-")', { x: false }));
  assert.equal(run('x := regex.is_valid("(a")'), row('x := regex.is_valid("(a")', { x: false }));
  assert.equal(run('x := regex.is_valid("a**")'), row('x := regex.is_valid("a**")', { x: false }));
  assert.equal(run('x := regex.is_valid("a{2,1}")'), row('x := regex.is_valid("a{2,1}")', { x: false }));
  assert.equal(run('x := regex.is_valid("a{1001}")'), row('x := regex.is_valid("a{1001}")', { x: false }));
  assert.equal(run('x := regex.is_valid("\\\\y")'), row('x := regex.is_valid("\\\\y")', { x: false }));
  assert.equal(run('x := regex.is_valid("(?=a)")'), row('x := regex.is_valid("(?=a)")', { x: false }));
  assert.equal(run('x := regex.is_valid("a)")'), row('x := regex.is_valid("a)")', { x: false }));
});

test('regex.match on an invalid pattern is a builtin error', () => {
  throwsError('x := regex.match("[a-", "a")', 'eval_builtin_error', 'regex.match: error parsing regexp: missing closing ]: `[a-`');
  throwsError(
    'x := regex.match("(?=a)", "a")',
    'eval_builtin_error',
    'regex.match: error parsing regexp: invalid or unsupported Perl syntax: `(?=`',
  );
  throwsError('x := regex.match(input.p, "a")', 'eval_type_error', 'regex.match: operand 1 must be string but got number', {
    input: '{"p":1}',
  });
  throwsError('x := regex.match("a", input.s)', 'eval_type_error', 'regex.match: operand 2 must be string but got number', {
    input: '{"s":1}',
  });
  throwsError('x := regex.is_valid(input.p)', 'eval_type_error', 'regex.is_valid: operand 1 must be string but got number', {
    input: '{"p":1}',
  });
});
