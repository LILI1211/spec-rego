// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object),
// variables in refs over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// The extent hook answers the document of a tree node: an object of every child's document.
// A function-kind child contributes nothing (nodeDocument answers undefined for it).
// The intercept below closes the one gap the core's walk leaves: an unbound variable over a
// node with nested package children yields nothing there, so this leaf walks the extent
// instead. It handles only the base-less case; the base-virtual leaf (which loads after
// this one, so its intercept runs first) owns the base-present case.

import { writtenKey } from '../compiler/modules.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook, hookOf } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { nodeDocument } from './eval/rules.js';

/** The extent of `node`: an object of every child's document. */
function extent(node, ctx) {
  const pairs = [];
  for (const child of node.children.values()) {
    const value = nodeDocument(child, ctx);
    if (value !== undefined) pairs.push([child.key, value]);
  }
  return objectOf(pairs);
}

defineHook('extent', extent);

function hasNestedChildren(node) {
  for (const child of node.children.values()) {
    if (child.rules === null && child.children.size > 0) return true;
  }
  return false;
}

// The first unbound-variable segment of the ref, with the tree node, base document and env
// standing there, or null when the walk never reaches one (a rule node, the ref's end, or
// no node at all all belong to the core's walk).
function gapAt(ref, idx, node, base, env) {
  if (idx >= ref.path.length || node === undefined || node.rules !== null) return null;
  const seg = ref.path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) return { node, base, idx, env };
  for (const [key, nextEnv] of evaluate(seg, env)) {
    const child = node.children.get(writtenKey(key));
    const childBase = base !== undefined ? baseStep(base, key) : undefined;
    const found = gapAt(ref, idx + 1, child, childBase, nextEnv);
    if (found !== null) return found;
  }
  return null;
}

intercept('node', 'Ref', function* (node, env, next) {
  if (node.head.kind === 'Var' && node.head.name === 'data' && !env.isBound('data')) {
    const gap = gapAt(node, 0, env.ctx.program.tree, env.ctx.data, env);
    if (gap !== null && gap.base === undefined && hasNestedChildren(gap.node)) {
      const hook = hookOf('extent');
      if (hook !== undefined) {
        const doc = hook(gap.node, gap.env.ctx);
        yield* walkWithStep(doc, node.path, gap.idx, gap.env, valueStep);
        return;
      }
    }
  }
  yield* next();
});

export { extent };
