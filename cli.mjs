#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import {compare, sharedLayouts} from './layout.mjs';

const usage = 'Usage: node cli.mjs [--json] BEFORE.json AFTER.json\n       node cli.mjs --shared [--json] ABI.json ABI.json [more.json ...]';
function read(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}

function format(report) {
  const lines = [`${report.beforeEvents} → ${report.afterEvents} events | ${report.breaking ? 'BREAKING' : 'compatible wire layout'}`];
  for (const item of report.findings) {
    lines.push(`  ${item.kind}  ${item.signature}`);
    for (const move of item.moves ?? []) lines.push(`    input[${move.input}]  ${move.from} → ${move.to}`);
    if (item.anonymous && item.anonymous[0] !== item.anonymous[1]) lines.push(`    anonymous  ${item.anonymous.join(' → ')}`);
    if (item.kind === 'names') lines.push(`    ${JSON.stringify(item.before)} → ${JSON.stringify(item.after)}`);
  }
  return lines.join('\n');
}

function formatShared(report) {
  const lines = [`${report.conflicts.length} conflicting signatures across ${report.signatures} distinct signatures`];
  for (const {signature, layouts} of report.conflicts) {
    lines.push(signature);
    for (const layout of layouts) {
      const prefix = layout.anonymous ? 'anonymous' : 'signature topic';
      lines.push(`  ${layout.sources.join(', ')} | ${prefix} | ${layout.slots.join(', ')}`);
    }
  }
  return lines.join('\n');
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
} else {
  try {
    const flags = new Set();
    while (args[0]?.startsWith('--')) {
      const flag = args.shift();
      if (!['--json', '--shared'].includes(flag) || flags.has(flag)) throw new Error(usage);
      flags.add(flag);
    }
    const shared = flags.has('--shared');
    if (args.some(p => p.startsWith('-')) || (shared ? args.length < 2 : args.length !== 2)) throw new Error(usage);
    const report = shared
      ? sharedLayouts(new Map(args.map(path => [path, read(path)])))
      : compare(read(args[0]), read(args[1]));
    const formatReport = shared ? formatShared : format;
    console.log(flags.has('--json') ? JSON.stringify(report) : formatReport(report));
    const hasConflict = shared ? report.conflicts.length > 0 : report.breaking;
    process.exitCode = hasConflict ? 1 : 0;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
