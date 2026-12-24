// M5 export chain helper (worker-design; driven by test_design_export_chain.py): takes the design worker's wire output
// (api.run_design → (json, arrays), exactly what the SPA's design worker receives), decodes it with the SPA's
// src/design/marshal.js, wraps it as the SPA stores a design variant, and builds the filter zip with the SPA's
// src/store/export-filters.js. No audio, no network.
//   node export_chain.mjs <repo> <in.json> <in.bin> <out.zip>
// in.json: { wire: <json string>, arrays: [{ t, offset, length }], design: {id,label,template,params}, session, export: {layout, subFeed} }
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const [repo, inJson, inBin, outZip] = process.argv.slice(2);
const mod = (p) => import(pathToFileURL(join(repo, p)).href);
const { decode, ctorFor } = await mod('src/design/marshal.js');
const { buildFilterZip } = await mod('src/store/export-filters.js');

const spec = JSON.parse(readFileSync(inJson, 'utf8'));
const bin = readFileSync(inBin);
const arrays = spec.arrays.map(({ t, offset, length }) => {
  const C = ctorFor(t);
  const buf = bin.buffer.slice(bin.byteOffset + offset, bin.byteOffset + offset + length * C.BYTES_PER_ELEMENT);
  return new C(buf);                                   // a copy: aligned, owned
});
const result = decode(spec.wire, arrays);
const design = { schemaVersion: 1, ...spec.design, result };
const { blob, name, files, record } = await buildFilterZip(design, {
  session: spec.session, measurements: spec.measurements || [], micCal: spec.micCal || null,
  layout: spec.export.layout, subFeed: spec.export.subFeed, appVersion: 'test', date: new Date('2026-12-25T12:00:00Z'),
  newId: () => 'export-chain-test' });
writeFileSync(outZip, Buffer.from(await blob.arrayBuffer()));
process.stdout.write(JSON.stringify({ name, files, record }) + '\n');
