'use strict';
// scripts/data-path.js — the one place the Node side, the shell scripts and the
// skills learn where local data lives. Each case runs the CLI in a child so the
// environment it sees is exactly the one given (the agent's config.py must
// resolve the same way: see _data_dir()).
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'scripts', 'data-path.js');

function run(value, ...args) {
  const env = { ...process.env, SCROLLER_DATA_DIR: value };
  try {
    return { code: 0, out: execFileSync('node', [CLI, ...args], { env, stdio: 'pipe' }).toString().trim() };
  } catch (e) {
    return { code: e.status, out: e.stderr.toString() };
  }
}

test('empty means the repo root', () => {
  assert.deepEqual(run(''), { code: 0, out: ROOT });
});

test('relative paths are taken from the repo root, not the cwd', () => {
  assert.equal(run('tests/fixtures/data', 'songs').out, path.join(ROOT, 'tests', 'fixtures', 'data', 'songs'));
});

test('~ expands to the home directory', () => {
  assert.equal(run('~').out, os.homedir());
});

test('set but missing is an error, never a silent fall back to the repo', () => {
  const { code, out } = run('/no/such/scroller-data');
  assert.equal(code, 2);
  assert.match(out, /does not exist/);
});
