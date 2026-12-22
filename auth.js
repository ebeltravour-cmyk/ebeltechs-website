'use strict';
const crypto = require('node:crypto');
const { db } = require('./db');
const { fail, uid } = require('./util');

const SESSION_DAYS = 14;
const scrypt = (pw, salt) => new Promise((ok, no) =>
  crypto.scrypt(pw, salt, 64, (e, k) => (e ? no(e) : ok(k))));
const sha = v => crypto.createHash('sha256').update(v).digest('hex');

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + (await scrypt(pw, salt)).toString('hex');
}
async function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!hash) return false;
  return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(salt, 'hex')), Buffer.from(hash, 'hex'));
}
function checkNewPassword(pw, min = 8) {
  if (typeof pw !== 'string' || pw.length < min || pw.length > 200) fail(400, `Password must be at least ${min} characters.`);
}
async function createUser({ name, email, password, role = 'customer' }) {
  const id = uid('u');
  const passwordHash = await hashPassword(password);
  if (getUserByEmail(email)) fail(409, 'An account with this email already exists. Please log in.');
  db.prepare('INSERT INTO users (id,email,name,passwordHash,role,createdAt) VALUES (?,?,?,?,?,?)')
    .run(id, email.toLowerCase(), name, passwordHash, role, Date.now());
  return getUser(id);
}
const getUser = id => db.prepare('SELECT * FROM users WHERE id=?').get(id);
const getUserByEmail = email => db.prepare('SELECT * FROM users WHERE email=?').get(email);

const cookie = (value, maxAge) => `ebg_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}` +
  (process.env.NODE_ENV === 'production' ? '; Secure' : '');
const readToken = req => /(?:^|;\s*)ebg_session=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expiresAt < ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(sha(token), userId, Date.now() + SESSION_DAYS * 86400000);
  res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 86400));
}
function endSession(req, res) {
  const t = readToken(req);
  if (t) db.prepare('DELETE FROM sessions WHERE tokenHash=?').run(sha(t));
  res.setHeader('Set-Cookie', cookie('', 0));
}
const endAllSessions = userId => db.prepare('DELETE FROM sessions WHERE userId=?').run(userId);
function sessionUser(req) {
  const t = readToken(req);
  if (!t) return null;
  const s = db.prepare('SELECT userId FROM sessions WHERE tokenHash=? AND expiresAt > ?').get(sha(t), Date.now());
  return (s && getUser(s.userId)) || null;
}
/** The fields that are safe to send to the browser. */
function publicUser(u) {
  const d = JSON.parse(u.data || '{}');
  return {
    id: u.id, name: u.name, email: u.email, role: u.role,
    phone: d.phone || '', company: d.company || '', avatar: d.avatar || null,
    billing: d.billing || { address: '', city: '', country: 'Kenya' },
    notifPrefs: d.notifPrefs || { email: true, sms: true, push: true }, twoFactor: false
  };
}
module.exports = { hashPassword, checkPassword, checkNewPassword, createUser, getUser, getUserByEmail,
  startSession, endSession, endAllSessions, sessionUser, publicUser };
