/**
 * Deterministic seeded randomness. Every random stream is keyed by
 * (frame, streamId, sampleIndex) so seeking backward reproduces bit-identical
 * pixels. No Math.random(), no Date.now(), no stateful global RNG.
 */
export function hash32(x) {
  x = x | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
}
export function hashCombine(a, b) {
  return hash32((hash32(a) ^ Math.imul(b | 0, 0x9e3779b1)) | 0);
}
export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function pcg32(seed, stream = 0) {
  let state = hashCombine(seed, stream);
  const inc = (Math.imul(stream | 1, 0xda3e39cb) | 1) >>> 0;
  return function () {
    const old = state;
    state = (Math.imul(old, 747796405) + inc) >>> 0;
    let word = Math.imul(((old >>> ((old >>> 28) + 4)) ^ old) | 1, 277803737);
    word = (word >>> 22) ^ word;
    return (word >>> 0) / 4294967296;
  };
}
/** Stateless RNG for a single sample regardless of call order. */
export function sampleRng(frame, streamId, sampleIndex) {
  return pcg32(hashCombine(hashCombine(frame, streamId), sampleIndex), 0x853c49e7);
}
export function radicalInverse(base, n) {
  let f = 1 / base, r = 0;
  while (n > 0) { r += f * (n % base); n = Math.floor(n / base); f /= base; }
  return r;
}
export function halton(index, dim = 0) {
  const primes = [2, 3, 5, 7, 11, 13, 17, 19];
  return radicalInverse(primes[dim % primes.length], index + 1);
}
export function stratified(index, count, rng) { return (index + rng()) / count; }
export function r2(index, alpha = 0.7548776662466927, beta = 0.5698402909980532) {
  // Fractions must stay in [0, 1) even for negative indices (bitwise XOR with a
  // 32-bit constant produces negative ints). `x % 1` keeps the dividend's sign,
  // which used to yield negative radii and NaN lens samples.
  const fx = (index * alpha) % 1, fy = (index * beta) % 1;
  return [fx - Math.floor(fx), fy - Math.floor(fy)];
}
