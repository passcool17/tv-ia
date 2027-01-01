#!/usr/bin/env node
// Run every TV IA test suite. Usage: node tests/run-all.mjs [baseUrl]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] || 'http://127.0.0.1:8936/';
const helpers = new Set(['run-all', 'classic-browser']);
const noarg = new Set(['approvals-guard', 'approvals-tools131', 'dinosaurs', 'promo130', 'titles130', 'v121b', 'v122', 'v122-picks', 'v123-filters']);

const guard = spawnSync(process.execPath, ['tests/approvals-guard.mjs'], { cwd: root, stdio: 'inherit' });
if (guard.status !== 0) process.exit(1);

const queue = fs.readdirSync(path.join(root, 'tests')).filter(f => f.endsWith('.mjs')).map(f => f.slice(0, -4))
  .filter(t => !helpers.has(t) && t !== 'approvals-guard').sort();
const results = {};
async function worker() {
  while (queue.length) {
    const t = queue.shift();
    const start = Date.now();
    let output = '';
    const code = await new Promise(resolve => {
      const child = spawn(process.execPath, ['tests/' + t + '.mjs', ...(noarg.has(t) ? [] : [base])], { cwd: root });
      const timer = setTimeout(() => child.kill('SIGTERM'), 240000);
      child.stdout.on('data', d => output += d);
      child.stderr.on('data', d => output += d);
      child.on('error', e => { output += e.message; });
      child.on('close', c => { clearTimeout(timer); resolve(c ?? 1); });
    });
    results[t] = code;
    console.log(t + ' exit ' + code + ' sec ' + Math.round((Date.now() - start) / 1000));
    if (code !== 0) console.log(output);
  }
}
await Promise.all([worker(), worker(), worker()]);
const finalGuard = spawnSync(process.execPath, ['tests/approvals-guard.mjs'], { cwd: root, stdio: 'inherit' });
if (finalGuard.status !== 0 || Object.values(results).some(c => c !== 0)) process.exitCode = 1;
