// Architecture §6 "Provenance of every export": the generator block (meta.json, session.json) and its README line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generatorBlock, generatorText } from '../../../src/store/provenance.js';
import { gitInfo, resetGitInfo, VERSION_URL } from '../../../src/ui/version.js';

test('generatorBlock: distinct engine/stimulus versions over the measurements; one design → designVersion', () => {
  const ms = [{ engineVersion: 'e2' }, { analysis: { engineVersion: 'e1' }, plan: { stimulusVersion: 2 } }, { engineVersion: 'e2', plan: { stimulusVersion: 1 } }, {}];
  const g = generatorBlock({ appVersion: '0.1.0', gitCommit: 'abc1234', designs: [{ result: { designVersion: 'd7' } }], measurements: ms });
  assert.deepEqual(g, { app: 'einmessen', appVersion: '0.1.0', gitCommit: 'abc1234', gitDirty: null, designVersion: 'd7', engineVersions: ['e1', 'e2'], stimulusVersions: [1, 2] });
  const s = generatorBlock({ designs: [{ result: { designVersion: 'd7' } }, { result: { designVersion: 'd8' } }, { result: null }] });
  assert.equal(s.designVersion, null); assert.deepEqual(s.designVersions, ['d7', 'd8']); assert.equal(s.gitCommit, null); assert.equal(s.appVersion, null);
  assert.equal(generatorBlock({ designs: [{ result: { designVersion: 'd7' } }, { result: { designVersion: 'd7' } }] }).designVersion, 'd7');
});

test('generatorText: plain words, unknowns said so', () => {
  assert.equal(generatorText({ appVersion: '0.1.0', gitCommit: 'abc1234', gitDirty: true, designVersion: 'd7', engineVersions: ['e1'], stimulusVersions: [2] }),
    'Made with einmessen 0.1.0, code version abc1234 (with uncommitted changes); design method d7; measurement engine e1; test signal version 2.');
  assert.equal(generatorText({ appVersion: null, gitCommit: null, designVersion: null, engineVersions: [], stimulusVersions: [] }),
    'Made with einmessen (version unknown); design method unknown; measurement engine unknown; test signal version unknown.');
});

test('gitInfo: version.json next to index.html (relative: works under a /einmessen/ prefix), no-store → { gitCommit, gitDirty }; both null when absent or broken; cached', async () => {
  const calls = [];
  const none = { gitCommit: null, gitDirty: null };
  resetGitInfo();
  assert.deepEqual(await gitInfo(async (u, o) => { calls.push([u, o]); return { ok: true, json: async () => ({ commit: 'abc1234', dirty: true }) }; }), { gitCommit: 'abc1234', gitDirty: true });
  assert.deepEqual(calls, [[VERSION_URL, { cache: 'no-store' }]]);
  assert.equal(VERSION_URL, new URL('../../version.json', new URL('../../../src/ui/version.js', import.meta.url)).href, 'the repo/site root, relative to the module');
  assert.deepEqual(await gitInfo(async () => { throw new Error('not called'); }), { gitCommit: 'abc1234', gitDirty: true }, 'cached');
  resetGitInfo(); assert.deepEqual(await gitInfo(async () => ({ ok: false })), none);
  resetGitInfo(); assert.deepEqual(await gitInfo(async () => { throw new Error('offline'); }), none);
  resetGitInfo(); assert.deepEqual(await gitInfo(async () => ({ ok: true, json: async () => ({}) })), none);
  resetGitInfo();
});
