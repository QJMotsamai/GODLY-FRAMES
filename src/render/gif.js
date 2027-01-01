/** Dependency-free GIF89a encoder for CPU-only preview movies. */
function u16(value) { return [value & 255, (value >>> 8) & 255]; }
function palette() {
  const table = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    table[i * 3] = Math.round(((i >> 5) & 7) * 255 / 7);
    table[i * 3 + 1] = Math.round(((i >> 2) & 7) * 255 / 7);
    table[i * 3 + 2] = Math.round((i & 3) * 255 / 3);
  }
  return table;
}
function quantize(rgb) {
  const indices = new Uint8Array(rgb.length / 3);
  let maximum = 0;
  for (let i = 0; i < rgb.length; i++) maximum = Math.max(maximum, rgb[i]);
  const normalized = maximum <= 1;
  const channel = value => normalized ? Math.min(1, Math.max(0, value)) : Math.min(1, Math.max(0, value / 255));
  for (let i = 0, p = 0; i < indices.length; i++, p += 3) {
    const r = Math.round(channel(rgb[p]) * 7) << 5;
    const g = Math.round(channel(rgb[p+1]) * 7) << 2;
    const b = Math.round(channel(rgb[p+2]) * 3);
    indices[i] = r | g | b;
  }
  return indices;
}
function lzw(indices) {
  const output = [];
  let bitBuffer = 0, bitCount = 0, codeSize = 9;
  const write = code => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      output.push(bitBuffer & 255);
      bitBuffer >>>= 8; bitCount -= 8;
    }
  };
  let dict = new Map(), next = 258;
  const reset = () => { dict = new Map(); next = 258; codeSize = 9; write(256); };
  reset();
  if (!indices.length) { write(257); }
  else {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const value = indices[i], key = prefix * 256 + value;
      if (dict.has(key)) { prefix = dict.get(key); continue; }
      write(prefix);
      if (next < 4096) {
        dict.set(key, next++);
        // GIF decoders are one dictionary entry behind the encoder. The
        // extra entry keeps code-width changes synchronized on decode.
        if (next === (1 << codeSize) + 1 && codeSize < 12) codeSize++;
      } else {
        write(256); dict = new Map(); next = 258; codeSize = 9;
      }
      prefix = value;
    }
    write(prefix); write(257);
  }
  if (bitCount > 0) output.push(bitBuffer & 255);
  return output;
}
function blocks(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 255) {
    const part = data.slice(i, i + 255); out.push(part.length, ...part);
  }
  out.push(0); return out;
}

/** frames: array of Uint8Array RGB buffers with equal width/height. */
export function encodeGif(frames, width, height, { delay = 1000 / 30, loop = 0 } = {}) {
  if (!frames.length) throw new Error('GIF requires at least one frame');
  const bytes = [...'GIF89a'.split('').map(c => c.charCodeAt(0)), ...u16(width), ...u16(height), 0xf7, 0, 0, ...palette()];
  if (loop >= 0) bytes.push(0x21, 0xff, 0x0b, ...[...'NETSCAPE2.0'].map(c => c.charCodeAt(0)), 0x03, 0x01, ...u16(loop), 0x00);
  const delayCentiseconds = Math.max(1, Math.round(delay / 10));
  for (const rgb of frames) {
    if (rgb.length !== width * height * 3) throw new Error('GIF frame size mismatch');
    bytes.push(0x21, 0xf9, 0x04, 0x04, ...u16(delayCentiseconds), 0, 0);
    bytes.push(0x2c, ...u16(0), ...u16(0), ...u16(width), ...u16(height), 0);
    bytes.push(8, ...blocks(lzw(quantize(rgb))));
  }
  bytes.push(0x3b);
  return Uint8Array.from(bytes);
}
