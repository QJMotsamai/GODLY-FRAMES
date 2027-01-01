import { Scene, Camera, Light, planeGeometry, Mesh, Material } from '../src/core/scene.js';
import { V } from '../src/core/math.js';
import { buildHumanoid, poseCharacter } from '../src/bio/anatomy.js';
import { Quat } from '../src/core/math.js';

export function createScene({ time = 0 } = {}) {
  const character = buildHumanoid({ skin: { tone: 'brown', veinDensity: .18, seed: 22 } });
  const phase = time * Math.PI * 2 * .8;
  const meshes = poseCharacter(character, {
    leftThigh: Quat.fromAxisAngle(V(1,0,0), Math.sin(phase) * .35),
    rightThigh: Quat.fromAxisAngle(V(1,0,0), -Math.sin(phase) * .35),
    leftUpperArm: Quat.fromAxisAngle(V(1,0,0), -Math.sin(phase) * .25),
    rightUpperArm: Quat.fromAxisAngle(V(1,0,0), Math.sin(phase) * .25),
  });
  const scene = new Scene({ camera: new Camera({ position: V(2.8, 1.5, 3.8), target: V(0, 1, 0), fov: 42 }), background: [.015,.02,.03] });
  for (const mesh of meshes) scene.add(mesh);
  scene.add(new Mesh(planeGeometry(12,12,0,1), new Material({ albedo: [.08,.09,.1], roughness: .75 })));
  scene.addLight(new Light({ type: 'area', position: V(-2,4,3), intensity: 35, radius: 1, color: [1,.85,.7] }));
  scene.addLight(new Light({ type: 'directional', direction: V(.4,-1,-.4), intensity: 1.2, color: [.5,.7,1] }));
  return scene;
}
