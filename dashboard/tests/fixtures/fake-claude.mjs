#!/usr/bin/env node
// Stands in for the Claude CLI in tests. It reads scenario.json beside itself, records how it
// was called in calls.jsonl, writes the files the scenario names and prints its stream events.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

const { runs } = JSON.parse(read(path.join(here, 'scenario.json')));
const log = path.join(here, 'calls.jsonl');
const number = read(log).split('\n').filter(Boolean).length;
const run = runs[Math.min(number, runs.length - 1)];

let stdin = '';
for await (const chunk of process.stdin.setEncoding('utf8')) stdin += chunk;

const args = process.argv.slice(2);
const plugin = args[args.indexOf('--plugin-dir') + 1];
const listing = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).sort() : []);
const seen = Object.fromEntries((run.look ?? []).map((name) => [name, read(name)]));

appendFileSync(
  log,
  `${JSON.stringify({
    args,
    env: process.env,
    cwd: process.cwd(),
    stdin,
    plugin: listing(plugin),
    pluginJson: read(path.join(plugin, '.claude-plugin', 'plugin.json')),
    refs: listing('refs'),
    seen,
  })}\n`,
);

for (const [name, content] of Object.entries(run.files ?? {})) {
  mkdirSync(path.dirname(path.resolve(name)), { recursive: true });
  writeFileSync(name, content);
}

if (run.grandchild) {
  // Ignores SIGTERM and holds the output pipes open, like a stuck helper process.
  const code = 'process.on("SIGTERM", () => {}); process.stdout.write("."); setInterval(() => {}, 1000)';
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve) => child.stdout.once('data', resolve));
  child.stdout.destroy();
  child.unref();
  writeFileSync(path.join(here, 'grandchild.pid'), String(child.pid));
}

for (const event of run.events ?? []) {
  process.stdout.write(`${typeof event === 'string' ? event : JSON.stringify(event)}\n`);
}
if (run.stderr) process.stderr.write(run.stderr);

writeFileSync(path.join(here, 'ready'), '');
if (run.hang) setInterval(() => {}, 1000);
else process.exitCode = run.exit ?? 0;
