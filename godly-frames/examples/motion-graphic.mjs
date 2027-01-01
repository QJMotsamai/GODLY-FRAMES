import { Scene, Camera, Mesh, Material, Light, sphereGeometry, planeGeometry } from '../src/core/scene.js';
import { V, Mat4 } from '../src/core/math.js';
import { Timeline, spring, interpolate, EASING } from '../src/core/timeline.js';

export function createScene({ time = 0, frame = 0, fps = 30 } = {}) {
  const scene = new Scene({ camera: new Camera({ position: V(0,0,6), target: V(0,0,0), fov: 45 }), background: [.01,.012,.025] });
  const timeline = new Timeline('motion', 5, fps);
  timeline.to('zoom', [0, 2, 5], [1.15, 1, 1]);
  timeline.to('reveal', [0, .8], [0, 1], { easing: EASING.easeOutExpo });
  const state = timeline.seek(time);
  const material = new Material({ albedo: [.12,.35,.8], metallic: .65, roughness: .18, emission: [.01,.02,.08] });
  for (let i = 0; i < 5; i++) {
    const entrance = spring({ frame, fps, delay: i * 4, config: { mass: .7, damping: 12, stiffness: 130 }, from: -2, to: 0 });
    const mesh = new Mesh(sphereGeometry(.35 + i * .08, 16, 24), material, { name: `orb-${i}` });
    mesh.transform = Mat4.translation((i-2)*.85, entrance + Math.sin(time*2+i)*.15, 0).mul(Mat4.scale(state.zoom));
    scene.add(mesh);
  }
  scene.add(new Mesh(planeGeometry(20,20,-2,1), new Material({ albedo: [.025,.03,.05], roughness: .7 })));
  scene.addLight(new Light({ type: 'area', position: V(-3,4,5), intensity: 30, radius: 1.5, color: [.5,.7,1] }));
  scene.addLight(new Light({ type: 'point', position: V(3,1,3), intensity: 15, color: [1,.3,.15] }));
  return scene;
}
