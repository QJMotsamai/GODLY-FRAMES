import { Scene, Camera, Mesh, Material, Light, sphereGeometry, planeGeometry } from '../src/core/scene.js';
import { V } from '../src/core/math.js';
import { FluidSolver, coupleFluidCloth } from '../src/phys/fluid.js';
import { ClothSolver } from '../src/phys/cloth.js';
import { FlowField, FlowParticles } from '../src/phys/flow.js';

/** Stateful simulation example; use fixed dt for reproducible playback. */
export function createSimulation() {
  const fluid = new FluidSolver({ nx: 16, ny: 12, nz: 16 });
  const cloth = new ClothSolver({ width: 8, height: 8 });
  const particles = new FlowParticles(64, { seed: 4 });
  let time = 0;
  return {
    fluid, cloth, particles,
    step(dt = 1/30) {
      time += dt;
      fluid.addSource(V(Math.sin(time)*.5, .5, Math.cos(time)*.5), V(.2, .8, .1), .5);
      coupleFluidCloth(fluid, cloth, dt);
      fluid.step(dt, 6); cloth.step(dt); particles.step(time, dt);
      return time;
    },
    scene() {
      const scene = new Scene({ camera: new Camera({ position: V(2,2,4), target: V(0,1,0) }), background: [.01,.015,.025] });
      for (let i=0; i<particles.positions.length; i+=8) scene.add(new Mesh(sphereGeometry(.025,6,8,particles.positions[i]), new Material({ albedo: [.2,.7,1], emission: [.01,.08,.15] })));
      for (const p of cloth.grid) scene.add(new Mesh(sphereGeometry(.025,6,8,p.position), new Material({ albedo: [.8,.3,.2] })));
      scene.add(new Mesh(planeGeometry(10,10,0,1), new Material({ albedo: [.04,.05,.06] })));
      scene.addLight(new Light({ type: 'area', position: V(-2,4,3), intensity: 20, radius: 1 }));
      return scene;
    },
  };
}
