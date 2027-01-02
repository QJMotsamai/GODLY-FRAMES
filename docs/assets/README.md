# Presentation assets

The cover, workflow graphic, and animated README preview are rendered by the
Godly Frames CPU renderer itself — not by an HTML/CSS composition. They are
reproducible from the checked-in scene modules and scripts:

- `godly-frames-cover.png` — 1280×720 poster composited from a 1280×720,
  24-sample path-traced frame of `examples/showcase.mjs` with
  `scripts/compose-poster.mjs`.
- `godly-frames-workflow.png` — 1280×720 poster of path-traced stills from
  `examples/portrait.mjs`, `examples/motion-graphic.mjs`, and
  `examples/showcase.mjs` (rendered with `scripts/render-frame.mjs`, composed
  with `scripts/compose-poster.mjs`).
- `godly-frames-readme-preview.gif` — 6-second, 640×360, 24 fps looping GIF
  (144 frames) of the path-traced showcase. Frames 0–71 and 72–143 were
  rendered at 960×540 with `scripts/render-showcase.mjs`, downscaled with
  `scripts/scale-frames.mjs`, and encoded with
  `godly video out/showcase-640 --fps 24 --format gif` using the built-in,
  zero-dependency encoder.
- `godly-frames-readme-preview.mp4` — the same 144 frames encoded to a
  standards-valid 640×360, 24 fps MJPEG/MP4 with `godly video ... --format mp4`.
- `godly-frames-explainer.mp4` — separate 18-second, 1920×1080 captioned
  silent walkthrough demonstrating the *optional* HTML composition/capture
  workflow (`examples/repo-explainer.html`); it is not presented as output of
  the CPU path tracer.
- `godly-frames-explainer.srt` — subtitles matching the explainer's six sections.

No stock images, external footage, or third-party fonts are embedded in these
assets. The 3D panels and animation are original renders of the repository's
own deterministic CPU path tracer: for a given `(frame, x, y, sample)` the
output is identical across runs. Use and redistribution of the original Godly
Frames material are subject to `LICENSE`; vendored source code and any
separately added third-party media retain their own terms and notices. See
`THIRD_PARTY.md` and `docs/REPOS.md`.

**Contributer: qophe junior motsamai**
