# vendor/

Third-party runtime code, vendored and pinned (D-012). Owner: worker-ui. Changes go through the architect.
Loaded only through the import map in `index.html` (`"preact"`, `"preact/hooks"`, `"htm"`, `"uplot"`); no module
references `vendor/` paths directly. `vendor/pyodide/` belongs to worker-design and has its own README.

Files are copied **unmodified** from the npm tarballs. Each tarball was checked against the npm registry `dist.integrity`
(SHA-512) before extraction. Re-check the files with:

```sh
cd vendor && sed -n '/sha256:begin/,/sha256:end/p' README.md | grep -E '^[0-9a-f]{64}  ' | shasum -a 256 -c
```
or run the unit test `tests/unit/ui/vendor.test.js`, which checks every hash listed here.

| Package | Version | Licence | Tarball (npm integrity) |
|---|---|---|---|
| preact | 10.29.8 | MIT | https://registry.npmjs.org/preact/-/preact-10.29.8.tgz (`sha512-ej2aVZ+vZ8WO7tvlQWRM9N63A0KzF9q4mWJfDUHgYaIofWY9hu74QdnQrjoPMmZi2/nZ5gN0bJCQF49xQqx09Q==`) |
| htm | 3.1.1 | Apache-2.0 | https://registry.npmjs.org/htm/-/htm-3.1.1.tgz (`sha512-983Vyg8NwUE7JkZ6NmOqpCZ+sh1bKv2iYTlUkzlWmA5JD2acKoxd4KVxbMmxX/85mtfdnDmTFoNKcg5DGAvxNQ==`) |
| uplot | 1.6.32 | MIT | https://registry.npmjs.org/uplot/-/uplot-1.6.32.tgz (`sha512-KIMVnG68zvu5XXUbC4LQEPnhwOxBuLyW1AHtpm6IKTXImkbLgkMy+jabjLgSLMasNuGGzQm/ep3tOkyTxpiQIw==`) |
| JetBrains Mono (Regular, Bold woff2) | as bundled in mugge (`~/hacks/mugge/src/web-ui/static/fonts/`, 2025-09-24) | OFL-1.1 | copied from mugge (ux-spec §2.2: "bundled woff2 from mugge") |

Preact 10.x was chosen over 11.x (latest major since 2026-09) for API stability of `preact/hooks`.

## SHA-256

<!-- sha256:begin -->
```
c30e721ebfdc6e2ad4c18c14d2dfb82667829c8aec27de1207774e3fc16858a8  preact/preact.module.js
23c9b5e6e405d2883bad8414d9483ad3ecdb85a94be52655db980cfc83460c29  preact/preact.module.js.map
a6ee626f2d01570592dd569a792e3f050154aa02890eead8c223fa3ed5aa3d5a  preact/hooks.module.js
a13936803e904e19f2f154e953541c20dbbd0667c881f446e7aefafcfe487a97  preact/hooks.module.js.map
1fe6958409c8c257a70c587a18b6f7f412b179b456630790d30b2ec9a8e4b7d4  preact/LICENSE
ab33dd3f38059b9be4d5f5350128eefb2356639c4e0bbe9d9e8b3ba75847e9e4  htm/htm.module.js
740725f7252e750af735d0028cc534970772f513331e9f68150fede8fb3ce00f  htm/LICENSE
5dd9b3281aa64b461b42d9945f6adb2649d346502b12281a9ae0d46599a80eba  uplot/uPlot.esm.js
df630c6a8d6f8eeaff264b50f73ce5b114f646ffd9a0bb74f049b0a00135fa04  uplot/uPlot.min.css
8f989229699b4fe2f1a0432d0e9edc338a8a911e250e2d1b01ecd770a5f5b1bd  uplot/LICENSE
c503cc5ec5f8b2c7666b7ecda1adf44bd45f2e6579b2eba0fc292150416588a2  fonts/JetBrainsMono-Bold.woff2
a9cb1cd82332b23a47e3a1239d25d13c86d16c4220695e34b243effa999f45f2  fonts/JetBrainsMono-Regular.woff2
30f0c136e3c88e422d0791acd97238870f9054a9729bc34cf2ff0d4ed8cac4ad  fonts/LICENSE-JetBrainsMono.txt
```
<!-- sha256:end -->

Source paths inside the tarballs: `package/dist/preact.module.js(.map)`, `package/hooks/dist/hooks.module.js(.map)`,
`package/dist/htm.module.js`, `package/dist/uPlot.esm.js`, `package/dist/uPlot.min.css`, `package/LICENSE`.
`hooks.module.js` imports the bare specifier `"preact"`, resolved by the import map.
