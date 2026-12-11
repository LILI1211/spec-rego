// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object),
// variables in refs over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, modules, extra = {}) => rego({ query, modules, ...extra });

test('an unbound variable over nested packages walks the extent', () => {
  const modules = ['package test.a\np := 1', 'package test.b\nq := 2'];
  assert.equal(
    run('data.test', modules),
    '[{"expressions":[{"text":"data.test","value":{"a":{"p":1},"b":{"q":2}}}]}]',
  );
  assert.equal(
    run('data.test[x]', modules),
    '[{"bindings":{"x":"a"},"expressions":[{"text":"data.test[x]","value":{"p":1}}]},{"bindings":{"x":"b"},"expressions":[{"text":"data.test[x]","value":{"q":2}}]}]',
  );
  assert.equal(
    run('data.test[x].p', modules),
    '[{"bindings":{"x":"a"},"expressions":[{"text":"data.test[x].p","value":1}]}]',
  );
});

test('a package holding only a function still reads as an empty object', () => {
  const modules = ['package test.a\nf(x) := x', 'package test.b\nq := 2'];
  assert.equal(
    run('data.test[x]', modules),
    '[{"bindings":{"x":"a"},"expressions":[{"text":"data.test[x]","value":{}}]},{"bindings":{"x":"b"},"expressions":[{"text":"data.test[x]","value":{"q":2}}]}]',
  );
});

test('an unbound variable over a flat rule package still works', () => {
  const modules = ['package test\np := 1\nq := 2'];
  assert.equal(
    run('data.test[x]', modules),
    '[{"bindings":{"x":"p"},"expressions":[{"text":"data.test[x]","value":1}]},{"bindings":{"x":"q"},"expressions":[{"text":"data.test[x]","value":2}]}]',
  );
});
