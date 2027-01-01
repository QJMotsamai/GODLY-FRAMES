/** LottieFiles motion-design-skill direction facade. */
import { SceneDirector, Shot } from '../director/director.js';
import { EASING } from '../core/timeline.js';

export class MotionDesignAdapter {
  constructor(options = {}) { this.director = options.director || new SceneDirector(options); }
  shot(options) { return this.director.addShot(options); }
  easing(name = 'smooth') { return EASING[name] || EASING.smooth; }
  spec() { return this.director.promptSpec(); }
}
export { SceneDirector, Shot };
