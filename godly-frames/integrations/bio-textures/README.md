# Biology, face and texture integration

Vendored references:

- `vendor/upstream/face-3d-skill`: face/head/skin/eye pipeline reference.
- `vendor/upstream/dream-textures`: procedural texture and Blender addon reference.

Runnable facades are in `src/adapters/face-3d.js` and `src/adapters/dream-textures.js`. The built-in procedural backend works on CPU without Blender or a diffusion model.
