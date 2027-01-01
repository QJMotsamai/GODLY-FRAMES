/** Procedural character animation and absolute-time animation tracks. */
import { V, clamp, saturate, mix, smoothstep, TAU } from '../core/math.js';
import { Quat } from '../core/math.js';
import { interpolate, spring, EASING } from '../core/timeline.js';
import { poseCharacter, proceduralGait } from '../bio/anatomy.js';

export class AnimationTrack {
  constructor(name, keys, options = {}) {
    this.name = name; this.keys = keys.sort((a,b)=>a.time-b.time);
    this.options = options;
  }
  sample(time) {
    const times = this.keys.map(k=>k.time), values = this.keys.map(k=>k.value);
    return interpolate(time, times, values, { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: this.options.easing || EASING.smooth });
  }
}

export class ProceduralAnimator {
  constructor(character, options = {}) {
    this.character = character;
    this.options = options;
    this.tracks = new Map();
  }
  track(name, keys, options = {}) { this.tracks.set(name, new AnimationTrack(name, keys, options)); return this; }
  sample(time, fps = 30) {
    const phase = time * (this.options.gaitFrequency || 1.1);
    let meshes = proceduralGait(this.character, phase, { amount: this.options.gaitAmount ?? 0.35 });
    const breath = Math.sin(time * TAU * 0.22) * 0.015;
    const blink = smoothstep(0.0, 0.08, Math.abs((time % 4.2) - 2.1));
    const headTurn = Math.sin(time * 0.7) * 0.12;
    this.character.skeleton.setRotation('neck', Quat.fromEuler(breath, headTurn, 0));
    meshes = poseCharacter(this.character, { neck: Quat.fromEuler(breath, headTurn, 0) });
    return { meshes, blink, breath, phase };
  }
}

export function cameraMove({ from = [0, 1.4, 4], to = [0, 1.4, 3], start = 0, duration = 5, ease = EASING.smooth } = {}) {
  return time => {
    const t = clamp((time-start)/duration) ;
    const e = ease(t);
    return { position: from.map((v,i)=>mix(v,to[i],e)), target: [0, 1.25, 0], fov: mix(45, 38, e) };
  };
}
