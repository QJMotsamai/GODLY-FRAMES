# Repository provenance and integration

All repositories below were cloned and inspected. The vendored snapshots contain source, documentation and license files; large documentation media and model weights are intentionally excluded to keep the source delivery usable.

| Repository | Commit | License | Godly Frames incorporation |
| --- | --- | --- | --- |
| https://github.com/pmndrs/react-postprocessing | `ab2c4a235f8fb32ca329e874ef07dd40708149c4` | MIT | CPU effect composer and `src/adapters/react-postprocessing.js`; Bloom, DOF, GodRays, chromatic aberration, vignette, tone mapping and related effects |
| https://github.com/artemnovitckii/claude-animation-skills | `e225238a715e5533c0c8f1579eb159a2b849760a` | MIT | `src/adapters/animation-skills.js`, timeline recipes and skill reference snapshot |
| https://github.com/lottiefiles/motion-design-skill | `d77a9fc8cb371cab1ba5420df5bfd232cd14c9bb` | MIT | Motion-design direction recipes and `SceneDirector` shot specifications |
| https://github.com/f/face-3d-skill | `f2d8aeb45880bd6db8da3d07c8a6f8607aa48f6a` | MIT | Procedural head/eye pipeline and `src/adapters/face-3d.js` |
| https://github.com/carson-katri/dream-textures | `5895fcb5cb20eab1885276145b4d6ecec3d5a191` | GPL-3.0 | Procedural texture backend, texture catalog and `src/adapters/dream-textures.js`; optional external command adapter |
| https://github.com/anomalyco/baku | `6a4e6e4107e4400d2f0cef81f23d36abdbad5dda` | GPL-3.0-or-later | Headless Blender/CPU render reference, optional `BakuAdapter`, render/physics reference snapshot |
| https://github.com/SandAI-org/MAGI-1 | `0fcefdef8ce2df37a3b8890979433c06eb003328` | Apache-2.0 | Chunk scheduler, optional remote endpoint adapter and deterministic CPU fallback |

`4fuu/baku-kit` was evaluated as an additional reference but is not vendored because its license contains a No Claude exclusion. It is not required by Godly Frames.

## Integration boundaries

Vendor directories are reference/source snapshots, not a claim that every upstream program runs in the JavaScript core. Optional adapters fail closed unless explicitly enabled. Baku and external texture/model commands are never executed implicitly.

The uploaded Orbital film pattern is represented by `src/adapters/orbital.js`: a pure `frame(t, n, video)` state function and deterministic seek contract.
