import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {compare} from './layout.mjs';

const count = 10_000;
const old = Array.from({length: count}, (_, i) => ({
  name: 'Route' + i, type: 'event', anonymous: false,
  inputs: [{name:'sender', type:'address', indexed:true}, {name:'recipient', type:'address', indexed:false}],
}));
const next = structuredClone(old);
let swaps = 0;
for (let i = 0; i < count; i += 100) {
  next[i].inputs[0].indexed = false;
  next[i].inputs[1].indexed = true;
  swaps++;
}
// This intentionally narrow baseline models a signature-only compatibility check.
const signature = e => e.name + '(' + e.inputs.map(p => p.type).join(',') + ')';
const newSignatures = new Set(next.map(signature));
const missingSignatures = old.filter(e => !newSignatures.has(signature(e))).length;
assert.equal(missingSignatures, 0);
for (let i = 0; i < 5; i++) compare(old, next);
const durations = [];
for (let i = 0; i < 25; i++) {
  const start = performance.now();
  const result = compare(old, next);
  durations.push(performance.now() - start);
  const expected = new Set(old.filter((_, index) => index % 100 === 0).map(signature));
  assert.equal(result.findings.length, swaps);
  for (const f of result.findings) {
    assert.equal(f.kind, 'layout');
    assert.equal(f.breaking, true);
    assert.ok(expected.delete(f.signature));
  }
  assert.equal(expected.size, 0);
}
durations.sort((a, b) => a - b);
const percentile = p => Number(durations[Math.ceil(durations.length * p) - 1].toFixed(2));
console.log(JSON.stringify({runtime:process.version, platform:process.platform, arch:process.arch,
  eventsPerRevision:count, injectedSwaps:swaps, signatureOnlyDetected:missingSignatures, layoutDetected:swaps,
  unchangedFlagged:0, warmups:5, trials:durations.length, medianMs:percentile(.5), p95Ms:percentile(.95)}, null, 2));
