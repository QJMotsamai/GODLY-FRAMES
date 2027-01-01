/** Dream Textures adapter with a deterministic procedural CPU backend. */
import { createProceduralTextureSet, bakeTexture, textureCatalog } from '../render/textures.js';

export class DreamTexturesAdapter {
  constructor(options = {}) { this.options = options; }
  generate(options = {}) {
    const settings = { ...this.options, ...options };
    return createProceduralTextureSet(settings);
  }
  bake(width = 256, height = 256, callback, options = {}) { return bakeTexture(width, height, callback, options); }
  catalog() { return textureCatalog(); }
  /** Optional external Blender/Dream Textures command; never run implicitly. */
  async run(command, args = []) {
    if (!command) throw new Error('External Dream Textures command was not configured');
    const { spawn } = await import('node:child_process');
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { stdio: 'inherit' });
      child.on('error', reject); child.on('close', code => code === 0 ? resolve(code) : reject(new Error(`Dream Textures exited ${code}`)));
    });
  }
}
