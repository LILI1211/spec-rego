// L095-annotations: the `annotations` compile stage (DESIGN.md "Leaves"). A METADATA block attaches
// to the package or rule directly below it; anything else is a rego_compile_error. Run:
// node --test test/L095-annotations.js

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function compileError(modules, contains) {
  assert.throws(
    () => rego({ modules, query: 'x := data.testing.p' }),
    (err) => err.code === 'rego_compile_error' && err.message.includes(contains),
    modules.join('\n'),
  );
}

test('a METADATA block above a rule does not change its value', () => {
  const modules = ['# METADATA\n# title: Testing annotations\npackage testing\n\np := 7\n'];
  assert.equal(
    rego({ modules, query: 'x := data.testing.p' }),
    '[{"bindings":{"x":7},"expressions":[{"text":"x := data.testing.p","value":true}]}]',
  );
});

test('a METADATA block above the package does not change its rules', () => {
  const modules = ['# METADATA\n# description: The Rego test suite\npackage testing\n\np := 7\n'];
  assert.equal(
    rego({ modules, query: 'x := data.testing.p' }),
    '[{"bindings":{"x":7},"expressions":[{"text":"x := data.testing.p","value":true}]}]',
  );
});

test('a METADATA block after the last rule is a compile error', () => {
  compileError(
    ['package testing\n\np := 7\n\n# METADATA\n# title: Too late\n'],
    'annotation must be on a package or rule',
  );
});

test('a METADATA block with a bad scope is a compile error', () => {
  compileError(
    ['package testing\n\n# METADATA\n# scope: everywhere\n# title: Bad scope\np := 7\n'],
    'invalid annotation scope: everywhere',
  );
});

test('a METADATA block with bad YAML is a compile error', () => {
  compileError(
    ['package testing\n\n# METADATA\n# title: [unclosed\np := 7\n'],
    'invalid annotation',
  );
});

test('a METADATA block with an unknown field is a compile error', () => {
  compileError(
    ['package testing\n\n# METADATA\n# frobnicate: yes\np := 7\n'],
    'invalid annotation field: frobnicate',
  );
});
