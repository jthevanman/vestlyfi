// Guards the "Report a Bug" form: every page that has one must send through
// /assets/bug-report.js, which delivers to both Formspree and Supabase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = readFileSync(join(root, 'assets', 'bug-report.js'), 'utf8');

function pages(dir = root) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.') || e.name === 'node_modules') return [];
    const p = join(dir, e.name);
    return e.isDirectory() ? pages(p) : e.name.endsWith('.html') ? [p] : [];
  });
}

// Loads the helper with a fake network. `fail` lists the hosts that are down.
function load(fail = []) {
  const calls = [];
  const window = {};
  const fetch = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    if (fail.includes('network')) throw new Error('offline');
    const down = fail.some(host => url.includes(host));
    return { ok: !down, status: down ? 500 : 201 };
  };
  vm.runInNewContext(source, { window, fetch });
  return { send: window.sendBugReport, calls };
}
const report = { description: ' It broke ', email: 'a@b.co', page: '/budget/', userAgent: 'UA' };

test('every page with a bug form uses the shared sender', () => {
  let forms = 0;
  for (const file of pages()) {
    const html = readFileSync(file, 'utf8'), name = relative(root, file);
    assert.ok(!html.includes('formspree.io'), `${name} posts to Formspree directly`);
    const call = html.indexOf('sendBugReport(');
    if (call < 0) {
      assert.ok(!html.includes('bugDescription'), `${name} has a bug form that does not use sendBugReport`);
      continue;
    }
    forms++;
    const tag = html.indexOf('<script src="/assets/bug-report.js"></script>');
    assert.ok(tag >= 0 && tag < call, `${name} does not load bug-report.js before using it`);
  }
  assert.ok(forms >= 78, `only ${forms} pages have a bug form`);
});

test('a report goes to both places', async () => {
  const { send, calls } = load();
  assert.equal((await send(report)).ok, true);
  assert.equal(calls.length, 2);
  const row = calls.find(c => c.url.includes('supabase.co')).body;
  assert.deepEqual(row, { description: 'It broke', email: 'a@b.co', page: '/budget/', user_agent: 'UA' });
});

test('one side failing still counts as sent; both failing does not', async () => {
  assert.equal((await load(['formspree.io']).send(report)).ok, true);
  assert.equal((await load(['supabase.co']).send(report)).ok, true);
  assert.equal((await load(['formspree.io', 'supabase.co']).send(report)).ok, false);
  assert.equal((await load(['network']).send(report)).ok, false);
});

test('Formspree never gets an invalid email, which it would refuse', async () => {
  for (const [typed, contact] of [['', 'Not provided'], ['Not provided', 'Not provided'], ['me at home', 'me at home'], ['a@b', 'a@b']]) {
    const { send, calls } = load();
    await send({ ...report, email: typed });
    const mail = calls.find(c => c.url.includes('formspree.io')).body;
    assert.ok(!('email' in mail), `sent email "${typed}"`);
    assert.equal(mail.contact, contact);
    assert.equal(mail.description, report.description);
  }
  const { send, calls } = load();
  await send(report);
  assert.equal(calls.find(c => c.url.includes('formspree.io')).body.email, 'a@b.co');
});

test('rows fit the limits on the table', async () => {
  const { send, calls } = load();
  await send({ description: 'x'.repeat(9000), email: 'Not provided', page: 'p'.repeat(900), userAgent: 'u'.repeat(900) });
  const row = calls.find(c => c.url.includes('supabase.co')).body;
  assert.equal(row.email, null);
  assert.deepEqual([row.description.length, row.page.length, row.user_agent.length], [5000, 300, 500]);
});
