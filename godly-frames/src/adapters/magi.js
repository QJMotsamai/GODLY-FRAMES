/**
 * MAGI-1 optional adapter and deterministic CPU chunk scheduler.
 * No trained weights are bundled. Full MAGI-1 inference/training is GPU-oriented;
 * the built-in fallback is procedural and works on CPU.
 */
import { sampleRng } from '../core/rng.js';

export class MagiAdapter {
  constructor(options = {}) { this.endpoint = options.endpoint || null; this.model = options.model || '4.5B'; this.enabled = options.enabled ?? false; }
  chunkSchedule(frameCount = 24, chunkSize = 24, concurrent = 1) {
    const chunks = [];
    for (let start = 0; start < frameCount; start += chunkSize) chunks.push({ start, end: Math.min(frameCount, start + chunkSize) });
    const groups = [];
    for (let i = 0; i < chunks.length; i += concurrent) groups.push(chunks.slice(i, i + concurrent));
    return groups;
  }
  async generate(prompt, options = {}) {
    if (this.endpoint && this.enabled) {
      const response = await fetch(this.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, model: this.model, ...options }) });
      if (!response.ok) throw new Error(`MAGI endpoint ${response.status}`);
      return response.json();
    }
    // CPU fallback: deterministic latent chunks, not a claim of MAGI inference.
    const frames = options.frames || 24;
    return Array.from({ length: frames }, (_, frame) => {
      const rng = sampleRng(frame, 0x4d414749, 0);
      return { frame, prompt, latent: [rng(), rng(), rng()] };
    });
  }
}

export function cpuChunkFallback(frames = 24, seed = 1) {
  return Array.from({ length: frames }, (_, frame) => ({ frame, seed: sampleRng(frame, seed, 0)() }));
}
