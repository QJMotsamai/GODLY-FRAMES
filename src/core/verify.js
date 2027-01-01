/**
 * Replay verification and provenance manifests for Godly Frames.
 *
 * Turns the determinism contract into a checkable artifact: render a
 * sequence twice through independent scene instances and compare SHA-256
 * frame hashes. The resulting manifest is a provenance record ("same
 * input, same frames, same output") that CI can pin as a golden baseline.
 */

import { createHash } from 'node:crypto';
import { renderStill } from '../render/engine.js';
import { validateSceneJSON, SCHEMA_VERSION } from './schema.js';
import { canonicalJSON } from './sim.js';
import { sceneFromJSON } from '../director/director.js';

export const ENGINE_VERSION = '2.0.0';

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** Stable digest of a scene document (schema-versioned, canonical key order). */
export function sceneHash(sceneJSON) {
  const payload = JSON.stringify({ v: SCHEMA_VERSION, scene: canonicalJSON(sceneJSON) });
  return sha256Hex(payload);
}

/** Hash raw RGB pixels (deterministic across runs on the same engine build). */
export function rgbHash(rgb) {
  return sha256Hex(Buffer.from(rgb.buffer, rgb.byteOffset, rgb.byteLength));
}

function makeFactory(source) {
  if (typeof source === 'function') return source;
  if (source === null || typeof source !== 'object') {
    throw new Error('verify: source must be a scene JSON object or a (time, frame) => scene factory');
  }
  const errors = validateSceneJSON(source).filter(i => i.severity === 'error');
  if (errors.length) {
    const first = errors[0];
    throw new Error(`verify: scene invalid at ${first.path}: ${first.message} (fix: ${first.suggested_fix || 'n/a'})`);
  }
  return (time, frame) => sceneFromJSON(source).seek(time);
}

/**
 * Render a frame sequence twice through independent scene instances —
 * once seeking forward, once seeking in reverse — and compare SHA-256
 * frame hashes. Proves both replay determinism and seek-order
 * independence (the HyperFrames "same input, same frames, same output"
 * contract, made checkable).
 *
 * @param {object} options
 * @param {object|Function} options.source scene JSON object or factory
 * @param {number} options.fps
 * @param {number} options.frames
 * @param {object} [options.render] forwarded to renderStill (mode, width, height, samples, ...)
 * @returns {object} manifest with per-frame hashes and pass/fail result
 */
export function buildReplayManifest({ source, fps = 24, frames = 8, render = {}, engineVersion = ENGINE_VERSION } = {}) {
  const factory = makeFactory(source);
  const renderOptions = { mode: 'raster', width: 160, height: 90, ...render };
  const forward = [];
  for (let f = 0; f < frames; f++) {
    const time = f / fps;
    const result = renderStill(factory(time, f), { ...renderOptions, time, frame: f });
    forward.push({ frame: f, time: Math.round(time * 1e9) / 1e9, hash: rgbHash(result.rgb), bytes: result.png.length });
  }
  const reverse = [];
  for (let f = frames - 1; f >= 0; f--) {
    const time = f / fps;
    const result = renderStill(factory(time, f), { ...renderOptions, time, frame: f });
    reverse.push({ frame: f, hash: rgbHash(result.rgb) });
  }
  const mismatched = forward.filter((e, i) => e.hash !== reverse[frames - 1 - i].hash);
  return {
    manifestVersion: 1,
    engine: 'godly-frames',
    engineVersion,
    sceneHash: typeof source === 'object' ? sceneHash(source) : null,
    render: renderOptions,
    fps,
    frames,
    frameHashes: forward.map(e => ({ frame: e.frame, time: e.time, hash: e.hash })),
    sequenceHash: sha256Hex(forward.map(e => e.hash).join('\n')),
    seekOrderIndependent: mismatched.length === 0,
    mismatches: mismatched.map(e => e.frame),
  };
}

/** Compare a manifest against a golden baseline manifest. */
export function compareWithGolden(manifest, golden) {
  const diffs = [];
  if (!golden) return { ok: true, diffs };
  for (const key of ['frames', 'fps']) {
    if (manifest[key] !== golden[key]) diffs.push(`manifest.${key}: ${manifest[key]} != golden ${golden[key]}`);
  }
  if (manifest.sequenceHash !== golden.sequenceHash) diffs.push('sequenceHash differs');
  if (manifest.sceneHash && golden.sceneHash && manifest.sceneHash !== golden.sceneHash) {
    diffs.push('sceneHash differs (scene document changed)');
  }
  if (golden.frameHashes) {
    manifest.frameHashes.forEach((e, i) => {
      const g = golden.frameHashes[i];
      if (g && g.hash !== e.hash) {
        diffs.push(`frame ${e.frame} hash differs: ${e.hash.slice(0, 12)} != golden ${g.hash.slice(0, 12)}`);
      }
    });
    if (golden.frameHashes.length !== manifest.frameHashes.length) {
      diffs.push(`frame count differs: ${manifest.frameHashes.length} != golden ${golden.frameHashes.length}`);
    }
  }
  return { ok: diffs.length === 0, diffs };
}
