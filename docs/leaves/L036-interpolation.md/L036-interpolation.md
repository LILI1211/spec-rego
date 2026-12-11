# L036-interpolation

Template strings `$"…{expr}…"` and `` $`…` ``: values as text, escapes, undefined
parts. Run: `node --test test/L036-interpolation.js`.

## What the leaf does

- `src/lang/interpolation.js` registers the lexeme `$`, the `term` syntax `template`,
  the node `Template`, and the builtin `internal.template_string`.
- The lexeme scans a template into parts — literal text chunks (strings) and holes
  kept as their source text (`{expr}`) — because a hole is an arbitrary expression
  and only the parser can read one. Holes nest, so the hole scanner skips quoted
  strings and nested templates whole instead of counting braces blindly. Escapes
  follow `src/lexer/scan.js`; a raw (backtick) template takes no escapes.
- The term syntax entry turns each hole's source text into a term by parsing it as
  a query body and taking its single plain expression; a `_` inside a hole is
  rebased past the wildcards the outer parse already used.
- The node evaluates its holes left to right, threading the env, and formats each
  value: strings raw, numbers by their text, anything else as canonical JSON
  (`result.js`'s `jsonOf`, restated here — the lang layer may not import the api
  layer). A hole that is undefined makes the whole template undefined. The
  `internal.template_string` builtin is the same formatting over an array operand;
  the parser never builds a call of it (a `Template` node is evaluated directly),
  so the builtin is vestigial but registered, as the catalogue declares it.

## Gaps and judgement calls

- Non-string, non-number values format as compact canonical JSON, per the brief;
  DESIGN.md's `textOf` would print `[1, "a"]` with spaces and quotes instead.
- A hole must be a single plain expression: `not`, `with`, or several literals in a
  hole are parse errors. Assignments (`:=`) inside a hole parse, as a query body
  would.

## What was checked

- `test/L036-interpolation.js`: plain templates, number/string holes, arrays and
  objects as canonical JSON, an undefined hole, a hole with an unbound variable
  iterating, escapes in double-quoted templates, raw text (including a real newline
  and a literal backslash) in backtick templates.
- The repo harness was never run in this session (the clone must not be executed), so
  these tests were written, not run, against the repo; the lexing, formatting and
  hole-parsing logic was mock-tested outside the clone in `wave2-lang-tests/`.
