const aliases = new Map([
  ['uint', 'uint256'], ['int', 'int256'], ['fixed', 'fixed128x18'], ['ufixed', 'ufixed128x18'],
]);

function fail(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

function canonicalBase(type, path) {
  const base = aliases.get(type) ?? type;
  if (['address', 'bool', 'string', 'bytes', 'function'].includes(base)) return base;
  const match = /^(u?int|bytes|u?fixed)([1-9]\d*)(?:x(0|[1-9]\d*))?$/.exec(base);
  if (!match) fail(path, `unsupported ABI type ${type}`);
  const [, kind, size, precision] = match;
  const width = Number(size);
  if (kind === 'bytes' && width <= 32 && precision === undefined) return base;
  if (kind !== 'bytes' && width <= 256 && width % 8 === 0) {
    if (kind.endsWith('int') && precision === undefined) return base;
    if (kind.endsWith('fixed') && precision !== undefined && Number(precision) <= 80 && Number(precision) >= 1) return base;
  }
  fail(path, `invalid ABI type ${type}`);
}

function field(input, path) {
  if (typeof input?.type !== 'string') fail(path, 'expected an ABI parameter type');
  if (input.name !== undefined && typeof input.name !== 'string') fail(path, 'expected a string name');
  const match = /^([a-z][a-z0-9]*)((?:\[(?:0|[1-9]\d*)?\])*)$/.exec(input.type);
  if (!match) fail(path, `invalid ABI type ${input.type}`);
  const [, base, arrays] = match;
  const name = input.name ?? '';
  if (base === 'tuple') {
    if (!Array.isArray(input.components)) fail(path, 'tuple needs a components array');
    const parts = input.components.map((part, i) => field(part, `${path}.components[${i}]`));
    return {type: `(${parts.map(p => p.type).join(',')})${arrays}`, names: [name, parts.map(p => p.names)]};
  }
  if (input.components !== undefined) fail(path, 'only a tuple can have components');
  return {type: canonicalBase(base, path) + arrays, names: name};
}

function flag(value, path) {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') fail(path, 'expected true or false');
  return value;
}

export function eventMap(document) {
  const abi = Array.isArray(document) ? document : document?.abi;
  if (!Array.isArray(abi)) fail('ABI', 'expected an array or an artifact with an abi array');
  const result = new Map();
  for (const [i, event] of abi.entries()) {
    const path = `abi[${i}]`;
    if (!event || !['event', 'function', 'constructor', 'fallback', 'receive', 'error'].includes(event.type)) {
      fail(path, 'unrecognized ABI entry');
    }
    if (event.type !== 'event') continue;
    if (typeof event.name !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(event.name)) fail(path, 'invalid event name');
    if (!Array.isArray(event.inputs)) fail(path, 'expected an inputs array');
    const inputs = event.inputs.map((input, j) => field(input, `${path}.inputs[${j}]`));
    const signature = `${event.name}(${inputs.map(p => p.type).join(',')})`;
    const anonymous = flag(event.anonymous, path + '.anonymous');
    const indexed = event.inputs.map((p, j) => flag(p.indexed, `${path}.inputs[${j}].indexed`));
    if (indexed.filter(Boolean).length > (anonymous ? 4 : 3)) fail(path, 'too many indexed fields');
    const layout = {anonymous, indexed, names: inputs.map(p => p.names)};
    const prior = result.get(signature);
    if (prior && JSON.stringify(prior) !== JSON.stringify(layout)) fail(path, 'conflicting declarations for ' + signature);
    result.set(signature, layout);
  }
  return result;
}

function slots({anonymous, indexed}) {
  let topic = anonymous ? 0 : 1;
  let data = 0;
  return indexed.map(isIndexed => isIndexed ? `topic[${topic++}]` : `data[${data++}]`);
}

export function compare(before, after) {
  const oldEvents = eventMap(before);
  const newEvents = eventMap(after);
  const findings = [];
  for (const signature of [...new Set([...oldEvents.keys(), ...newEvents.keys()])].sort()) {
    const old = oldEvents.get(signature);
    const next = newEvents.get(signature);
    if (!old || !next) {
      findings.push({signature, kind: old ? 'removed' : 'added', breaking: Boolean(old)});
      continue;
    }
    const oldSlots = slots(old);
    const newSlots = slots(next);
    const moves = oldSlots.flatMap((from, input) => from === newSlots[input] ? [] : [{input, from, to: newSlots[input]}]);
    if (moves.length || old.anonymous !== next.anonymous) {
      findings.push({signature, kind: 'layout', breaking: true, moves, anonymous: [old.anonymous, next.anonymous]});
    }
    if (JSON.stringify(old.names) !== JSON.stringify(next.names)) {
      findings.push({signature, kind: 'names', breaking: false, before: old.names, after: next.names});
    }
  }
  return {beforeEvents: oldEvents.size, afterEvents: newEvents.size, breaking: findings.some(f => f.breaking), findings};
}

// Group declarations by their wire layout within each canonical signature.
export function sharedLayouts(documents) {
  const signatures = new Map();
  for (const [source, document] of documents) {
    let events;
    try {
      events = eventMap(document);
    } catch (error) {
      throw new TypeError(`${source}: ${error.message}`);
    }
    for (const [signature, event] of events) {
      let variants = signatures.get(signature);
      if (!variants) {
        variants = new Map();
        signatures.set(signature, variants);
      }
      const key = JSON.stringify([event.anonymous, event.indexed]);
      let layout = variants.get(key);
      if (!layout) {
        layout = {anonymous: event.anonymous, slots: slots(event), sources: []};
        variants.set(key, layout);
      }
      layout.sources.push(source);
    }
  }
  const conflicts = [];
  for (const signature of [...signatures.keys()].sort()) {
    const variants = signatures.get(signature);
    if (variants.size < 2) continue;
    conflicts.push({signature, layouts: [...variants.keys()].sort().map(key => {
      const layout = variants.get(key);
      layout.sources.sort();
      return layout;
    })});
  }
  return {signatures: signatures.size, conflicts};
}
