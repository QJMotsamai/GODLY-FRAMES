# Godly Frames

[![Godly Frames animated preview](docs/assets/godly-frames-readme-preview.gif)](docs/assets/godly-frames-readme-preview.mp4)

*8-second, 1080p 60 fps explainer: 2× supersampled Headless Shell + real CPU path-traced panels · [Watch the MP4](docs/assets/godly-frames-readme-preview.mp4) · [Composition source](examples/repo-fast-explainer.html)*

Godly Frames is a code-based, deterministic, CPU-first 3D animation and motion-graphics studio. It combines a JavaScript scene graph, procedural materials and biology, position-based physics, analytical animation, a Monte Carlo path tracer, a z-buffer rasterizer, and optional upstream integrations.

The design rule is simple: **the same frame number produces the same image**. Built-in rendering does not require a GPU or wall-clock randomness.

**Contributer: qophe junior motsamai**

## What's new in v2.0 — determinism you can verify, video without FFmpeg

v2.0 closes the gap with the deterministic code-video toolset (HyperFrames,
Motion SDK, DefinedMotion, AnimForge) and adds capabilities none of them
ship — see [docs/COMPARE.md](docs/COMPARE.md) for the feature matrix:

- **Typed scenes with actionable errors.** Schema-v2 validation
  (`godly validate`) returns `{ code, path, message, suggested_fix }`;
  `defineScene()` fails at authoring time. Ships with a draft-07 JSON
  Schema (`types/scene.schema.json`) and TypeScript declarations
  (`index.d.ts`).
- **Replay proofs, not claims.** `godly verify` renders a sequence forward
  *and in reverse* through fresh scene instances and compares SHA-256 frame
  hashes. The manifest (`sequenceHash`, `sceneHash`, per-frame hashes) pins
  in CI with `--golden`: "same input, same frames, same output" becomes a
  failing test instead of a README line.
- **Native MP4 with zero dependencies.** A pure-JS deterministic JPEG
  encoder plus an ISO-BMFF muxer (`src/render/jpeg.js`, `src/render/mp4.js`)
  produce a standards-valid MP4 — no FFmpeg, no native code, zero
  timestamps, byte-identical output across runs (the printed `sha256` is
  the proof). GIF and lossless APNG encoders are built in too. FFmpeg is
  optional and used only for pinned bit-exact H.264 masters.
- **A parity harness with numbers.** `godly parity` proves seek-order
  independence, worker-parallel byte-parity (multi-core renders are
  bit-exact), and rasterizer/path-tracer silhouette agreement (IoU ≥ 0.99).
- **Fixed-step simulation.** `FixedStepSimulation` drives physics on an
  integer tick grid with per-tick hashes — state evolution is checkable,
  and seek-order independence of the simulation is provable
  (`proveSeekOrderIndependence()`).
- **Streamed scene patches.** RFC 6902 JSON Patch (`godly patch`) where
  every accepted patch leaves a renderable scene; schema-invalid edits are
  rejected atomically with the reason.
- **HTML composition linting.** `godly lint` extracts the data-attribute
  composition manifest and rejects determinism violations (`Math.random`,
  `Date.now`, `performance.now`, render-time network I/O, `.play()`) with
  codes and fixes — the same contract as scene validation.

## Repository presentation

The 3D panels are genuine renders of Godly Frames' own CPU path tracer and rasterizer (GGX + AgX, variance-guided à-trous denoising). The crisp 1080p typography is captured through the optional fast composition pipeline below — no stock footage or external media.

- [Animated README preview](docs/assets/godly-frames-readme-preview.gif) — 960×540, 8-second, 60 fps looping GIF with palettegen/ordered dithering.
- [README explainer video](docs/assets/godly-frames-readme-preview.mp4) — **1920×1080, 60 fps H.264** (`crf 16`, `veryfast`, `tune animation`), explaining the deterministic rule, both renderers, replay proofs, and the artifact/agent APIs.
- [Fast composition source](examples/repo-fast-explainer.html) — deterministic `window.godlySeek(seconds)` timeline; 2× supersampled (`3840×2160`) capture sharded across parallel workers, lanczos-downscaled and encoded with FFmpeg.
- [Path-traced stills](docs/assets/godly-frames-still-portrait.png), [raster still](docs/assets/godly-frames-still-portrait-raster.png), [motion still](docs/assets/godly-frames-still-motion.png), [showcase still](docs/assets/godly-frames-still-showcase.png) — denoised CPU renders used by the explainer.
- [High-resolution cover](docs/assets/godly-frames-cover.png) and [workflow graphic](docs/assets/godly-frames-workflow.png) — posters composed from path-traced panels with `scripts/compose-poster.mjs`.
- [18-second captioned explainer](docs/assets/godly-frames-explainer.mp4) — separate quick-start walkthrough; [script](docs/EXPLAINER_SCRIPT.md) and [SRT](docs/assets/godly-frames-explainer.srt).
- [Hashtag and GitHub topics guidance](docs/HASHTAGS.md) for repository and social posts.
- [Asset provenance and licensing](docs/assets/README.md) for the curated media.

Reproduce the preview with `npm run fast -- --composition examples/repo-fast-explainer.html --width 1920 --height 1080 --fps 60 --duration 8 --scale 2 --workers 4 --out preview.mp4 --gif preview.gif`. Bun + Playwright Chromium Headless Shell + FFmpeg are optional; the core engine, `godly still/render/video`, and all tests stay zero-dependency. Native `--footage` and `--audio` flags route real footage and sample-accurate audio mixing through FFmpeg's filter graph instead of browser screenshots.

## Quick start

Use a current Node.js release (>= 20). The core has no required runtime npm dependencies; Playwright is optional for browser capture adapters, FFmpeg is optional and only needed for H.264 masters (`--encoder ffmpeg`) — native MP4/GIF/APNG encoding is built in.

```bash
npm install
npm test
npm run doctor

node src/cli/godly.mjs still examples/scene.json \
  --width 1280 --height 720 --mode raster --out out/still.png

node src/cli/godly.mjs render examples/motion-graphic.mjs \
  --width 640 --height 360 --fps 30 --duration 5 --mode raster --out out/frames

node src/cli/godly.mjs render examples/motion-graphic.mjs \
  --width 320 --height 180 --fps 30 --duration 2 --gif out/preview.gif

# v2: deterministic MP4 without ffmpeg — byte-identical output (sha256 printed)
node src/cli/godly.mjs video examples/scene.json --fps 30 --width 640 --height 360 \
  --format mp4 --out out/demo.mp4

# v2: replay proof + parity harness + typed validation + composition lint
node src/cli/godly.mjs verify examples/scene.json --frames 24 --out out/replay.json
node src/cli/godly.mjs parity examples/scene.json --frames 4 --workers 2
node src/cli/godly.mjs validate examples/scene.json
node src/cli/godly.mjs lint examples/composition.html
```

`render` writes numbered PNG files and `manifest.json`. `video` encodes MP4/GIF/APNG natively (or from an existing PNG frame directory). Open `examples/preview.html` through `npm run preview`, or use `examples/hyperframes.html` for the paused `window.__timelines` contract. The full command reference is [docs/CLI.md](docs/CLI.md).

## What is included

| Area | Implementation |
| --- | --- |
| Deterministic motion | HyperFrames-style `window.__timelines`, Remotion-style `interpolate()` and closed-form `spring()`, Motion Canvas-style signals and coroutine director |
| Verified determinism (v2) | Replay manifests with SHA-256 frame hashes and golden baselines, parity harness (seek-order, worker-parallel, raster/tracer IoU), fixed-step simulation with hash trajectories |
| Typed scenes (v2) | Schema-v2 validator with `{code, path, message, suggested_fix}` issues, `defineScene()`, draft-07 JSON Schema, TypeScript declarations |
| Streaming edits (v2) | RFC 6902 JSON Patch, schema-validated and atomic, CLI + API |
| Deterministic encoding (v2) | Native MP4 (MJPEG or pure-JS H.264/AVC in ISO-BMFF, zero deps, byte-identical), JPEG encoder, GIF, lossless APNG, PNG sequences, optional pinned bit-exact FFmpeg H.264 |
| Composition tooling (v2) | Data-attribute composition parser, determinism linter (GF-L codes), headless capture |

| Scene and geometry | Scene graph, cameras, lights, triangle meshes, UVs, normals, bounds, BVH acceleration |
| Biology | Skin tones, melanin, hemoglobin absorption, capillary refill, melatonin/circadian input, veins, friction ridges, pores, micro-relief, subsurface scattering, surface-only mode |
| Rigging | Skeleton, joints, hierarchical bones, automatic distance weights, linear-blend skinning, procedural gait and posing |
| Eyes and skin detail | Procedural iris fibers, pupil, limbal ring, fingerprint fields, vascular maps |
| Light transport | CPU path tracing, next-event estimation, GGX lobes, light bounces, Russian roulette, thin-lens DOF, Cauchy dispersion, Beer–Lambert absorption, random-walk-inspired SSS, photon caustics and volumetric god rays |
| Simulation | Curl-noise flow fields, particles, grid fluid advection/projection, XPBD-style cloth, PBD constraints, soft contacts, two-way fluid/cloth coupling, FABRIK/CCD/two-bone IK |
| Materials and textures | Procedural PBR channels, raw `Texture2D`, baked textures, normal/roughness/metalness/AO/emissive/subsurface/opacity/specular/gloss/clearcoat/sheen/transmission/IOR/thickness/anisotropy/tangent/UV/triplanar/ORM and more |
| Post processing | Bloom, chromatic aberration, vignette, depth of field, god rays, noise, lens distortion, shock wave, glitch, halftone, tilt-shift and LUT effects |
| Direction | Shot specs, camera moves, clip timelines, production prompt specifications |
| Adapters | React Postprocessing-style effects, animation skills, face-3d-skill, Dream Textures, Baku, MAGI-1 and Orbital frame contracts |

## Scene API example

```js
import { Scene, Camera, Mesh, Material, Light, sphereGeometry, renderStill } from 'godly-frames';
import { V } from 'godly-frames/core';

const scene = new Scene({
  camera: new Camera({ position: V(0, 1, 4), target: V(0, 1, 0) }),
});
scene.add(new Mesh(sphereGeometry(1), new Material({ albedo: [0.8, 0.2, 0.1] })));
scene.addLight(new Light({ type: 'directional', direction: V(0, -1, -0.2), intensity: 2 }));

const { rgb, png } = renderStill(scene, { width: 640, height: 360, samples: 16 });
```

For complete examples, import `createScene` from `examples/portrait.mjs`, `examples/character.mjs`, `examples/motion-graphic.mjs`, or `examples/simulation.mjs`.

## HTML capture

A composition must expose `window.frame(time, frame)` or a registered `window.__timelines` timeline. Capture uses a compatible Chrome headless shell and writes PNGs, `manifest.json`, and per-frame `metrics.json`.

```bash
node src/cli/godly.mjs capture examples/repo-showcase.html \
  --out out/capture \
  --browser /path/to/chrome-headless-shell \
  --temp /path/to/chrome-temp \
  --serve-root . \
  --no-sandbox
```

`--serve-root .` serves the repository root so nested HTML, scripts, styles, and assets resolve correctly. Without it, the composition directory is the served root. Supply the browser with `--browser` or `GODLY_BROWSER_PATH`; `--temp` selects the Chrome profile filesystem. The container-friendly `--no-sandbox` flag is available when required by the host.

The capture path validates PNG output and rejects empty or invalid captures. It requires Chrome's `HeadlessExperimental.beginFrame` support.

## Agent HTTP API

The adapter exposes local rendering through a platform-neutral HTTP API. Configure only the paths your deployment needs:

```bash
export GODLY_ALLOWED_REPO_ROOTS="$PWD"
export GODLY_BROWSER_PATH=/path/to/chrome-headless-shell
export GODLY_FFMPEG_PATH=/path/to/ffmpeg
export GODLY_WORK_DIR="$PWD/.agent-work"
npm run agent:http
```

The server listens on `0.0.0.0:8124` by default. Set `PORT` to change the port and `GODLY_PUBLIC_BASE_URL` to the public HTTPS origin when artifacts are downloaded through a chat backend. Set `GODLY_AGENT_API_KEY` to require a bearer token or `x-api-key` header.

```bash
# Submit asynchronously: the response is HTTP 202 with a job URL.
curl -X POST http://127.0.0.1:8124/api/render \
  -H 'Content-Type: application/json' \
  -d '{
    "repo_path": "/absolute/allowed/repository",
    "entry": "examples/scene.json",
    "kind": "scene",
    "format": "mp4",
    "frames": 10,
    "width": 320,
    "height": 180,
    "async": true
  }'

# Poll the returned /api/jobs/:id URL until status is completed or failed.
# The completed result contains a download URL for the artifact.
```

Requests can instead use `repo_url` for a Git URL or `files` for safe relative paths with text or base64 contents. Use one source per request. `repo_path` must be inside `GODLY_ALLOWED_REPO_ROOTS`.

### Agent formats

| `format` | Artifact | Requirements |
| --- | --- | --- |
| `mp4` | `render.mp4` | Visual entry and FFmpeg; an optional audio input can be muxed |
| `gif` | `render.gif` | Visual entry and FFmpeg for the agent adapter |
| `mp3` | `render.mp3` | FFmpeg and an `audio` input; Godly does not synthesize speech or music |
| `png` | `frames.zip` | Visual entry; ZIP contains the PNG sequence, manifest, and any available capture metrics |

For audio-only MP3 requests, omit `entry`. HTML entries require a configured browser. See `src/agent/http.mjs` for the health, job, and artifact routes.

## MCP stdio

Start the MCP server with:

```bash
npm run agent:mcp
```

It exposes three newline-delimited JSON-RPC tools:

- `render` — render a scene or HTML composition, synchronously or with `async: true`.
- `get_job` — retrieve persistent job status.
- `get_artifact` — retrieve artifact metadata, a download URL, or base64 bytes with `include_base64: true`.

Configure the same browser, FFmpeg, work-directory, and allowed-repository environment variables as for HTTP. MCP stdio clients that cannot fetch URLs can request base64 artifact content directly.

## CPU and MAGI-1 scope

The built-in path tracer, rasterizer, biology, textures, physics and fallback animation run on CPU. MAGI-1 source is included as an optional upstream reference and remote adapter. Its full models are GPU-oriented: the upstream project recommends at least 24 GB GPU memory for the 4.5B model and substantially more for 24B. **No MAGI-1 weights are bundled, and native CPU training/inference of those weights is not claimed.** The included `MagiAdapter` provides deterministic chunk scheduling and a procedural CPU fallback; an endpoint can be supplied explicitly for compatible hardware.

## Licensing and code protection

The original Godly Frames core is distributed under the **Apache License 2.0** in `LICENSE`. This permits everyone to use, modify, publish, distribute, sublicense, and sell the core, subject to retaining the copyright, license, and NOTICE obligations (including stating changes to modified files). Keeping those notices preserves attribution and legal provenance; it does not remove any third-party obligations.

The combined repository is **not uniformly permissive**. Vendored components retain their own MIT, GPL, GPL-3.0-or-later, or Apache-2.0 terms and copyright notices. In particular, Dream Textures and Baku have GPL terms, and MAGI-1 has Apache-2.0 terms. Review `THIRD_PARTY.md`, `docs/REPOS.md`, and the license files in `vendor/upstream/` before redistributing a combined distribution. No `baku-kit` code is included because its license contains a No Claude exclusion.

## Upstream code and notices

Explicitly vendored repositories include:

- `pmndrs/react-postprocessing`
- `artemnovitckii/claude-animation-skills`
- `lottiefiles/motion-design-skill`
- `f/face-3d-skill`
- `carson-katri/dream-textures`

Baku is included as an additional headless Blender/CPU rendering reference. See `THIRD_PARTY.md` and `docs/REPOS.md` for the complete attribution table. Packaging does not relicense vendored code or remove its notices.

## GitHub topics and hashtags

Recommended **About description**:

> Deterministic, CPU-first 3D animation and motion-graphics studio with procedural rendering, physics, biology, and agent APIs.

Recommended GitHub topics for **Settings → General → Topics**:

`animation`, `3d`, `motion-graphics`, `creative-coding`, `cpu-rendering`, `javascript`, `open-source`.

For social posts and README hashtags, use a small relevant set rather than a long generic tag list:

```text
#GodlyFrames #DeterministicAnimation #CPURendering #MotionGraphics #CreativeCoding #OpenSource
```

Optional context tags: `#3DAnimation`, `#AgentAI`, and `#FrameByFrame`.

GitHub topics and hashtags are separate: topics are repository metadata, while hashtags are post copy.

## Delivery note

This repository is the current source distribution. The project files are at the repository root; no ZIP archive is required.
