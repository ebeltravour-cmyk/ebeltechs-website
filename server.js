'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const auth = require('./src/auth');
const { fail } = require('./src/util');

const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };

const routes = [];
function route(spec, access, handler) {
  const [method, pattern] = spec.split(' ');
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[\\w-]+)') + '$');
  routes.push({ method, re, access, handler });
}
require('./src/routes-public')(route);
require('./src/routes-customer')(route);
require('./src/routes-admin')(route);

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { chunks.length = 0; reject(Object.assign(new Error('The upload is too large.'), { status: 413 })); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}') || {}); }
      catch { reject(Object.assign(new Error('Invalid request.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
const json = (res, status, data) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
};
function serveStatic(req, res, pathname) {
  let file = path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(PUBLIC + path.sep) || path.basename(file).startsWith('.')) return json(res, 404, { error: 'Not found.' });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return json(res, 404, { error: 'Not found.' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Method not allowed.');
      return serveStatic(req, res, pathname);
    }
    let match;
    const r = routes.find(x => x.method === req.method && (match = x.re.exec(pathname)));
    if (!r) fail(404, 'Not found.');
    const ip = (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress;
    // Cross-site protection: browser writes must be JSON and come from this site.
    if (req.method === 'POST' && r.access !== 'callback') {
      if (!String(req.headers['content-type']).startsWith('application/json')) fail(415, 'JSON required.');
      if (req.headers['sec-fetch-site'] === 'cross-site') fail(403, 'Cross-site request blocked.');
    }
    let user = null;
    if (r.access === 'user' || r.access === 'admin') {
      user = auth.sessionUser(req);
      if (!user) fail(401, 'Please log in.');
      if (r.access === 'admin' && user.role !== 'admin') fail(403, 'Admins only.');
    }
    const big = user && /\/(projects|files|messages|profile|revisions)/.test(pathname);
    const body = req.method === 'POST' ? await readBody(req, big ? 36e6 : 1e5) : {};
    const out = await r.handler({ req, res, body, user, ip, params: match.groups || {} });
    if (out !== undefined && !res.headersSent) json(res, 200, out);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong. Please try again.' });
    else res.end();
  }
});

async function ensureAdmin() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return console.warn('No ADMIN_EMAIL / ADMIN_PASSWORD set: the admin panel has no account yet.');
  const existing = auth.getUserByEmail(ADMIN_EMAIL);
  if (existing) {
    if (existing.role !== 'admin') console.warn(`${ADMIN_EMAIL} is already a customer account. Choose a different ADMIN_EMAIL.`);
    return;
  }
  auth.checkNewPassword(ADMIN_PASSWORD, 12);
  await auth.createUser({ name: 'Administrator', email: ADMIN_EMAIL, password: ADMIN_PASSWORD, role: 'admin' });
  console.log('Admin account created for ' + ADMIN_EMAIL);
}

if (require.main === module) {
  ensureAdmin().then(() => server.listen(process.env.PORT || 3000,
    () => console.log('Running on http://localhost:' + server.address().port)))
    .catch(e => { console.error(e.message); process.exit(1); });
}
module.exports = { server, ensureAdmin };
