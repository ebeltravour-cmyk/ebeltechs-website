'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ebg-'));
process.env.ADMIN_EMAIL = 'admin@example.com';
process.env.ADMIN_PASSWORD = 'a-long-admin-password';
process.env.MPESA_CALLBACK_SECRET = 'testsecret';
const { server, ensureAdmin } = require('../server');

let base;
function client() {
  let cookie = '';
  return async (url, body, headers = {}) => {
    const r = await fetch(base + url, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie, ...headers }
    });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : await r.text() };
  };
}

test('accounts, privacy, quotations, payments and files', async t => {
  await ensureAdmin();
  await new Promise(ok => server.listen(0, ok));
  t.after(() => server.close());
  base = 'http://localhost:' + server.address().port;
  const alice = client(), bob = client(), admin = client(), guest = client();

  assert.equal((await guest('/api/state')).status, 401);
  assert.equal((await alice('/api/auth/register', { name: 'Alice', email: 'alice@example.com', password: 'alicepass1', role: 'admin' })).body.user.role, 'customer');
  await bob('/api/auth/register', { name: 'Bob', email: 'bob@example.com', password: 'bobpass123' });
  assert.equal((await guest('/api/auth/login', { email: 'alice@example.com', password: 'wrong' })).status, 401);
  assert.equal((await admin('/api/auth/login', { email: 'admin@example.com', password: 'a-long-admin-password' })).status, 200);
  assert.equal((await alice('/api/admin/overview')).status, 403);

  const file = { name: "logo'\"<x>.svg", dataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg/>').toString('base64') };
  const made = await alice('/api/projects', { title: 'Logo', category: 'Logo Design', description: 'A logo', files: [file] });
  assert.equal(made.status, 200);
  const pid = made.body.project.id;
  let state = (await alice('/api/state')).body;
  const f = state.files[0];
  assert.ok(!/['"<>]/.test(f.name), 'file name is cleaned');
  const download = await alice(f.dataUrl);
  assert.match(download.headers.get('content-disposition'), /^attachment/);
  assert.equal((await bob(f.dataUrl)).status, 404);
  assert.equal((await bob('/api/state')).body.projects.length, 0);
  assert.equal((await bob(`/api/projects/${pid}/revisions`, { description: 'x' })).status, 404);

  assert.equal((await admin(`/api/admin/projects/${pid}/quotation`, { description: 'Logo', qty: '1', rate: '15000' })).status, 200);
  const q = (await alice('/api/state')).body.quotations[0];
  assert.equal((await bob(`/api/quotations/${q.id}/accept`, {})).status, 404);
  assert.equal((await alice(`/api/quotations/${q.id}/accept`, {})).status, 200);

  assert.equal((await alice('/api/payments', { projectId: pid, amount: 20000, method: 'M-Pesa', phone: '0712345678' })).status, 400);
  assert.equal((await alice('/api/payments', { projectId: pid, amount: 5000, method: 'M-Pesa', phone: '0712345678', status: 'verified' })).status, 200);
  const pay = (await alice('/api/state')).body.payments[0];
  assert.equal(pay.status, 'pending_verification');
  assert.equal((await alice('/api/admin/payments/' + pay.id, { action: 'verify' })).status, 403);
  assert.equal((await guest('/api/mpesa/callback/wrong', { Body: {} })).status, 404);
  assert.equal((await admin('/api/admin/payments/' + pay.id, { action: 'verify', receipt: 'ABC123' })).status, 200);
  assert.equal((await alice('/api/state')).body.payments[0].status, 'verified');

  assert.equal((await alice('/api/messages', { projectId: pid, text: 'hi' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await alice('/api/profile', { name: 'Alice', email: 'new@example.com' })).status, 403);
  assert.equal((await guest('/..%2f.env')).status, 404);
  assert.equal((await guest('/%2e%2e%2fserver.js')).status, 404);
  await alice('/api/auth/logout', {});
  assert.equal((await alice('/api/state')).status, 401);
});
