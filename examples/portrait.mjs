import { Scene, Camera, Mesh, Material, Light, sphereGeometry, planeGeometry, capsuleGeometry } from '../src/core/scene.js';
import { V, Mat4 } from '../src/core/math.js';
import { createSkinMaterial, irisWithPupil } from '../src/bio/skin.js';

/**
 * Portrait study: a skin-shaded bust framed tight enough to read as a
 * portrait, lit with a warm key / cool fill / rim trio. Camera drifts gently
 * so the same scene works as a still and as a slow motion clip.
 */
export function createScene({ time = 0 } = {}) {
  const scene = new Scene({
    camera: new Camera({
      position: V(Math.sin(time * .18) * .05, 1.87, .95),
      target: V(0, 1.79, 0),
      fov: 33,
      aperture: .004,
      focusDistance: .95,
    }),
    background: [0.006, 0.009, 0.017],
    envIntensity: .22,
  });
  const skin = createSkinMaterial({ tone: 'medium', hemoglobin: .55, capillaryRefill: .9, veinDensity: .22, seed: 12 });
  scene.add(new Mesh(sphereGeometry(.16, 44, 72, V(0, 1.82, 0), V(.88, 1.12, .92)), skin, { name: 'head' }));
  scene.add(new Mesh(capsuleGeometry(V(0, 1.58, 0), V(0, 1.80, 0), .05, .055, 18, 5), skin, { name: 'neck' }));
  scene.add(new Mesh(sphereGeometry(.20, 36, 56, V(0, 1.52, 0), V(1.45, .68, .78)), skin, { name: 'shoulders' }));
  const eye = irisWithPupil({ radius: .032, seed: 4, color: [.12, .25, .18] });
  eye.mesh.transform = Mat4.translation(-.055, 1.85, .145);
  eye.pupil.transform = Mat4.translation(-.055, 1.85, .145);
  scene.add(eye.mesh); scene.add(eye.pupil);
  const eye2 = irisWithPupil({ radius: .032, seed: 9, color: [.12, .25, .18] });
  eye2.mesh.transform = Mat4.translation(.055, 1.85, .145);
  eye2.pupil.transform = Mat4.translation(.055, 1.85, .145);
  scene.add(eye2.mesh); scene.add(eye2.pupil);
  const backdrop = new Mesh(
    planeGeometry(7, 5, 0, 1),
    new Material({ albedo: [.018, .022, .032], roughness: .92 }),
    { name: 'backdrop' },
  );
  backdrop.transform = Mat4.translation(0, 1.9, -.8).mul(Mat4.rotX(Math.PI / 2));
  scene.add(backdrop);
  scene.add(new Mesh(planeGeometry(9, 9, 0, 1), new Material({ albedo: [.045, .05, .06], roughness: .82 }), { name: 'floor' }));
  scene.addLight(new Light({ type: 'area', position: V(-1.15, 2.7, 1.35), target: V(0, 1.8, 0), color: [1, .82, .65], intensity: 26, radius: .55 }));
  scene.addLight(new Light({ type: 'area', position: V(1.35, 2.1, .95), target: V(0, 1.8, 0), color: [.45, .65, 1], intensity: 11, radius: .5 }));
  scene.addLight(new Light({ type: 'directional', direction: V(.35, -.45, -.8), color: [.5, .7, 1], intensity: 1.1 }));
  return scene;
}
