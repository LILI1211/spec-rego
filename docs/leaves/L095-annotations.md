# L095-annotations — the `annotations` compile stage

`defineStage('annotations', parseAnnotations)` in `src/compiler/annotations.js`, exporting
`parseAnnotations(program)`. A METADATA block is a run of consecutive comment lines starting
with `# METADATA`, directly above the package clause or a rule; the lines after the marker are
YAML, parsed by the hand-rolled subset in `src/compiler/annotations/yaml.js` (block structure;
scalars in `src/compiler/annotations/scalar.js`, split out only to keep each file under 300 lines).

- The YAML subset: block mappings, block sequences (including a sequence at the same indent as
  its mapping key), nested maps and lists, plain/single/double-quoted scalars, numbers, YAML 1.1
  booleans, null, flow collections, and literal/folded block scalars. A duplicate key in one
  mapping is an error. Not supported: anchors, aliases, tags, multi-line plain scalars,
  chomping/indent indicators on block scalars.
- The annotation object always carries its scope: `rule` (or `document`) for a rule, `package`
  (or `subpackages`) for a package. Known fields are `title`, `description`, `authors`,
  `organizations`, `related_resources`, `schemas`, `custom`, `entrypoint`, `scope`; an unknown
  top-level field is an error, as is a bad scope, an `entrypoint` on a package annotation, or a
  non-boolean `entrypoint`.
- Storage (defined here for L096): `program.annotations` is `{pkg, sub, rule, doc}` — package
  path key → annotation, subpackages path key → annotation, rule → annotation, rule path key →
  document-scope annotations. Each rule also gets `rule.annotation` (its own annotation, or
  null) and each module `module.annotation` (its package annotation, or null). Package
  annotations from several modules for the same package merge, later fields winning.
- Placement: a block whose last line is directly above a rule's first line attaches to that
  rule; a block ending before the first rule's line attaches to the package (the package line
  itself is not stored, so a block between the package clause and the imports is read as a
  package annotation); anything else is `annotation must be on a package or rule`. All of these
  are rego_compile_error; all errors found are reported together.

## Gaps

- The exact OPA wording of the annotation errors (`annotation must be on a package or rule`,
  `invalid annotation scope: …`, `duplicate annotation for rule`, `annotation entrypoint is only
  valid on rule annotations`) is best-guess; no public case covers them. Merging package
  annotations across modules (rather than erroring) is best-effort. The YAML subset above is
  the supported surface.
