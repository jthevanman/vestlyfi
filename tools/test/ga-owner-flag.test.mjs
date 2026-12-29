/**
 * Every page that loads Google Analytics must load /assets/vf-internal.js
 * first (synchronously), so the owner's ?internal=1 flag can switch GA off
 * before the config call runs. This guards hand-written pages and the
 * generator template alike.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOADER = 'googletagmanager.com/gtag/js';
const TAG = '<script src="/assets/vf-internal.js"></script>';

function checkOrder(label, src) {
  const loader = src.indexOf(LOADER);
  if (loader === -1) return false;
  const tag = src.indexOf(TAG);
  assert.ok(tag !== -1, `${label}: loads GA but not ${TAG}`);
  assert.ok(tag < loader, `${label}: vf-internal.js must come before the GA loader`);
  return true;
}

test('every page with GA loads vf-internal.js before the GA loader', () => {
  const files = execSync('git ls-files "*.html"', { cwd: root }).toString().trim().split('\n');
  let checked = 0;
  for (const f of files) {
    if (checkOrder(f, readFileSync(join(root, f), 'utf8'))) checked++;
  }
  assert.ok(checked > 100, `expected 100+ GA pages, checked ${checked}`);
});

test('generator template loads vf-internal.js before the GA loader', () => {
  const src = readFileSync(join(root, 'tools', 'lib', 'template.mjs'), 'utf8');
  assert.ok(checkOrder('tools/lib/template.mjs', src), 'template no longer loads GA?');
});

test('vf-internal.js still sets the ga-disable flag for the live GA id', () => {
  const js = readFileSync(join(root, 'assets', 'vf-internal.js'), 'utf8');
  assert.match(js, /ga-disable-G-NPZ7QVQQNS/);
  assert.match(js, /vf_internal/);
});
