# Godly Frames — start here

This working source tree is packaged as `godly-frames-updated.zip`. The updated archive contains the runnable core, examples, tests, HTTP/MCP agent adapters, vendored integrations and notices, documentation, and curated repository presentation assets.

The updated archive supersedes the earlier optimized V8 archive.

## Extract and run

1. Extract `godly-frames-updated.zip`.
2. Enter the extracted `godly-frames/` directory.
3. Keep the shared folder structure when uploading to GitHub or distributing the source.

```bash
npm test
npm run doctor
npm run still -- examples/scene.json --width 640 --height 360 --mode raster --out out/still.png
```

See `README.md` for HTML capture, HTTP, MCP, formats, licensing, and presentation links. The high-resolution images and captioned explainer are in `docs/assets/`; the explainer script and hashtag guidance are in `docs/`.

Keep generated frame sequences and agent job artifacts in `out/` or the configured agent work directory. The curated files in `docs/assets/` are intentional presentation deliverables, not temporary render output.
