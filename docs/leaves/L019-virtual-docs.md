# L019-virtual-docs

Virtual documents: a ref that stops above rules (a package as an object), variables in
refs over the rule tree, dynamic dispatch.

## What it implements

- `defineHook('extent', extent)` in `src/eval/virtual-docs.js`: the extent of a node is
  an object of every child's document (`nodeDocument` from `eval/eval/rules.js`).
  A function-kind child contributes nothing (its document is undefined).
- `intercept('node', 'Ref', …)`: when a data ref's walk reaches a tree node with no rules
  whose next segment is an unbound variable, where the base document is undefined and the
  node has nested package children (some child with no rules and children of its own),
  the extent is computed through the hook and the remaining path is walked in it with
  `walkWithStep` + `valueStep`. Every other ref falls through to `next()`.

## Key decisions

- The gap case is detected by walking the ref path through the tree with `gapAt`
  (ground segments evaluated, envs threaded), stopping at the first unbound variable.
  Ground refs, local-var refs, refs ending exactly at a node, and refs over rule nodes
  are never intercepted — the core already answers those.
- The condition is strictly base-less: the base-virtual leaf (which loads after this
  one, so its intercept runs first) owns every base-present case, and this leaf's
  condition also requires nested children, so a flat rule package still goes through
  the core's own extent path. The two leaves' conditions are mutually exclusive.

## Gaps

- None known for the specified gap. The hook itself is the same computation as
  `extentOf` in `eval/eval/rules.js`, written out here per the leaf's contract.
