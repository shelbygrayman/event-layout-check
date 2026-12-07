#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import {compare} from './layout.mjs';

const usage = 'Usage: node cli.mjs [--json] BEFORE.json AFTER.json';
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

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
} else {
  const json = args[0] === '--json';
  const paths = json ? args.slice(1) : args;
  try {
    if (paths.length !== 2 || paths.some(p => p.startsWith('-'))) throw new Error(usage);
    const report = compare(read(paths[0]), read(paths[1]));
    console.log(json ? JSON.stringify(report) : format(report));
    process.exitCode = report.breaking ? 1 : 0;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
