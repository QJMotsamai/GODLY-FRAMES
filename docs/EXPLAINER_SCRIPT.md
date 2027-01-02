# Godly Frames — repository explainer

**Related README preview:** `assets/godly-frames-readme-preview.mp4` and `assets/godly-frames-readme-preview.gif` are an 8-second, 1080p60 feature explainer from `examples/repo-fast-explainer.html` rendered with `scripts/fast-pipeline.mjs` (2× Headless Shell capture + FFmpeg) featuring real CPU path-traced stills.

**Deliverable:** `assets/godly-frames-explainer.mp4`  
**Format:** 1920×1080, 18 seconds, 10 fps, H.264 MP4, burned-in captions  
**Accessibility:** `assets/godly-frames-explainer.srt`  
**Narration:** This delivery is a captioned, silent explainer; the script below can be used for a narration track or a live presentation.

## Scene guide

| Time | Section | On-screen purpose | Caption / script |
| --- | --- | --- | --- |
| 00:00–00:03 | Introduction | Godly Frames title, deterministic design, output formats | “Godly Frames turns source files into deterministic animation.” |
| 00:03–00:06 | Prepare | `npm install`, `npm test`, `npm run doctor`; core and FFmpeg notes | “Install, test, and inspect the local renderer with npm.” |
| 00:06–00:09 | Render | A scene still command and `out/still.png` output | “Render a scene still from the included examples.” |
| 00:09–00:12 | Capture | HTML capture command, browser requirement, PNG sequence and metadata | “Capture a seekable HTML composition as numbered PNG frames.” |
| 00:12–00:15 | Connect | HTTP and MCP commands, asynchronous job flow, artifact download | “Connect an agent through HTTP or MCP and download the artifact.” |
| 00:15–00:18 | Share | MP4, GIF, MP3, PNG ZIP; Apache-2.0 core and third-party notices | “Share your output while preserving open-source and third-party notices.” |

## Commands shown

These are repository commands. Replace browser, FFmpeg, repository, and output paths with paths appropriate to your machine.

```bash
npm install
npm test
npm run doctor

node src/cli/godly.mjs still examples/scene.json \
  --width 1280 --height 720 --mode raster --out out/still.png

node src/cli/godly.mjs capture examples/repo-showcase.html \
  --out out/capture \
  --browser /path/to/chrome-headless-shell \
  --serve-root .

npm run agent:http
npm run agent:mcp
```

For HTTP, submit `POST /api/render` with `"async": true`, poll the returned job URL, and download the artifact from the completed result. For MCP, use `render`, `get_job`, and `get_artifact`; request `include_base64: true` when a stdio client cannot fetch a URL.

## Credits and license

**Contributer: qophe junior motsamai**

The original Godly Frames core is Apache-2.0 licensed. Vendored components retain their own MIT, GPL, GPL-3.0-or-later, or Apache-2.0 terms and notices. See `THIRD_PARTY.md` and `docs/REPOS.md`; do not describe the combined bundle as uniformly permissive.
