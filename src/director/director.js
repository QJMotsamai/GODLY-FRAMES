/** Shot direction, deterministic scene clips and production-ready prompt specs. */
import { Camera, Scene, Light, Material, Mesh, sphereGeometry, planeGeometry, boxGeometry, capsuleGeometry } from '../core/scene.js';
import { V } from '../core/math.js';
import { Timeline, registerTimeline, interpolate, EASING } from '../core/timeline.js';

export class Shot {
  constructor(options = {}) {
    Object.assign(this, {
      id: 'shot', start: 0, duration: 5, size: 'medium', angle: '3/4',
      lens: 50, action: 'camera push in', dialogue: '', seconds: 5,
      ...options,
    });
    this.seconds = this.duration;
  }
  spec() {
    return {
      id: this.id, start: this.start, duration: this.duration,
      sizeAngle: `${this.size} / ${this.angle}`, lens: `${this.lens}mm`,
      action: this.action, dialogue: this.dialogue, seconds: this.seconds,
    };
  }
}

export class SceneDirector {
  constructor(options = {}) {
    this.id = options.id || 'master';
    this.fps = options.fps || 30;
    this.duration = options.duration || 5;
    this.shots = [];
    this.timeline = new Timeline(this.id, this.duration, this.fps);
    this.scene = options.scene || new Scene();
  }
  addShot(options) {
    const shot = options instanceof Shot ? options : new Shot({ start: this.shots.reduce((t,s)=>t+s.duration,0), ...options });
    this.shots.push(shot);
    this.timeline.addClip({ id: shot.id, start: shot.start, duration: shot.duration, onUpdate: (p, clip) => {
      const t = clip.start + p * clip.duration;
      if (shot.camera) {
        const from = shot.camera.from || [0, 1.4, 4], to = shot.camera.to || from;
        const e = (shot.camera.ease || EASING.smooth)(p);
        this.scene.camera.position = V(...from.map((v,i)=>v+(to[i]-v)*e));
        this.scene.camera.target = V(...(shot.camera.target || [0, 1.25, 0]));
        if (shot.camera.fov) this.scene.camera.fov = shot.camera.fov;
      }
    }});
    return shot;
  }
  seek(time) { this.timeline.seek(time); this.scene.seek(time); return this.scene; }
  register(globalObj = globalThis) { registerTimeline(this.id, this.timeline, globalObj); return this; }
  promptSpec() {
    return {
      composition: this.id, fps: this.fps, duration: this.duration,
      shots: this.shots.map(s=>s.spec()),
      rules: [
        'Resolve the image before spending a video clip.',
        'Use a motivated light, an anchor object and a three-quarter angle.',
        'Keep character identity consistent across every state.',
        'Test a reverse view and a short video before final rendering.',
        'Use one deterministic frame function; never use wall-clock randomness.',
      ],
    };
  }
}

export function sceneFromJSON(data) {
  const scene = new Scene({
    camera: new Camera(data.camera || {}),
    background: data.background || [0.02, 0.02, 0.03],
    envIntensity: data.envIntensity ?? 0.08,
  });
  for (const item of data.lights || []) scene.addLight(new Light(item));
  for (const item of data.meshes || []) {
    let geometry;
    if (item.type === 'sphere') geometry = sphereGeometry(item.radius || 1, item.lat || 20, item.lon || 28, V(...(item.center || [0,0,0])), V(...(item.scale || [1,1,1])));
    else if (item.type === 'plane') geometry = planeGeometry(item.width || 10, item.depth || 10, item.y || 0, item.subdiv || 1);
    else if (item.type === 'box') geometry = boxGeometry(item.width || 1, item.height || 1, item.depth || 1, V(...(item.center || [0, 0, 0])));
    else if (item.type === 'capsule') {
      const a = V(...(item.a || [0, 0, 0])), b = V(...(item.b || [0, 1, 0]));
      geometry = capsuleGeometry(a, b, item.radius || 0.25, item.radius2 || item.radius || 0.25);
    }
    else throw new Error(`Unsupported JSON mesh type: ${item.type}`);
    const material = new Material(item.material || {});
    scene.add(new Mesh(geometry, material, { name: item.name, clip: item.clip }));
  }
  return scene;
}
