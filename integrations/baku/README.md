# Baku integration

`vendor/upstream/baku` is a commit-pinned reference snapshot of the headless Blender/CPU animation and rendering project. `src/adapters/baku.js` is an opt-in external command adapter; it does not run Baku automatically.

Baku and its bundled Blender/Cycles code are GPL-3.0-or-later. Review the vendored license and source obligations before redistributing a combined repository. The Godly Frames built-in renderer remains CPU JavaScript and does not require Baku.
