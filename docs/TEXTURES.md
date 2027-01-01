# Texture study and channel catalog

Godly Frames treats textures as data channels, not just color images. `src/render/textures.js` includes raw bilinear `Texture2D` sampling, repeat/clamp wrapping, sRGB-to-linear conversion, procedural callbacks, CPU baking and PBR material conversion.

## Catalog

- Color: albedo/basecolor, photographic, fabric, wood, water, fingerprint, veins, iris.
- Surface: normal, tangent, height, displacement, roughness, gloss, metalness, specular, anisotropy.
- Light interaction: AO, emissive, subsurface, opacity, clearcoat, sheen, transmission, IOR, thickness.
- Coordinates/packing: UV, triplanar, packed ORM.

`textureCatalog()` returns the complete machine-readable list. `createProceduralTextureSet()` builds a channel set; `bakeTexture()` writes a raw CPU texture; `Texture2D.sample()` performs bilinear sampling.

For skin, `src/bio/skin.js` adds friction-ridge relief, pores, vascular mapping, melanin/hemoglobin color, capillary refill and surface-only material behavior.
