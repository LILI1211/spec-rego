// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation
// errors. A METADATA block is a run of consecutive comment lines starting with `# METADATA`, directly
// above the package clause or a rule: the lines after the marker are YAML (see
// src/compiler/annotations/yaml.js). The annotation object always carries its scope: "rule" (or
// "document") for a rule, "package" (or "subpackages") for a package. The stage stores, on the
// program, `program.annotations`: `pkg` and `sub` (package path key -> annotation), `rule` (rule ->
// annotation) and `doc` (rule path key -> annotations); it also sets `rule.annotation` (the rule's
// own annotation, or null) and `module.annotation` (the module's package annotation, or null).
// An annotation that lands nowhere, a bad scope, a duplicate, or bad YAML is a rego_compile_error.

import { CODES, compileErrors } from '../core/errors.js';
import { writtenKey } from './modules.js';
import { num } from '../core/number.js';
import { defineStage } from '../core/registry.js';
import { arrayOf, objectOf } from '../core/value.js';
import { parseYaml } from './annotations/yaml.js';

const SCOPES = ['rule', 'document', 'package', 'subpackages'];
const FIELDS = ['title', 'description', 'authors', 'organizations', 'related_resources', 'schemas', 'custom', 'entrypoint', 'scope'];

/** annotationValue(obj): the Rego value of the annotation object `obj` (a plain JS value). */
export function annotationValue(obj) {
  if (obj === null) return null;
  if (typeof obj === 'boolean' || typeof obj === 'string') return obj;
  if (typeof obj === 'number') return num(obj);
  if (Array.isArray(obj)) return arrayOf(obj.map(annotationValue));
  if (typeof obj === 'object') {
    return objectOf(Object.entries(obj).map(([k, v]) => [k, annotationValue(v)]));
  }
  return String(obj);
}

function pkgKey(pkgPath) {
  return pkgPath.map(writtenKey).join('/');
}

function rulePathOf(mod, rule) {
  const out = mod.package.path.map((s) => s.value);
  out.push(rule.ref.head.name);
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    out.push(seg.value);
  }
  return out;
}

function commentBody(comment) {
  const text = comment.text.slice(1);
  return text.startsWith(' ') ? text.slice(1) : text;
}

// The METADATA blocks of the module: [{lines: [comment], yaml: string}].
function metadataBlocks(mod) {
  const blocks = [];
  const comments = [...mod.comments].sort((a, b) => a.line - b.line);
  let i = 0;
  while (i < comments.length) {
    if (commentBody(comments[i]).trim() !== 'METADATA') {
      i += 1;
      continue;
    }
    const lines = [comments[i]];
    let j = i + 1;
    while (j < comments.length && comments[j].line === comments[j - 1].line + 1) {
      lines.push(comments[j]);
      j += 1;
    }
    blocks.push({ lines, yaml: lines.slice(1).map(commentBody).join('\n') });
    i = j;
  }
  return blocks;
}

function checkAnnotation(obj, target, errors) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    errors.push('annotation must be a mapping');
    return null;
  }
  for (const key of Object.keys(obj)) {
    if (!FIELDS.includes(key)) errors.push(`invalid annotation field: ${key}`);
  }
  const scope = obj.scope;
  if (scope !== undefined && (typeof scope !== 'string' || !SCOPES.includes(scope))) {
    errors.push(`invalid annotation scope: ${String(scope)}`);
  }
  if (obj.entrypoint !== undefined && typeof obj.entrypoint !== 'boolean') {
    errors.push('annotation entrypoint must be a boolean');
  }
  if (target === 'package' && obj.entrypoint !== undefined) {
    errors.push('annotation entrypoint is only valid on rule annotations');
  }
  if (target === 'rule' && scope !== undefined && scope !== 'rule' && scope !== 'document') {
    errors.push(`invalid scope for rule annotation: ${scope}`);
  }
  if (target === 'package' && scope !== undefined && scope !== 'package' && scope !== 'subpackages') {
    errors.push(`invalid scope for package annotation: ${scope}`);
  }
  if (errors.length > 0) return null;
  const ann = { ...obj, scope: scope ?? (target === 'rule' ? 'rule' : 'package') };
  return ann;
}

// parseAnnotations(program): the `annotations` stage: each METADATA block read and attached to its rule, package or
// document.
export function parseAnnotations(program) {
  const annotations = {
    pkg: new Map(),
    sub: new Map(),
    rule: new Map(),
    doc: new Map(),
  };
  program.annotations = annotations;
  const errors = [];
  const fail = (message) => errors.push({ code: CODES.compile, message });
  for (const mod of program.modules) {
    const pkgPath = mod.package.path.map((s) => s.value);
    const key = pkgKey(pkgPath);
    const rules = [...mod.rules].sort((a, b) => a.line - b.line);
    const firstRuleLine = rules.length > 0 ? rules[0].line : Infinity;
    let modulePkgAnn = null;
    for (const rule of mod.rules) rule.annotation = null;
    mod.annotation = null;
    for (const block of metadataBlocks(mod)) {
      const endLine = block.lines[block.lines.length - 1].line;
      let target = null;
      let rule = null;
      for (const r of rules) {
        if (r.line === endLine + 1) {
          target = 'rule';
          rule = r;
          break;
        }
        if (r.line > endLine + 1) break;
      }
      if (target === null) {
        if (endLine < firstRuleLine) target = 'package';
        else fail('annotation must be on a package or rule');
      }
      if (target === null) continue;
      let obj;
      try {
        obj = parseYaml(block.yaml);
      } catch (err) {
        fail(`invalid annotation: ${err.message}`);
        continue;
      }
      const local = [];
      const ann = checkAnnotation(obj, target, local);
      for (const message of local) fail(message);
      if (ann === null) continue;
      if (target === 'rule') {
        if (annotations.rule.has(rule)) {
          fail('duplicate annotation for rule');
          continue;
        }
        annotations.rule.set(rule, ann);
        rule.annotation = ann;
        if (ann.scope === 'document') {
          const pathKey = pkgKey(rulePathOf(mod, rule));
          const list = annotations.doc.get(pathKey) ?? [];
          list.push(ann);
          annotations.doc.set(pathKey, list);
        }
      } else {
        if (modulePkgAnn !== null) {
          fail('duplicate annotation for package');
          continue;
        }
        modulePkgAnn = ann;
        mod.annotation = ann;
        const store = ann.scope === 'subpackages' ? annotations.sub : annotations.pkg;
        const prev = store.get(key);
        store.set(key, prev === undefined ? ann : { ...prev, ...ann });
      }
    }
  }
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('annotations', parseAnnotations);
