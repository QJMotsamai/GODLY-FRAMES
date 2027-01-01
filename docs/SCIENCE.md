# Scientific and biological notes

These are artist-friendly real-time/CPU approximations, not medical diagnostics or a spectral renderer.

- **Melanin** controls broad pigment darkening. **Melatonin** is retained as a separate circadian input; it is not mislabeled as a skin pigment.
- **Hemoglobin** contributes wavelength-dependent visible absorption and erythema. Oxygenation and concentration are exposed as controls.
- **Capillary refill** has a two-phase recovery curve. It is a visual model, not a clinical measurement.
- **SSS** uses RGB mean-free-path controls and a random-walk-inspired exit path. Surface-only mode disables the SSS lobe.
- **Friction ridges** use domain-warped ridge fields and pore relief with normal perturbation.
- **Iris** uses radial fibers, a collarette, pupil and limbal ring.
- **Dispersion** uses a Cauchy-like IOR offset per sample. **Absorption** uses Beer–Lambert transmittance.
- **Caustics** use an optional photon map; **god rays** use volumetric single scattering and a screen-space composer effect.

For production spectral accuracy, replace the RGB approximations with measured spectral data and a spectral path tracer.
