import { Scene, Camera, Mesh, Material, Light, sphereGeometry, planeGeometry, boxGeometry } from '../src/core/scene.js';
import { V, Mat4 } from '../src/core/math.js';

/**
 * Path-tracer showcase: a diffuse sphere, a polished metal sphere and a
 * dispersive glass sphere on a glossy floor, lit by a warm key and a cool
 * rim. Geometry is static; the camera orbits and the key light breathes, so
 * a whole clip can reuse one BVH.
 */
/**
 * Advance the camera and the breathing lights. Geometry is static, so a
 * render loop can call this on one scene and reuse a single BVH.
 */
export function applyFrame(scene, time) {
  scene.camera.position = V(Math.sin(time * .11) * 2.9, 1.0 + Math.sin(time * .1) * .1, 2.9 * Math.cos(time * .11));
  scene.camera.target = V(0, .7, 0);
  scene.lights[0].intensity = 140 + Math.sin(time * .9) * 16;
  scene.lights[1].intensity = 80 + Math.sin(time * .7 + 1.3) * 10;
  return scene;
}

export function createScene({ time = 0 } = {}) {
  const scene = new Scene({
    camera: new Camera({ position: V(0, 1.0, 2.9), target: V(0, .7, 0), fov: 40, aperture: .003, focusDistance: 2.9 }),
    background: [.012, .02, .038],
    envIntensity: .5,
  });
  scene.add(new Mesh(
    planeGeometry(30, 30, 0, 1),
    new Material({ albedo: [.045, .05, .065], roughness: .3, metallic: .1 }),
    { name: 'floor' },
  ));
  const backdrop = new Mesh(
    planeGeometry(30, 12, 0, 1),
    new Material({ albedo: [.012, .016, .028], roughness: .9 }),
    { name: 'backdrop' },
  );
  backdrop.transform = Mat4.translation(0, 4, -6).mul(Mat4.rotX(Math.PI / 2));
  scene.add(backdrop);
  scene.add(new Mesh(
    sphereGeometry(.55, 24, 36, V(-1.15, .55, 0)),
    new Material({ albedo: [.72, .18, .1], roughness: .5 }),
    { name: 'diffuse' },
  ));
  scene.add(new Mesh(
    sphereGeometry(.62, 28, 44, V(0, .62, 0)),
    new Material({ albedo: [.95, .76, .32], metallic: 1, roughness: .16 }),
    { name: 'gold' },
  ));
  scene.add(new Mesh(
    sphereGeometry(.58, 28, 44, V(1.2, .58, .1)),
    new Material({ albedo: [.9, .95, 1], transmission: 1, ior: 1.52, dispersion: .012, roughness: .03 }),
    { name: 'glass' },
  ));
  scene.add(new Mesh(
    boxGeometry(.5, .5, .5, V(-2.1, .25, -.6)),
    new Material({ albedo: [.2, .5, .8], roughness: .3, metallic: .2 }),
    { name: 'box' },
  ));
  const key = new Light({ type: 'area', position: V(-2.5, 3.4, 3.2), target: V(0, .6, 0), color: [1, .82, .62], intensity: 140, radius: 1.1 });
  const rim = new Light({ type: 'area', position: V(2.8, 2.2, -1.5), target: V(0, .8, 0), color: [.4, .62, 1], intensity: 80, radius: .9 });
  scene.addLight(key);
  scene.addLight(rim);
  scene.addLight(new Light({ type: 'directional', direction: V(.3, -.7, -.6), color: [.7, .8, 1], intensity: 2 }));
  return applyFrame(scene, time);
}
