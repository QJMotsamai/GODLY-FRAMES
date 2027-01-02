import { Scene, Camera, Mesh, Material, Light, sphereGeometry, planeGeometry } from '../src/core/scene.js';
import { V, Mat4, clamp } from '../src/core/math.js';
import { Timeline, spring, EASING } from '../src/core/timeline.js';

/**
 * Motion-graphic ident: five coated orbs rise out of frame on staggered
 * springs, hold a gentle bob, and the camera drifts laterally. A dim
 * gradient backdrop keeps the silhouettes separated from the background.
 */
export function createScene({ time = 0, frame = 0, fps = 30 } = {}) {
  const scene = new Scene({
    camera: new Camera({ position: V(Math.sin(time * .25) * .3, .5, 4.3), target: V(0, .1, 0), fov: 40 }),
    background: [.012, .018, .034],
    envIntensity: .5,
  });
  const timeline = new Timeline('motion', 5, fps);
  timeline.to('zoom', [0, 2, 5], [1.12, 1, 1]);
  timeline.to('reveal', [0, .8], [0, 1], { easing: EASING.easeOutExpo });
  const state = timeline.seek(time);
  const palette = [
    [.85, .25, .15], [.95, .65, .15], [.2, .75, .35], [.15, .45, .9], [.7, .3, .85],
  ];
  for (let i = 0; i < 5; i++) {
    const entrance = spring({ frame, fps, delay: i * 4, config: { mass: .7, damping: 12, stiffness: 130 }, from: -1.6, to: 0 });
    const albedo = palette[i];
    const material = new Material({
      albedo,
      metallic: .15,
      roughness: .26,
      coat: .6,
      emission: albedo.map(c => c * .05),
    });
    const mesh = new Mesh(sphereGeometry(.3 + i * .07, 28, 44), material, { name: `orb-${i}` });
    mesh.transform = Mat4.translation((i - 2) * .8, entrance + Math.sin(time * 2 + i) * .12, 0).mul(Mat4.scale(state.zoom));
    scene.add(mesh);
  }
  const backdropMaterial = new Material({
    albedo: [.02, .03, .05],
    roughness: .95,
    texture: (u, v, p) => {
      const t = clamp((p.y + 3) / 9, 0, 1);
      return {
        albedo: [.015 + .03 * t, .022 + .045 * t, .04 + .09 * t],
        emission: [.004 + .012 * t, .006 + .02 * t, .012 + .04 * t],
      };
    },
  });
  const backdrop = new Mesh(planeGeometry(16, 9, 0, 1), backdropMaterial, { name: 'backdrop' });
  backdrop.transform = Mat4.translation(0, 1.5, -4.5).mul(Mat4.rotX(Math.PI / 2));
  scene.add(backdrop);
  scene.add(new Mesh(planeGeometry(24, 24, -2, 1), new Material({ albedo: [.02, .024, .04], roughness: .8 }), { name: 'floor' }));
  scene.addLight(new Light({ type: 'area', position: V(-2.6, 3.2, 3.6), target: V(0, .2, 0), intensity: 140, radius: 1.3, color: [.55, .72, 1] }));
  scene.addLight(new Light({ type: 'point', position: V(2.6, 1.2, 2.6), intensity: 55, color: [1, .32, .18] }));
  scene.addLight(new Light({ type: 'directional', direction: V(.2, -.6, -1), color: [.6, .75, 1], intensity: 1.4 }));
  return scene;
}
