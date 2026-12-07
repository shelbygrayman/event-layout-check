import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compare, eventMap} from './layout.mjs';

const param = (type, indexed = false, name = '') => ({type, indexed, name});
const event = (inputs, name = 'Example', anonymous = false) => ({name, type: 'event', inputs, anonymous});
const diff = (a, b) => compare([a], [b]);

test('two address fields can silently swap meaning with equal topic count', () => {
  const a = event([param('address', true, 'sender'), param('address', false, 'recipient')]);
  const b = event([param('address', false, 'sender'), param('address', true, 'recipient')]);
  const result = diff(a, b);
  assert.equal(result.breaking, true);
  assert.deepEqual(result.findings[0].moves, [
    {input: 0, from: 'topic[1]', to: 'data[0]'}, {input: 1, from: 'data[0]', to: 'topic[1]'},
  ]);
});

test('OpenZeppelin forum upgrade example, indexed string becomes log data', () => {
  const a = event([param('uint256'), param('string', true), param('uint256')], 'existingEvent');
  const b = structuredClone(a);
  b.inputs[1].indexed = false;
  assert.deepEqual(diff(a, b).findings[0].moves, [
    {input: 1, from: 'topic[1]', to: 'data[1]'}, {input: 2, from: 'data[1]', to: 'data[2]'},
  ]);
});

test('anonymous transitions change the signature topic even with zero arguments', () => {
  assert.equal(diff(event([]), event([], 'Example', true)).breaking, true);
  const a = event([param('bool', true)]);
  assert.deepEqual(diff(a, {...a, anonymous:true}).findings[0].moves, [{input:0, from:'topic[1]', to:'topic[0]'}]);
});

test('tuple arrays, integer aliases and reordered artifact entries normalize', () => {
  const a = event([{type:'tuple[][2]', components:[{type:'tuple', components:[param('uint')]}]}]);
  const b = structuredClone(a);
  b.inputs[0].components[0].components[0].type = 'uint256';
  assert.deepEqual([...eventMap([a]).keys()], ['Example(((uint256))[][2])']);
  assert.deepEqual(compare([a, event([])], {abi:[event([]), b]}).findings, []);
});

test('name changes inside tuple arrays are visible for named clients', () => {
  const a = event([{type:'tuple[]', components:[param('bool', false, 'enabled')]}]);
  const b = structuredClone(a);
  b.inputs[0].components[0].name = 'paused';
  assert.equal(diff(a, b).breaking, false);
  assert.equal(diff(a, b).findings[0].kind, 'names');
});

test('overload removal and addition are separate findings', () => {
  const old = [event([]), event([param('bytes')])];
  const next = [event([]), event([param('string')])];
  assert.deepEqual(compare(old, next).findings.map(f => [f.kind, f.breaking]), [['removed', true], ['added', false]]);
  assert.equal(compare([], next).breaking, false);
});

test('identical duplicates collapse and conflicting duplicates fail', () => {
  const a = event([param('int')]);
  assert.equal(eventMap([a, a]).size, 1);
  assert.throws(() => eventMap([a, event([param('int256', true)])]), /conflicting/);
});

test('event validation rejects malformed inputs', () => {
  for (const p of [{type:'tuple'}, param('int7'), param('uint2048'), param('bytes33'), param('bool[02]'), param('address','false'), param('uint0'), param('fixed16x81')]) {
    assert.throws(() => eventMap([event([p])]), TypeError);
  }
  const four = Array(4).fill(param('address', true));
  assert.throws(() => eventMap([event(four)]), /too many/);
  assert.equal(eventMap([event(four,'Example',true)]).size, 1);
  for (const bad of [null, {}, ['event'], [null], [{type:'evnt'}]]) assert.throws(() => eventMap(bad));
});

test('current non-event ABI entry kinds and empty artifacts', () => {
  const items = ['error', 'function', 'fallback', 'constructor', 'receive'].map(type => ({type}));
  assert.equal(compare({abi:items}, []).breaking, false);
});

test('CLI exit codes and machine output', () => {
  const cwd = fileURLToPath(new URL('.', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, ['cli.mjs', ...args], {cwd, encoding:'utf8'});
  const breaking = run('--json','before.json','after.json');
  assert.equal(breaking.status, 1);
  assert.equal(JSON.parse(breaking.stdout).findings[0].kind, 'layout');
  assert.equal(run('before.json','before.json').status, 0);
  assert.equal(run('--help').status, 0);
  assert.equal(run().status, 2);
  assert.equal(run('before.json','absent.json').status, 2);
});
