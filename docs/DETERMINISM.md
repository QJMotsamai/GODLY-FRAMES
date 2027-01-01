# The Godly Frames determinism contract

Determinism here is not a README adjective — every clause below is enforced
by code and tested by `npm test`, and most of them are checkable on *your*
scene in one command:

```bash
godly verify scene.json            # replay proof: forward vs reverse render, SHA-256 frame hashes
godly parity scene.json            # seek-order + worker-parallel + raster/tracer-silhouette checks
godly video scene.json --format mp4   # byte-identical MP4 across runs (compare sha256 output)
```

## 1. Time comes from frame numbers, never the wall clock

Playback time is `frame / fps`. There is no `Date.now()`, no
`performance.now()`, no ambient frame delta in the render path. The HTML
lint (`godly lint composition.html`) rejects wall-clock reads inside
compositions with codes and fixes:

| Code | Violation | Fix |
|------|-----------|-----|
| GF-L001 | `Math.random()` | `sampleRng(frame, streamId, i)` or `mulberry32(seed)` |
| GF-L002 | `Date.now()` | derive time from `frame / fps` |
| GF-L004 | `performance.now()` | seek animations to the frame time |
| GF-L005 | `fetch()` / XHR during render | pre-load assets |
| GF-L006 | `.play()` on media | seek `currentTime = frame / fps` |

## 2. Randomness is keyed, stateless, and seekable

Every random stream is derived from `(frame, streamId, sampleIndex)` via a
stateless PCG variant (`src/core/rng.js`). Seeking backward reproduces
bit-identical pixels; there is no global RNG state to advance.

## 3. Simulation advances in fixed integer steps

`FixedStepSimulation` (`src/core/sim.js`) drives physics and procedural
systems on an integer tick grid: `time = tick / ticksPerSecond`, never an
accumulated float. Hashes after every tick make state evolution
checkable; `proveSeekOrderIndependence()` demonstrates that independent
schedules produce identical trajectories.

## 4. Render order cannot change output

Frames are pure functions of `(frame, spec)`. The parity harness proves it
three ways (`src/render/parity.js`):

1. **seek-order parity** — frames rendered in a seeded shuffled order hash
   identically to the sequential run;
2. **parallel parity** — frames rendered across `node:worker_threads` are
   byte-identical to sequential rendering (multi-core, any schedule);
3. **silhouette parity** — the scanline rasterizer and the Monte Carlo path
   tracer agree on the primary-hit silhouette (IoU ≥ 0.99; currently
   ≈ 0.995 on the reference scene) — both backends trace the same geometry
   through the same camera.

## 5. Output containers are byte-reproducible

- The native MP4 muxer (`src/render/mp4.js`) writes zero creation/modification
  timestamps and a fixed box order, so identical frames produce
  byte-identical MP4 files — verified with `sha256` in `godly video` output.
- The JPEG encoder (`src/render/jpeg.js`) uses only fixed Annex K tables
  and IEEE-754-specified arithmetic — no platform variance.
- GIF and APNG encoders are equally deterministic; APNG is lossless.
- When FFmpeg is installed, `--encoder ffmpeg` uses pinned bit-exact flags
  for an H.264 master. It is optional: **MP4 works without FFmpeg** because
  the Motion-JPEG track is muxed natively.

## 6. Replay proofs are artifacts you can pin

`godly verify scene.json --out replay.json` produces a manifest:

```json
{
  "engine": "godly-frames",
  "engineVersion": "2.0.0",
  "sceneHash": "…sha256 of the scene document…",
  "sequenceHash": "…sha256 over per-frame hashes…",
  "frameHashes": [{ "frame": 0, "time": 0, "hash": "…" }, …],
  "seekOrderIndependent": true
}
```

Pin it in CI (`--golden replay.json`) and any visual regression is caught
as a specific frame hash mismatch — the "same input, same frames, same
output" claim, converted from marketing to a failing test.

## 7. The contract covers HTML compositions too

`godly lint` scans compositions for the determinism violations above,
checks composition metadata (`data-composition-id`, `data-width`,
`data-height`, `data-fps`) and clip in/out points, and returns the same
coded-issue shape as scene validation. Headless capture seeks every frame
through `window.__timelines` / `window.frame(t, n)` — no real-time playback
is ever involved.
