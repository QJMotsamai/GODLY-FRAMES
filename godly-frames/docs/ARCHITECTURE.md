# Architecture

```text
examples / JSON scene
        |
        v
SceneDirector / Timeline / CoroutineDirector
        |
        v
Scene -> Geometry + Materials + Lights + Camera
        |
        +--> Rasterizer (fast deterministic preview)
        +--> BVH -> PathTracer (Monte Carlo CPU rendering)
        +--> Composer (CPU post-processing and tone mapping)
        +--> PNG encoder / dependency-free GIF89a / FFmpeg MP4 encoder
```

## Determinism

Random streams are keyed by `(frame, streamId, sampleIndex)`. There is no global `Math.random()` in the renderer. Scene state is rebuilt or explicitly reset for each requested frame. The browser preview also exposes `window.frame(t, n, video)` and `window.__timelines` contracts.

## Render modes

- `raster`: fast z-buffer lit/normal/depth/wireframe preview.
- `path`: CPU Monte Carlo path tracing with BVH, direct lighting, specular/diffuse/transmission/SSS lobes, optional caustics and volumetrics.

## Extension points

Add a `Material.texture(u,v,p)` callback for procedural shading, a `Mesh` clip for temporal visibility, or an `AnimationTrack` for absolute-time keys. Physics solvers expose `step(dt)` and can be driven by a fixed timestep for reproducible playback.
