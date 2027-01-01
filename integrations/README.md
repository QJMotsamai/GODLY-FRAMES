# Integrations

The JavaScript adapters live in `src/adapters/`:

- `react-postprocessing.js`: CPU effect-composer facade.
- `animation-skills.js` / `claude-animation-skills.js`: timeline and spring recipes.
- `motion-design.js`: shot direction and motion-design easing facade.
- `face-3d.js` / `face-3d-skill.js`: procedural face/head/eye construction.
- `dream-textures.js`: procedural texture backend and optional external command.
- `baku.js`: opt-in external Baku/baku-kit command adapter.
- `magi.js`: optional endpoint plus deterministic CPU chunk fallback.
- `orbital.js`: uploaded Orbital film's pure frame contract.
- `deterministic.js`: HyperFrames/Remotion/Motion Canvas contracts.

Vendor snapshots are under `vendor/upstream/`. They are separated by archive so the core remains independently runnable.
