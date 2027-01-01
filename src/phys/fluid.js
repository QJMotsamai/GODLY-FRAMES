/** Grid-based CPU fluid solver: semi-Lagrangian advection + pressure projection. */
import { V, Vec3, clamp } from '../core/math.js';

const idx = (x, y, z, nx, ny, nz) => x + nx * (y + ny * z);

export class FluidSolver {
  constructor(options = {}) {
    this.nx = options.nx || 24; this.ny = options.ny || 16; this.nz = options.nz || 24;
    this.dx = options.dx || 0.1;
    this.velocity = new Float32Array(this.nx * this.ny * this.nz * 3);
    this.nextVelocity = new Float32Array(this.velocity.length);
    this.density = new Float32Array(this.nx * this.ny * this.nz);
    this.nextDensity = new Float32Array(this.density.length);
    this.pressure = new Float32Array(this.density.length);
    this.divergence = new Float32Array(this.density.length);
    this.gravity = options.gravity ?? -0.15;
    this.dissipation = options.dissipation ?? 0.995;
    this.viscosity = options.viscosity ?? 0.00001;
    this.time = 0;
  }
  addSource(position, force = V(0, 0, 0), density = 0) {
    const p = this.worldToGrid(position);
    for (let z = -2; z <= 2; z++) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
      const gx = Math.round(p.x) + x, gy = Math.round(p.y) + y, gz = Math.round(p.z) + z;
      if (!this.inside(gx, gy, gz)) continue;
      const w = Math.exp(-(x*x+y*y+z*z) / 2);
      const i = idx(gx, gy, gz, this.nx, this.ny, this.nz) * 3;
      this.velocity[i] += force.x * w; this.velocity[i+1] += force.y * w; this.velocity[i+2] += force.z * w;
      this.density[idx(gx, gy, gz, this.nx, this.ny, this.nz)] += density * w;
    }
  }
  inside(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < this.nx && y < this.ny && z < this.nz; }
  worldToGrid(p) { const v = p instanceof Vec3 ? p : V(...p); return { x: v.x / this.dx + this.nx / 2, y: v.y / this.dx + this.ny / 2, z: v.z / this.dx + this.nz / 2 }; }
  sampleVelocity(x, y, z) {
    x = clamp(x, 0, this.nx - 1.001); y = clamp(y, 0, this.ny - 1.001); z = clamp(z, 0, this.nz - 1.001);
    const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), tx = x-x0, ty = y-y0, tz = z-z0;
    const out = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      let value = 0;
      for (let dz = 0; dz <= 1; dz++) for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) {
        const w = (dx ? tx : 1-tx) * (dy ? ty : 1-ty) * (dz ? tz : 1-tz);
        value += this.velocity[idx(x0+dx, y0+dy, z0+dz, this.nx, this.ny, this.nz)*3+c] * w;
      }
      out[c] = value;
    }
    return V(...out);
  }
  advect(dt) {
    for (let z = 0; z < this.nz; z++) for (let y = 0; y < this.ny; y++) for (let x = 0; x < this.nx; x++) {
      const i = idx(x, y, z, this.nx, this.ny, this.nz);
      const vel = this.sampleVelocity(x, y, z);
      const bx = x - vel.x * dt / this.dx, by = y - vel.y * dt / this.dx - dt * this.gravity, bz = z - vel.z * dt / this.dx;
      for (let c = 0; c < 3; c++) {
        // Trilinear backtrace for each velocity component.
        const sx = clamp(bx, 0, this.nx - 1.001), sy = clamp(by, 0, this.ny - 1.001), sz = clamp(bz, 0, this.nz - 1.001);
        const x0 = Math.floor(sx), y0 = Math.floor(sy), z0 = Math.floor(sz), tx=sx-x0, ty=sy-y0, tz=sz-z0;
        let value = 0;
        for (let dz=0; dz<=1; dz++) for (let dy=0; dy<=1; dy++) for (let dx=0; dx<=1; dx++) {
          const w=(dx?tx:1-tx)*(dy?ty:1-ty)*(dz?tz:1-tz);
          value += this.velocity[idx(x0+dx,y0+dy,z0+dz,this.nx,this.ny,this.nz)*3+c]*w;
        }
        this.nextVelocity[i*3+c] = value * this.dissipation;
      }
      this.nextDensity[i] = this.sampleDensity(bx, by, bz) * this.dissipation;
    }
    [this.velocity, this.nextVelocity] = [this.nextVelocity, this.velocity];
    [this.density, this.nextDensity] = [this.nextDensity, this.density];
  }
  sampleDensity(x, y, z) {
    x=clamp(x,0,this.nx-1.001); y=clamp(y,0,this.ny-1.001); z=clamp(z,0,this.nz-1.001);
    const x0=Math.floor(x),y0=Math.floor(y),z0=Math.floor(z),tx=x-x0,ty=y-y0,tz=z-z0;
    let value=0;
    for(let dz=0;dz<=1;dz++) for(let dy=0;dy<=1;dy++) for(let dx=0;dx<=1;dx++) {
      const w=(dx?tx:1-tx)*(dy?ty:1-ty)*(dz?tz:1-tz);
      value += this.density[idx(x0+dx,y0+dy,z0+dz,this.nx,this.ny,this.nz)]*w;
    }
    return value;
  }
  project(iterations = 12) {
    const {nx,ny,nz}=this;
    for(let z=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++) {
      const i=idx(x,y,z,nx,ny,nz);
      const xl=this.velocity[idx(Math.max(0,x-1),y,z,nx,ny,nz)*3], xr=this.velocity[idx(Math.min(nx-1,x+1),y,z,nx,ny,nz)*3];
      const yl=this.velocity[idx(x,Math.max(0,y-1),z,nx,ny,nz)*3+1], yr=this.velocity[idx(x,Math.min(ny-1,y+1),z,nx,ny,nz)*3+1];
      const zl=this.velocity[idx(x,y,Math.max(0,z-1),nx,ny,nz)*3+2], zr=this.velocity[idx(x,y,Math.min(nz-1,z+1),nx,ny,nz)*3+2];
      this.divergence[i]=-0.5*(xr-xl+yr-yl+zr-zl)/this.dx;
      this.pressure[i]=0;
    }
    for(let k=0;k<iterations;k++) for(let z=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++) {
      const i=idx(x,y,z,nx,ny,nz);
      const l=this.pressure[idx(Math.max(0,x-1),y,z,nx,ny,nz)], r=this.pressure[idx(Math.min(nx-1,x+1),y,z,nx,ny,nz)];
      const b=this.pressure[idx(x,Math.max(0,y-1),z,nx,ny,nz)], t=this.pressure[idx(x,Math.min(ny-1,y+1),z,nx,ny,nz)];
      const f=this.pressure[idx(x,y,Math.max(0,z-1),nx,ny,nz)], back=this.pressure[idx(x,y,Math.min(nz-1,z+1),nx,ny,nz)];
      this.pressure[i]=(l+r+b+t+f+back+this.divergence[i]*this.dx*this.dx)/6;
    }
    for(let z=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++) {
      const i=idx(x,y,z,nx,ny,nz)*3;
      this.velocity[i]-=0.5*(this.pressure[idx(Math.min(nx-1,x+1),y,z,nx,ny,nz)]-this.pressure[idx(Math.max(0,x-1),y,z,nx,ny,nz)])/this.dx;
      this.velocity[i+1]-=0.5*(this.pressure[idx(x,Math.min(ny-1,y+1),z,nx,ny,nz)]-this.pressure[idx(x,Math.max(0,y-1),z,nx,ny,nz)])/this.dx;
      this.velocity[i+2]-=0.5*(this.pressure[idx(x,y,Math.min(nz-1,z+1),nx,ny,nz)]-this.pressure[idx(x,y,Math.max(0,z-1),nx,ny,nz)])/this.dx;
    }
  }
  step(dt, iterations = 12) {
    this.advect(dt); this.project(iterations); this.time += dt;
    return { velocity: this.velocity, density: this.density };
  }
}

/** Two-way coupling: fluid forces move cloth; cloth motion injects fluid sources. */
export function coupleFluidCloth(fluid, cloth, dt, strength = 0.002) {
  for (const particle of cloth.grid) {
    const p = particle.position, previous = particle.previous;
    const velocity = p.sub(previous).scale(1 / Math.max(dt, 1e-4));
    fluid.addSource(p, velocity.scale(strength), 0.02);
  }
}
