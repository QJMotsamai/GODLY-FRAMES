# Godly Frames — start here

This repository contains the runnable Godly Frames core, examples, tests, HTTP/MCP agent adapters, vendored integrations and notices, documentation, and curated presentation assets at the repository root.

## Clone and run

1. Clone or download this repository.
2. Open a terminal in the repository root.
3. Install dependencies and run the validation suite.

```bash
npm test
npm run doctor
npm run still -- examples/scene.json --width 640 --height 360 --mode raster --out out/still.png
```

See `README.md` for HTML capture, HTTP, MCP, formats, licensing, and presentation links. The high-resolution images and captioned explainer are in `docs/assets/`; the explainer script and hashtag guidance are in `docs/`.

Keep generated frame sequences and agent job artifacts in `out/` or the configured agent work directory. The curated files in `docs/assets/` are intentional presentation deliverables, not temporary render output.
