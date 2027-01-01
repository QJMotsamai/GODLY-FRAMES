/** face-3d-skill inspired procedural head/eye pipeline (no Blender required). */
import { buildHumanoid, poseCharacter } from '../bio/anatomy.js';
import { irisWithPupil } from '../bio/skin.js';
import { V, Mat4 } from '../core/math.js';

export class Face3DAdapter {
  constructor(options = {}) { this.options = options; }
  build() {
    const character = buildHumanoid({ ...this.options, showSkeleton: this.options.showSkeleton ?? false });
    const eye = irisWithPupil({ seed: this.options.seed || 7, color: this.options.irisColor });
    const headTransform = Mat4.translation(0, 1.86 * (this.options.scale || 1), 0.14 * (this.options.scale || 1));
    eye.mesh.transform = headTransform;
    eye.pupil.transform = headTransform;
    return { character, eye, pose: t => poseCharacter(character, { head: [Math.sin(t) * 0.05, Math.sin(t * 0.7) * 0.12, 0] }) };
  }
}

export function faceParameters(options = {}) {
  return {
    headShape: options.headShape || 'oval', skin: options.skin || 'medium',
    iris: options.iris || 'hazel', expression: options.expression || 'neutral',
    lighting: options.lighting || 'motivated soft key', camera: options.camera || '3/4 portrait',
  };
}
