# Animation engine comparison

Honest positioning against the deterministic code-video peer set as of
early 2027. "Deterministic" and "CPU-capable" are table stakes in this
category — the question is which engine *verifies* its determinism, and
what workflow it enables that others do not.

## Feature matrix

| Capability | HyperFrames | Motion SDK | DefinedMotion | AnimForge | **Godly Frames 2.0** |
|---|---|---|---|---|---|
| Deterministic render contract | yes (documented) | yes | yes | yes | **yes — enforced by lint + tests** |
| Replay proof artifact (frame hashes, golden baseline) | LFS baselines in CI | golden-image tests | verification CLI | render reports | **`godly verify` + SHA-256 manifest + `--golden`** |
| Typed scenes with coded errors + suggested fixes | data attributes + lint | typed TS + validator | TypeScript | JSON scenes | **schema v2 + `defineScene` + JSON Schema + `.d.ts`** |
| Fixed-step simulation with hash trajectory | — | yes | yes | — | **`FixedStepSimulation` + per-tick hashes** |
| Streamed RFC 6902 scene patches | — | yes | — | — | **`godly patch` (schema-validated, atomic)** |
| HTML → video composition format | **native strength** | — | — | — | data-attribute parser + lint + capture |
| MP4 without FFmpeg | — | — | — | — | **native MJPEG muxer, byte-identical, zero deps** |
| MP4 via FFmpeg (H.264 universal) | yes (required) | yes | yes (required) | yes (required) | **optional, pinned bit-exact flags** |
| GIF / APNG / PNG sequence | GIF, PNG | GIF/PNG | — | GIF/APNG | **all native, no external encoder** |
| CPU/GPU (or multi-backend) parity *harness with a number* | — | **CPU/GPU 99.9% test** | — | backend probe | **raster/tracer IoU ≥ 0.99 + worker/sequential byte-parity** |
| Multi-core rendering proven bit-exact | documented property | rows-in-order | — | `--jobs N` | **worker-threads parity test** |
| Deterministic 2D/3D technical animation | 2D/DOM | 3D | 2D+3D (Three.js) | 2D/3D | 3D scene graph + BVH + raster + path tracing |
| Headless motion-graphics rendering | Chrome-based | native | Vite viewer | numpy/CuPy | pure Node + optional Chrome capture |
| Agent APIs | skills + CLI | MCP + TS SDK | CLI for CI/agents | REST + MCP | **HTTP + MCP + CLI, JSON-first** |
| Runtime dependencies | Node 22+, FFmpeg, Chromium | Rust toolchain | Node 24+, Three.js | Python, numpy | **Node ≥ 20, zero runtime deps** |
| Physics/biology extras | — | physics | — | — | **cloth/PBD/fluid/flow/IK, skin/anatomy** |

## What Godly Frames adds that the peers do not ship

1. **Self-contained MP4.** HyperFrames and AnimForge require FFmpeg;
   Motion SDK requires a Rust build. Godly Frames muxes a standards-valid
   MP4 (MJPEG track) from pure JavaScript with zero dependencies, and the
   output is byte-identical across runs — FFmpeg is optional, used only for
   an H.264 master with pinned bit-exact flags.
2. **Determinism as an executable artifact.** `godly verify` emits a
   replay manifest (`sceneHash`, per-frame SHA-256, `sequenceHash`,
   `seekOrderIndependent`) that CI pins with `--golden`. `godly parity`
   runs seek-order, worker-parallel, and cross-backend (IoU) checks.
   The claims have numbers and exit codes.
3. **Typed scenes without a new language.** Schema-validated JSON scenes
   plus `defineScene`, draft-07 JSON Schema, and TypeScript declarations —
   validation errors arrive as `{ code, path, message, suggested_fix }`,
   the same shape the HTML linter emits.
4. **Patch streaming.** Scenes accept RFC 6902 JSON Patch streams where
   every accepted patch leaves a renderable scene — the agent-loop pattern
   Motion SDK pioneered, now schema-guarded.
5. **One runtime for everything.** Scene rendering, simulation, composition
   linting, encoding, agent APIs: Node ≥ 20, no FFmpeg, no Chromium, no
   Rust, no Python. The optional pieces (Chrome capture, FFmpeg H.264,
   GPU adapters) degrade gracefully with explicit probes.

## Where peers are still ahead

- **HyperFrames' ecosystem**: registry of ~450 blocks, browser studio,
  cloud rendering, sharing, audio mixing. Godly Frames has no hosted
  component.
- **Motion SDK's WebGPU raster**: a real GPU render path with a matched
  CPU integrator at 99.9% of pixels. Godly Frames' GPU story today is the
  parity harness plus documented backend abstraction, not a production
  GPU rasterizer.
- **DefinedMotion's LaTeX/SVG math toolkit** and Manim-style math
  animation ergonomics.
- **AnimForge's studio UI** (block graph, polyglot REST clients, export
  estimation).

No universal superiority is claimed over any tool without a benchmark on
your workload; the matrix above is about shipped, verifiable capabilities.
