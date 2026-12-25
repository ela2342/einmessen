// US-024 (E-96 item 7): the programme-reference live TF plays nothing. Static check: the transitive import graph of the
// live-programme modules never reaches the output side (src/engine/io/*, the adapters, the governor, the play path),
// and no imported file creates or touches an audio output.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ENTRIES = ['src/engine/live/progtf.js', 'src/engine/live/quality.js'];
const OUTPUT_API = /\b(AudioContext|OfflineAudioContext|AudioBufferSourceNode|OscillatorNode|AudioWorkletNode|createBufferSource|createOscillator|\.destination\b|setSinkId|scheduleChunk|playProgram|armProgram)\b/;

function graph(entries) {
  const seen = new Set(), todo = entries.map((e) => join(ROOT, e));
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]/gm)) todo.push(resolve(dirname(f), m[1]));
    for (const m of src.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) todo.push(resolve(dirname(f), m[1]));
  }
  return [...seen].map((f) => relative(ROOT, f));
}

test('the live-programme TF never imports the output side', () => {
  const files = graph(ENTRIES);
  assert.ok(files.includes('src/engine/live/progtf.js') && files.includes('src/engine/dsp/fft.js'), files.join(', '));
  const bad = files.filter((f) => f.startsWith('src/engine/io/') || /adapter|governor|webaudio|ladder|livetf\.js|stimulus/.test(f));
  assert.deepEqual(bad, [], `output-side modules reached: ${bad.join(', ')}`);
});

test('no file in that graph uses an audio output API', () => {
  for (const f of graph(ENTRIES)) {
    const code = readFileSync(join(ROOT, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!OUTPUT_API.test(code), `${f} uses ${code.match(OUTPUT_API)?.[0]}`);
  }
});
