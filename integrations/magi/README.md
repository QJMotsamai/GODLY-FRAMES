# MAGI-1 integration

`vendor/upstream/MAGI-1` is a commit-pinned Apache-2.0 source reference. `src/adapters/magi.js` provides deterministic chunk scheduling, an optional explicitly configured endpoint, and a procedural CPU fallback.

No model weights are bundled. Full MAGI-1 training/inference is GPU-oriented; the upstream README lists the hardware requirements. The CPU fallback is not represented as MAGI-1 inference or training.
