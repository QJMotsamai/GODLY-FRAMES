# Presentation assets

The 3D imagery is rendered by the Godly Frames CPU path tracer and rasterizer
(`scripts/render-frame.mjs`, `scripts/render-showcase.mjs`, variance-guided
à-trous denoising in `src/render/denoise.js`). The animated explainer uses the
optional fast composition pipeline `scripts/fast-pipeline.mjs` (Bun + Playwright
Chromium Headless Shell at `deviceScaleFactor: 2`, parallel frame shards, and
FFmpeg lanczos downscale + high-quality encoding).

- `godly-frames-readme-preview.mp4` — 1920×1080, 60 fps, 8-second H.264
  (`libx264 -pix_fmt yuv420p -crf 16 -preset veryfast -tune animation -movflags +faststart`).
  Captured at 3840×2160 (2× supersampled) across 2 worker shards, then
  downscaled with `flags=lanczos`. Explains the repository's actual features
  (deterministic frames, raster/path parity, replay proofs, artifact and agent
  APIs) using real path-traced and rasterized stills.
- `godly-frames-readme-preview.gif` — 960×540, 60 fps looping GIF of the same
  480 frames, encoded with FFmpeg two-pass `palettegen`/`paletteuse` ordered
  dithering.
- `godly-frames-still-portrait.png` — 1280×720, 16 spp + denoise, path-traced
  procedural portrait (`examples/portrait.mjs`).
- `godly-frames-still-portrait-raster.png` — 1280×720 rasterizer still of the
  same scene, demonstrating shared GGX BRDF parity.
- `godly-frames-still-motion.png` — 960×540, 16 spp + denoise, path-traced
  procedural motion graphic (`examples/motion-graphic.mjs`).
- `godly-frames-still-showcase.png` — 1280×720, 12 spp + denoise, path-traced
  showcase (`examples/showcase.mjs`).
- `godly-frames-cover.png` and `godly-frames-workflow.png` — 1280×720 posters
  composed from path-traced panels with `scripts/compose-poster.mjs` and
  `scripts/build-presentation.mjs`.
- `godly-frames-explainer.mp4` — separate 18-second, 1920×1080 captioned
  silent quick-start walkthrough (`examples/repo-explainer.html`), and
  `godly-frames-explainer.srt` — its subtitles.

Composition source: `examples/repo-fast-explainer.html`. No stock images,
external footage, or third-party fonts are embedded. Use and redistribution of
the original Godly Frames material are subject to `LICENSE` (Apache-2.0);
vendored source code and separately added third-party media retain their own
terms and notices. See `THIRD_PARTY.md` and `docs/REPOS.md`.

**Contributer: qophe junior motsamai**
