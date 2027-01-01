import { Scene, Camera, Mesh, Material, Light, sphereGeometry, planeGeometry } from '../src/core/scene.js';
import { V, Mat4 } from '../src/core/math.js';
import { createSkinMaterial, irisWithPupil } from '../src/bio/skin.js';

export function createScene({ time = 0 } = {}) {
  const scene = new Scene({
    camera: new Camera({ position: V(Math.sin(time * .25) * .12, 1.82, 1.25), target: V(0, 1.82, 0), fov: 38, aperture: .006, focusDistance: 1.25 }),
    background: [0.012, 0.016, 0.025], envIntensity: .12,
  });
  const skin = createSkinMaterial({ tone: 'medium', hemoglobin: .55, capillaryRefill: .9, veinDensity: .25, seed: 12 });
  const head = new Mesh(sphereGeometry(.16, 28, 40, V(0, 1.82, 0), V(.88, 1.12, .92)), skin, { name: 'head' });
  scene.add(head);
  const eye = irisWithPupil({ radius: .032, seed: 4, color: [.12, .25, .18] });
  eye.mesh.transform = Mat4.translation(-.055, 1.85, .145);
  eye.pupil.transform = Mat4.translation(-.055, 1.85, .145);
  scene.add(eye.mesh); scene.add(eye.pupil);
  const eye2 = irisWithPupil({ radius: .032, seed: 9, color: [.12, .25, .18] });
  eye2.mesh.transform = Mat4.translation(.055, 1.85, .145);
  eye2.pupil.transform = Mat4.translation(.055, 1.85, .145);
  scene.add(eye2.mesh); scene.add(eye2.pupil);
  scene.add(new Mesh(planeGeometry(8, 8, 0, 1), new Material({ albedo: [.055, .06, .07], roughness: .8 }), { name: 'floor' }));
  scene.addLight(new Light({ type: 'area', position: V(-1.2, 2.8, 1.5), target: V(0, 1.8, 0), color: [1, .82, .65], intensity: 18, radius: .65 }));
  scene.addLight(new Light({ type: 'area', position: V(1.4, 2.0, .8), color: [.45, .65, 1], intensity: 7, radius: .5 }));
  scene.addLight(new Light({ type: 'directional', direction: V(.3, -.5, -.8), color: [.5, .7, 1], intensity: .7 }));
  return scene;
}
