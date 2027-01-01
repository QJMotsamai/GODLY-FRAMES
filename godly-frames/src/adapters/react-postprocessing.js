/** React postprocessing effect catalogue adapted to the CPU composer. */
import { Composer, effects } from '../render/composer.js';

export const POSTPROCESSING_EFFECTS = Object.keys(effects);
export class EffectComposer {
  constructor(width, height) { this.composer = new Composer(width, height); }
  addEffect(name, options = {}) {
    if (!effects[name]) throw new Error(`Unknown postprocessing effect: ${name}`);
    this.composer.add(effects[name](options)); return this;
  }
  render(buffer, options = {}) { return this.composer.finish(buffer, options); }
}
export { effects };
