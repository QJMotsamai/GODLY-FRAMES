import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHumanoid, poseCharacter, computeSkinWeights } from '../src/bio/anatomy.js';
import { createSkinMaterial, fingerprintField, irisWithPupil, capillaryRefillCurve } from '../src/bio/skin.js';
import { V, Quat } from '../src/core/math.js';
import { FluidSolver, coupleFluidCloth } from '../src/phys/fluid.js';
import { ClothSolver } from '../src/phys/cloth.js';
import { twoBoneIK, fabrik } from '../src/phys/ik.js';
import { FlowField, FlowParticles } from '../src/phys/flow.js';

test('procedural character has skeleton, weights and posable skin', () => {
  const character = buildHumanoid({ skin: { tone: 'light' } });
  assert.ok(character.bones.length >= 10);
  assert.equal(character.bindings.length, character.meshes.length);
  for (const binding of character.bindings) for (const influences of binding.weights) {
    assert.ok(Math.abs(influences.reduce((sum, x) => sum + x.weight, 0) - 1) < 1e-6);
  }
  const posed = poseCharacter(character, { leftThigh: Quat.fromAxisAngle(V(1,0,0), .3) });
  assert.equal(posed.length, character.meshes.length);
});

test('skin, fingerprint, iris and capillary refill are procedural', () => {
  const material = createSkinMaterial({ tone: 'deep', frictionRidges: true });
  const sample = material.sample(.2, .3, V(0,0,0));
  assert.equal(sample.albedo.length, 3);
  assert.ok(fingerprintField(.2,.3,4) >= 0 && fingerprintField(.2,.3,4) <= 1);
  const iris = irisWithPupil(); assert.ok(iris.mesh.geometry.vertexCount > 0);
  assert.ok(capillaryRefillCurve({ capillaryRefill: .8, hemoglobin: .5 }, 2).refill > 0);
});

test('CPU fluid, cloth, flow and IK execute without GPU', () => {
  const fluid = new FluidSolver({ nx: 4, ny: 4, nz: 4 });
  fluid.addSource(V(0,0,0), V(1,0,0), 1); fluid.step(.1, 2);
  assert.equal(fluid.velocity.length, 4*4*4*3);
  const cloth = new ClothSolver({ width: 3, height: 3 });
  coupleFluidCloth(fluid, cloth, .1); cloth.step(.1);
  assert.equal(cloth.grid.length, 9);
  const field = new FlowField(); assert.ok(field.sample(V(0,0,0), 0).len() > 0);
  const particles = new FlowParticles(4, { seed: 2 }); particles.step(0, .1); assert.equal(particles.positions.length, 4);
  const ik = twoBoneIK(V(0,0,0), V(1,0,0), V(.5,1,0), V(1,0,0));
  assert.ok(ik.middle.len() > 0);
  const chain = fabrik([V(0,0,0),V(1,0,0),V(2,0,0)], V(1,1,0));
  assert.equal(chain.length, 3);
});
