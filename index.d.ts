/**
 * Godly Frames — TypeScript declarations for the deterministic animation
 * engine. Typed scenes, replay verification, parity harness, and the
 * zero-dependency MP4/GIF/APNG encoders.
 */

// ---------- Scene document types (JSON authoring) ----------

export interface Vec3Like { 0: number; 1: number; 2: number }

export interface CameraDoc {
  position?: Vec3Like;
  target?: Vec3Like;
  up?: Vec3Like;
  fov?: number;            // 1..179
  aperture?: number;       // 0..1 thin-lens radius
  focusDistance?: number;
  near?: number;
  far?: number;
}

export interface MaterialDoc {
  name?: string;
  albedo?: Vec3Like;
  emission?: Vec3Like;
  metallic?: number;       // 0..1
  roughness?: number;      // 0..1
  ior?: number;            // 1..3
  transmission?: number;   // 0..1
  dispersion?: number;
  sssRadius?: Vec3Like;
  sssWeight?: number;
  coat?: number;
  coatRoughness?: number;
  sheen?: number;
  absorption?: Vec3Like;
  doubleSided?: boolean;
}

export interface ClipDoc { start?: number; duration?: number; trackIndex?: number }

export type MeshDoc =
  | { type: 'sphere'; radius?: number; center?: Vec3Like; scale?: Vec3Like; lat?: number; lon?: number; name?: string; material?: MaterialDoc; clip?: ClipDoc }
  | { type: 'plane'; width?: number; depth?: number; y?: number; subdiv?: number; name?: string; material?: MaterialDoc; clip?: ClipDoc }
  | { type: 'box'; width?: number; height?: number; depth?: number; center?: Vec3Like; name?: string; material?: MaterialDoc; clip?: ClipDoc }
  | { type: 'capsule'; a?: Vec3Like; b?: Vec3Like; radius?: number; radius2?: number; name?: string; material?: MaterialDoc; clip?: ClipDoc };

export type LightDoc = {
  type?: 'point' | 'area' | 'directional' | 'spot' | 'env';
  position?: Vec3Like;
  color?: Vec3Like;
  intensity?: number;
  radius?: number;
  target?: Vec3Like;
  cone?: number;
  direction?: Vec3Like;
};

export interface SceneDoc {
  id?: string;
  fps?: number;
  duration?: number;
  width?: number;
  height?: number;
  seed?: number;
  camera?: CameraDoc;
  background?: Vec3Like;
  envIntensity?: number;
  lights?: LightDoc[];
  meshes?: MeshDoc[];
}

// ---------- Validation issues (codes + fixes, Motion SDK style) ----------

export interface SceneIssue {
  severity: 'error' | 'warning';
  code: string;           // GF-E1009, GF-W2001, GF-L001, ...
  path: string;           // "meshes[0].material.roughness"
  message: string;
  suggested_fix?: string;
}

/** Validate a scene document against schema v2. */
export function validateSceneJSON(data: unknown, options?: { allowUnknownTopLevel?: boolean }): SceneIssue[];
/** Typed-scene authoring entry: validate now, throw early with fixes attached. */
export function defineScene<T extends SceneDoc>(data: T): T;
export function sceneIsValid(data: unknown): boolean;
export function formatIssues(issues: SceneIssue[]): string[];
export const SCHEMA_VERSION: number;

// ---------- RFC 6902 JSON Patch (streamed scene edits) ----------

export interface PatchOp {
  op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test';
  path: string;
  value?: unknown;
  from?: string;
}
export declare class PatchError extends Error {
  op?: string;
  path?: string;
  issues: SceneIssue[] | null;
  index?: number;
}
/** Every accepted patch leaves a renderable scene; invalid edits are rejected atomically. */
export function applyPatch(scene: unknown, patch: PatchOp[], options?: { validate?: boolean }): { scene: unknown; applied: PatchOp[] };
export function applyPatchOp(scene: unknown, op: PatchOp, options?: { validate?: boolean }): unknown;
export function getByPointer(doc: unknown, pointer: string): unknown;
export function parsePointer(pointer: string): string[];

// ---------- Fixed-step deterministic simulation ----------

export class FixedStepClock {
  constructor(options?: { fps?: number; substeps?: number });
  readonly fps: number;
  readonly substeps: number;
  readonly ticksPerSecond: number;
  readonly dt: number;
  tickFor(time: number): number;
  timeFor(tick: number): number;
  frameFor(tick: number): number;
}
export interface SimSystem {
  step(dt: number, scene?: unknown): void;
  snapshot?(): unknown;
  restore?(snapshot: unknown): void;
}
export class FixedStepSimulation {
  constructor(options?: { fps?: number; substeps?: number; systems?: SimSystem[]; seed?: number; scene?: unknown });
  readonly tick: number;
  readonly time: number;
  readonly frame: number;
  step(n?: number): number[];
  seekTick(target: number): number[];
  seekTime(time: number): number[];
  hash(): number;
  snapshot(): { tick: number; time: number; seed: number; systems: unknown[] };
  restore(snapshot: { tick: number; time: number; seed: number; systems: unknown[] }): FixedStepSimulation;
}
export class DeterministicOscillator implements SimSystem {
  constructor(options?: { phase?: number; frequency?: number; speed?: number });
  value(t?: number): number;
  step(dt: number): void;
  snapshot(): { phase: number; frequency: number; speed: number; time: number };
  restore(snapshot: { phase: number; frequency: number; speed: number; time: number }): void;
}
export function replaySimulation(options: { fps?: number; substeps?: number; systems: SimSystem[]; seed?: number; ticks: number; scene?: unknown }): {
  hashes: number[]; finalHash: number; snapshot: unknown; ticks: number;
};
export function proveSeekOrderIndependence(options: { systems: SimSystem[]; fps?: number; substeps?: number; seed?: number; ticks: number }): {
  equal: boolean; direct: number; restarted: number; halves: [number, number];
};
export function canonicalJSON(value: unknown): string;
export function hashState(state: unknown): number;

// ---------- Replay verification (provenance manifests) ----------

export interface ReplayManifest {
  manifestVersion: 1;
  engine: 'godly-frames';
  engineVersion: string;
  sceneHash: string | null;
  render: Record<string, unknown>;
  fps: number;
  frames: number;
  frameHashes: { frame: number; time: number; hash: string }[];
  sequenceHash: string;
  seekOrderIndependent: boolean;
  mismatches: number[];
}
export function buildReplayManifest(options: {
  source: SceneDoc | ((time: number, frame: number) => unknown);
  fps?: number; frames?: number; render?: Record<string, unknown>;
}): ReplayManifest;
export function compareWithGolden(manifest: ReplayManifest, golden: ReplayManifest | null): { ok: boolean; diffs: string[] };
export function sceneHash(sceneJSON: SceneDoc): string;
export function rgbHash(rgb: Uint8Array): string;
export const ENGINE_VERSION: string;

// ---------- Deterministic encoders (no FFmpeg required) ----------

export type VideoFormat = 'mp4' | 'gif' | 'apng' | 'png';
export function encodeJpeg(rgb: Uint8Array, width: number, height: number, options?: { quality?: number }): Buffer;
export function jpegDimensions(jpeg: Buffer): { width: number; height: number };
export function muxMp4(jpegs: Buffer[], options: { width: number; height: number; fps?: number }): Buffer;
export function muxMp4Avc(nalFrames: (Buffer | Buffer[])[], options: { sps: Buffer; pps: Buffer; width: number; height: number; fps?: number }): Buffer;
export interface H264Encoded {
  sps: Buffer; pps: Buffer; slices: Buffer[];
  width: number; height: number; fps: number; qp: number;
}
export function encodeH264(rgbFrames: Uint8Array[], options: { width: number; height: number; fps?: number; qp?: number }): H264Encoded;
export function annexB(encoded: H264Encoded): Buffer;
export function parseTopLevelBoxes(mp4: Buffer): { type: string; size: number; start: number }[];
export function encodeApng(frames: Uint8Array[], width: number, height: number, options?: { fps?: number; loop?: number }): Buffer;
export function encodePng(rgb: Uint8Array, width: number, height: number): Buffer;
export function decodePng(buffer: Buffer): { rgb: Uint8Array; width: number; height: number };
export function encodeGif(frames: Uint8Array[], width: number, height: number, options?: { delay?: number; loop?: number }): Buffer;
export function encodeVideo(frames: Uint8Array[], options: {
  format?: VideoFormat; fps?: number; width?: number; height?: number; quality?: number;
  encoder?: 'native' | 'h264'; qp?: number;
}): { data: Buffer | null; pngFrames?: Buffer[]; container: string; encoder: string; frames: number };
export function encodeWithFfmpeg(inputPattern: string, outputPath: string, options?: { fps?: number; crf?: number }): { ok: boolean; reason: string | null; args?: string[] };
export function probeEncoders(): {
  native: { mp4: boolean; h264: boolean; gif: boolean; apng: boolean; png: boolean };
  ffmpeg: { path: string; formats: string[]; flags: string[] } | null;
  deterministic: boolean; defaultFormat: string;
};
export function inspectMp4(mp4: Buffer): { boxes: { type: string; size: number; start: number }[]; types: string[]; valid: boolean };
export const FORMATS: VideoFormat[];
export const BITEXACT_FLAGS: string[];

// ---------- Parity harness (verified determinism, not claimed) ----------

export interface ParityCheck {
  check: string;
  pass: boolean;
  iou?: number;
  threshold?: number;
  frames?: number;
  workers?: number;
  mismatches?: number[];
  order?: number[];
  width?: number;
  height?: number;
  samples?: number;
}
export function parityReport(options: {
  source: SceneDoc | ((time: number, frame: number) => unknown);
  frames?: number; fps?: number; render?: Record<string, unknown>;
  workers?: number; silhouette?: boolean;
}): Promise<{ pass: boolean; checks: ParityCheck[]; contract: string }>;
export function checkSeekOrderParity(options: { source: unknown; frames?: number; fps?: number; render?: Record<string, unknown> }): ParityCheck;
export function checkParallelParity(options: { source: unknown; frames?: number; fps?: number; render?: Record<string, unknown>; workers?: number }): Promise<ParityCheck>;
export function checkSilhouetteParity(options: { source: unknown; width?: number; height?: number; samples?: number; threshold?: number }): ParityCheck;

// ---------- HTML compositions (HyperFrames-style data attributes) ----------

export interface CompositionManifest {
  compositionId: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  clips: { tag: string; start: number; duration: number | undefined; trackIndex: number; volume: number | undefined; id: string | null }[];
  media: unknown[];
  timelines: string[];
  clipCount: number;
}
export function parseComposition(html: string): CompositionManifest;
export function lintComposition(html: string): { issues: SceneIssue[]; manifest: CompositionManifest };
export function parseTagAttributes(tag: string): Record<string, string | boolean>;
