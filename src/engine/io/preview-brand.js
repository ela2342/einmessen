// Brand registry for preview renders (AD PV-8, architecture §12.1). Shared by preview.js (issues brands) and the governor
// (verifies them) without an import cycle. A render is valid only if it is registered here AND its bytes still hash to
// the checksum recorded at render time — recomputed at every check (QE: no TOCTOU between render and play).

import { SafetyError } from './safety-error.js';

const brand = new WeakSet(), meta = new WeakMap();

/** FNV-1a over the float32 bit patterns of every buffer, in output order. */
export function bufferChecksum(buffers) {
  let h = 0x811c9dc5 >>> 0;
  for (const out of [...buffers.keys()].sort((a, b) => a - b)) {
    const b = buffers.get(out), u = new Uint32Array(b.buffer, b.byteOffset, b.length);
    h = Math.imul(h ^ out, 0x01000193) >>> 0;
    for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 0x01000193) >>> 0;
  }
  return h;
}

/** Engine-internal: register a freshly rendered, frozen render. */
export function brandRender(render, info) {
  brand.add(render);
  meta.set(render, { checksum: bufferChecksum(render.buffers), ...info });
  return render;
}

/** Throws 'unbranded-render' unless `render` is engine-issued and unmodified. Returns its private info. */
export function verifyRender(render) {
  if (!brand.has(render)) throw new SafetyError('unbranded-render', 'not an engine-rendered preview (unbranded or copied)');
  const m = meta.get(render);
  if (bufferChecksum(render.buffers) !== m.checksum) throw new SafetyError('unbranded-render', 'preview render was modified after rendering');
  return m;
}
