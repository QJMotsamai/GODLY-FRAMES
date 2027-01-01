# Production workflow

1. Resolve the look with a still or gray-box previsualization before spending render time.
2. Define shots with size/angle, lens, action, dialogue and seconds.
3. Keep location, character and material references consistent across states.
4. Use motivated lighting and an anchor object; test reverse views and short video takes.
5. Render a deterministic PNG sequence, inspect motion, then encode with FFmpeg when available.
6. Use `SceneDirector.promptSpec()` for a machine-readable shot specification.

The director includes rules for image-first planning, three-quarter angles, consistent character sheets and short video tests. These are production heuristics, not claims of automatic photorealism.
