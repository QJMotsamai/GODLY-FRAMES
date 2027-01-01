# Godly Frames CLI reference

Every command is non-interactive, JSON-first, and safe to call from agents
and CI. Global conventions: `--out <path>` writes files, unknown flags are
rejected by the command you called, and validation commands exit non-zero
when errors are found.

## Scene pipeline

| Command | Purpose |
|---------|---------|
| `godly validate <scene.json>` | Schema-v2 validation. Returns `{ ok, errors, warnings, issues[], formatted[] }` with `code`, `path`, `message`, `suggested_fix` per issue. Exit 1 on errors. |
| `godly check <scene>` | Cheap structural load: mesh/light/triangle counts at a time. |
| `godly patch <scene.json> <patch.json> [-o out.json]` | Apply RFC 6902 JSON Patch with per-op schema validation. Atomic: a rejected patch leaves the scene untouched and reports the failing index. |
| `godly still <scene>` | Single frame render (PNG). |
| `godly render <scene>` | PNG frame sequence (`--frames`, `--fps`, `--width`, `--height`, `--mode raster\|path`, `--samples`, `--gif`). |
| `godly video <scene-or-frames-dir>` | One-command deterministic video. `--format mp4\|gif\|apng\|png`, `--encoder native\|h264\|ffmpeg`, `--fps`, `--quality`, `--qp` (H.264, 0–51). Prints `sha256` of the output — identical across runs. Native MP4 needs no FFmpeg; `--encoder h264` selects the dependency-free pure-JavaScript H.264 encoder (all-intra baseline, CAVLC); `--encoder ffmpeg` (PNG dir input) produces an H.264 master with pinned bit-exact flags. |
| `godly verify <scene> [--frames N] [--fps N] [--golden manifest.json] [--out replay.json]` | Replay proof: renders the sequence forward and in reverse through fresh scene instances and compares SHA-256 frame hashes. `--golden` pins a baseline for CI regression. Exit 1 on any mismatch. |
| `godly parity <scene> [--frames N] [--workers N]` | Full parity report: seek-order parity, worker-parallel vs sequential byte-parity, rasterizer/path-tracer silhouette IoU ≥ 0.99. Exit 1 on failure. |

## HTML compositions

| Command | Purpose |
|---------|---------|
| `godly lint <composition.html>` | Determinism lint (GF-L codes), composition metadata and clip checks. Same issue shape as `validate`. Exit 1 on errors. |
| `godly capture <composition.html>` | Headless-Chrome frame capture via `HeadlessExperimental.beginFrame` (needs a Chrome binary; see `--browser`). |

## Project & environment

| Command | Purpose |
|---------|---------|
| `godly init [name]` | Scaffold a validated project: `scene.json`, `composition.html`, `README.md`. |
| `godly formats` | Encoder probe: native MP4/GIF/APNG/PNG always available; reports FFmpeg when installed with its pinned flags. |
| `godly doctor` | Environment report (Node, CPU path, textures, adapters). |
| `godly preview` | Serve the repo for browser preview. |
| `godly-agent http` / `godly-agent mcp` | Agent APIs (HTTP / MCP) over the same rendering service. |

## Examples

```bash
# Typed authoring with early, actionable errors
godly validate examples/scene.json

# Streamed edits (every accepted patch leaves a renderable scene)
godly patch examples/scene.json examples/patch-stream.json -o out/scene-v2.json

# Deterministic MP4, no ffmpeg installed — works everywhere
godly video examples/scene.json --fps 30 --frames 60 --width 640 --height 360 \
  --format mp4 --out out/demo.mp4
# → { "sha256": "a23fd5…", "container": "mp4-mjpeg", "encoder": "native" }

# Pin a replay baseline and enforce it in CI
godly verify examples/scene.json --frames 24 --out out/replay.json
godly verify examples/scene.json --frames 24 --golden out/replay.json

# Prove the render contract (seek order + multi-core + backends)
godly parity examples/scene.json --frames 4 --workers 2
```
