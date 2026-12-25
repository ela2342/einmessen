// Cross-language contract check (worker-design; A19 spirit): a Python result as it leaves the design worker
// (api.encode → (json, arrays)) is decoded with the SPA's src/design/marshal.js and checked with a JS validator.
//   node validate_wire.mjs <repo> <in.json> <in.bin> <module under repo> <validator export name>
// in.json: { wire: <json string>, arrays: [{ t, offset, length }] }. Prints {"ok": bool, "errors": [...]}.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const [repo, inJson, inBin, modPath, fn] = process.argv.slice(2);
const { decode, ctorFor } = await import(pathToFileURL(join(repo, 'src/design/marshal.js')).href);
const mod = await import(pathToFileURL(join(repo, modPath)).href);
const spec = JSON.parse(readFileSync(inJson, 'utf8'));
const bin = readFileSync(inBin);
const arrays = spec.arrays.map(({ t, offset, length }) => {
  const C = ctorFor(t);
  return new C(bin.buffer.slice(bin.byteOffset + offset, bin.byteOffset + offset + length * C.BYTES_PER_ELEMENT));
});
const r = mod[fn](decode(spec.wire, arrays));
process.stdout.write(JSON.stringify({ ok: r.ok, errors: r.errors }) + '\n');
