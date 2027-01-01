/**
 * RFC 6902 JSON Patch for scene documents.
 *
 * Agents can stream scene edits as patches (the Motion SDK pattern): every
 * accepted patch leaves the scene renderable because each operation is
 * validated against the scene schema after application. A patch that would
 * break the schema is rejected atomically with the schema issue attached.
 *
 * Supported operations: add, remove, replace, move, copy, test.
 * JSON Pointers follow RFC 6901 including ~0 / ~1 escaping.
 */

import { validateSceneJSON } from './schema.js';

export class PatchError extends Error {
  constructor(message, { op, path, issues } = {}) {
    super(message);
    this.name = 'PatchError';
    this.op = op;
    this.path = path;
    this.issues = issues || null;
  }
}

/** Parse a JSON Pointer (RFC 6901) into unescaped tokens. */
export function parsePointer(pointer) {
  if (pointer === '') return [];
  if (typeof pointer !== 'string') throw new PatchError(`JSON pointer must be a string, got ${typeof pointer}`, { path: pointer });
  if (!pointer.startsWith('/')) throw new PatchError(`Invalid JSON pointer "${pointer}": must start with "/" or be empty`, { path: pointer });
  return pointer.slice(1).split('/').map(t => t.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function serializePointer(tokens) {
  return tokens.map(t => `/${String(t).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('') || '';
}

function resolveTarget(doc, tokens, { createMissing = false } = {}) {
  let node = doc;
  for (let i = 0; i < tokens.length - 1; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];
    const isNextArrayIndex = typeof next === 'string' && /^0|[1-9]\d*$/.test(next);
    if (Array.isArray(node)) {
      const idx = Number(token);
      if (!Number.isInteger(idx) || idx < 0 || idx >= node.length) {
        throw new PatchError(`Pointer segment "${token}" does not index an array of length ${node.length}`, { path: serializePointer(tokens.slice(0, i + 1)) });
      }
      node = node[idx];
    } else if (node !== null && typeof node === 'object') {
      if (!(token in node)) {
        if (createMissing && !isNextArrayIndex) node[token] = {};
        else throw new PatchError(`Pointer segment "${token}" not found on object`, { path: serializePointer(tokens.slice(0, i + 1)) });
      }
      node = node[token];
    } else {
      throw new PatchError(`Cannot descend into non-object at "${serializePointer(tokens.slice(0, i))}"`, { path: serializePointer(tokens) });
    }
  }
  return node;
}

function lastTokenTarget(doc, tokens, op) {
  if (tokens.length === 0) {
    if (op === 'add') throw new PatchError('Cannot add at the document root; target a field like "/meshes"', { op, path: '' });
    return { parent: null, key: null, isRoot: true };
  }
  const parent = resolveTarget(doc, tokens);
  const key = tokens[tokens.length - 1];
  if (Array.isArray(parent)) {
    if (key === '-' && op === 'add') return { parent, key: parent.length, isRoot: false }; // RFC 6902 append
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx < 0 || idx > parent.length) {
      throw new PatchError(`Array index "${key}" out of range (length ${parent.length})`, { op, path: serializePointer(tokens) });
    }
    return { parent, key: idx, isRoot: false };
  }
  if (parent === null || typeof parent !== 'object') {
    throw new PatchError(`Cannot ${op} inside a primitive`, { op, path: serializePointer(tokens) });
  }
  return { parent, key, isRoot: false };
}

function deepClone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }

function applyOne(doc, op) {
  if (op === null || typeof op !== 'object') throw new PatchError('Patch operation must be an object', { op });
  const { op: kind, path, value } = op;
  if (!kind) throw new PatchError('Patch operation is missing "op"', { op });
  if (typeof path !== 'string') throw new PatchError('Patch operation is missing a string "path"', { op });

  switch (kind) {
    case 'add': {
      if (value === undefined) throw new PatchError('"add" requires "value"', { op, path });
      const { parent, key, isRoot } = lastTokenTarget(doc, parsePointer(path), 'add');
      if (isRoot) return deepClone(value);
      if (Array.isArray(parent)) parent.splice(key, 0, deepClone(value));
      else parent[key] = deepClone(value);
      return doc;
    }
    case 'replace': {
      if (value === undefined) throw new PatchError('"replace" requires "value"', { op, path });
      const { parent, key, isRoot } = lastTokenTarget(doc, parsePointer(path), 'replace');
      if (isRoot) return deepClone(value);
      if (Array.isArray(parent)) {
        if (key >= parent.length) throw new PatchError(`"replace" index ${key} out of range (length ${parent.length})`, { op, path });
      } else if (!(key in parent)) {
        throw new PatchError(`"replace" target "${path}" does not exist; use "add" to create it`, { op, path });
      }
      if (Array.isArray(parent)) parent[key] = deepClone(value);
      else parent[key] = deepClone(value);
      return doc;
    }
    case 'remove': {
      const { parent, key, isRoot } = lastTokenTarget(doc, parsePointer(path), 'remove');
      if (isRoot) throw new PatchError('Cannot remove the document root', { op, path });
      if (Array.isArray(parent)) parent.splice(key, 1);
      else {
        if (!(key in parent)) throw new PatchError(`"remove" target "${path}" does not exist`, { op, path });
        delete parent[key];
      }
      return doc;
    }
    case 'move': {
      const from = op.from;
      if (typeof from !== 'string') throw new PatchError('"move" requires a string "from"', { op, path });
      const docAfterRemove = structuredCloneish(doc);
      applyOne(docAfterRemove, { op: 'remove', path: from });
      const value = getByPointer(doc, from);
      applyOne(docAfterRemove, { op: 'add', path, value });
      return docAfterRemove;
    }
    case 'copy': {
      const from = op.from;
      if (typeof from !== 'string') throw new PatchError('"copy" requires a string "from"', { op, path });
      const value = getByPointer(doc, from);
      return applyOne(doc, { op: 'add', path, value });
    }
    case 'test': {
      const actual = getByPointer(doc, path);
      if (JSON.stringify(actual) !== JSON.stringify(value)) {
        throw new PatchError(`"test" failed at "${path}": expected ${JSON.stringify(value)}, found ${JSON.stringify(actual)}`, { op, path });
      }
      return doc;
    }
    default:
      throw new PatchError(`Unknown op "${kind}". Supported: add, remove, replace, move, copy, test`, { op, path });
  }
}

function structuredCloneish(v) { return JSON.parse(JSON.stringify(v)); }

export function getByPointer(doc, pointer) {
  const tokens = parsePointer(pointer);
  if (tokens.length === 0) return doc;
  const node = resolveTarget(doc, tokens);
  const key = tokens[tokens.length - 1];
  if (Array.isArray(node)) {
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx >= node.length) throw new PatchError(`Pointer "${pointer}" does not resolve`, { path: pointer });
    return node[idx];
  }
  if (node === null || typeof node !== 'object' || !(key in node)) throw new PatchError(`Pointer "${pointer}" does not resolve`, { path: pointer });
  return node[key];
}

/**
 * Apply a single RFC 6902 operation. Throws PatchError on structural
 * failure; validates the result against the scene schema when
 * `validate` is true (default) so the scene is always renderable.
 */
export function applyPatchOp(scene, op, { validate = true } = {}) {
  const next = applyOne(structuredCloneish(scene), op);
  if (validate) {
    const issues = validateSceneJSON(next).filter(i => i.severity === 'error');
    if (issues.length) {
      throw new PatchError(`Patch would make the scene invalid: ${issues[0].path}: ${issues[0].message}`,
        { op: op?.op, path: op?.path, issues });
    }
  }
  return next;
}

/**
 * Apply an ordered list of patch operations. Returns { scene, applied }.
 * Atomic: if any operation fails, the original scene is returned unchanged
 * and the error carries the failing index.
 */
export function applyPatch(scene, patch, options = {}) {
  let current = structuredCloneish(scene);
  const applied = [];
  for (let i = 0; i < patch.length; i++) {
    try {
      current = applyPatchOp(current, patch[i], options);
      applied.push(patch[i]);
    } catch (error) {
      error.index = i;
      error.partial = applied;
      throw error;
    }
  }
  return { scene: current, applied };
}
