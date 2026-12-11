// L036-interpolation: Template strings `$"…{expr}…"` and `` $`…` ``: values as text, escapes,
// undefined parts (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.
// Run: node --test test/L036-interpolation.js

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"n":1.50,"s":"hi","o":{"a":1},"a":[1,2]}';
const run = (query, extra = {}) => rego({ query, input, ...extra });

test('plain template and number and string holes', () => {
  assert.equal(
    run('x := $"hello"'),
    '[{"bindings":{"x":"hello"},"expressions":[{"text":"x := $\\"hello\\"","value":true}]}]',
  );
  assert.equal(
    run('x := $"a${1}b"'),
    '[{"bindings":{"x":"a1b"},"expressions":[{"text":"x := $\\"a${1}b\\"","value":true}]}]',
  );
  assert.equal(
    run('x := $"n=${input.n}"'),
    '[{"bindings":{"x":"n=1.50"},"expressions":[{"text":"x := $\\"n=${input.n}\\"","value":true}]}]',
  );
  assert.equal(
    run('x := $"s=${input.s}"'),
    '[{"bindings":{"x":"s=hi"},"expressions":[{"text":"x := $\\"s=${input.s}\\"","value":true}]}]',
  );
});

test('other values interpolate as canonical JSON', () => {
  assert.equal(
    run('x := $"v=${[1, 2]}"'),
    '[{"bindings":{"x":"v=[1,2]"},"expressions":[{"text":"x := $\\"v=${[1, 2]}\\"","value":true}]}]',
  );
  assert.equal(
    run('x := $"v=${input.o}"'),
    '[{"bindings":{"x":"v={\\"a\\":1}"},"expressions":[{"text":"x := $\\"v=${input.o}\\"","value":true}]}]',
  );
});

test('an undefined hole makes the whole template undefined', () => {
  assert.equal(run('x := $"a${input.zzz}b"'), '[]');
});

test('a hole with an unbound variable iterates', () => {
  assert.equal(
    run('x := $"v=${input.a[i]}"'),
    '[{"bindings":{"i":0,"x":"v=1"},"expressions":[{"text":"x := $\\"v=${input.a[i]}\\"","value":true}]},{"bindings":{"i":1,"x":"v=2"},"expressions":[{"text":"x := $\\"v=${input.a[i]}\\"","value":true}]}]',
  );
});

test('escapes in double-quoted templates, raw text in backtick templates', () => {
  assert.equal(
    run('x := $"a\\nb"'),
    '[{"bindings":{"x":"a\\nb"},"expressions":[{"text":"x := $\\"a\\\\nb\\"","value":true}]}]',
  );
  assert.equal(
    run('x := $`a
b`'),
    '[{"bindings":{"x":"a\\nb"},"expressions":[{"text":"x := $`a\\nb`","value":true}]}]',
  );
  assert.equal(
    run('x := $`a\\nb`'),
    '[{"bindings":{"x":"a\\\\nb"},"expressions":[{"text":"x := $`a\\\\nb`","value":true}]}]',
  );
});
