// Replay the published OpenZeppelin Contracts 5.0.2 interface artifacts.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {sharedLayouts} from './layout.mjs';

const root = process.argv[2];
if (!root) throw new Error('Usage: node replay.mjs /path/to/extracted/package');
const read = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
const manifest = read('package.json');
assert.equal(manifest.name, '@openzeppelin/contracts');
assert.equal(manifest.version, '5.0.2');

const names = ['IERC20', 'IERC20Metadata', 'IERC721'];
const documents = names.map(name => [name, read(`build/contracts/${name}.json`)]);
assert.deepEqual(sharedLayouts(documents.slice(0, 2)).conflicts, []);
const report = sharedLayouts(documents);
assert.equal(report.signatures, 3);
const expected = ['Approval(address,address,uint256)', 'Transfer(address,address,uint256)'];
assert.deepEqual(report.conflicts.map(c => c.signature), expected);
for (const {layouts} of report.conflicts) {
  assert.deepEqual(layouts, [
    {anonymous:false, slots:['topic[1]', 'topic[2]', 'data[0]'], sources:['IERC20','IERC20Metadata']},
    {anonymous:false, slots:['topic[1]', 'topic[2]', 'topic[3]'], sources:['IERC721']},
  ]);
}

// Batching avoids quantizing tiny comparisons to a single timer tick.
const comparisonsPerBatch = 100;
function timeBatch() {
  const start = performance.now();
  for (let i = 0; i < comparisonsPerBatch; i++) sharedLayouts(documents);
  return (performance.now() - start) / comparisonsPerBatch;
}
for (let i = 0; i < 5; i++) timeBatch();
const samples = Array.from({length:25}, timeBatch).sort((a,b) => a-b);
const microseconds = p => Number((samples[Math.ceil(samples.length * p) - 1] * 1000).toFixed(2));
console.log(JSON.stringify({
  package:manifest.name, version:manifest.version, interfaces:names, signatures:report.signatures,
  conflicts: report.conflicts.map(c => c.signature), compatibleControlConflicts:0,
  trials:samples.length, comparisonsPerBatch, medianUsPerScan:microseconds(.5), p95UsPerScan:microseconds(.95),
}, null, 2));
