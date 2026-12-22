'use strict';
const crypto = require('node:crypto');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const uid = prefix => prefix + crypto.randomBytes(9).toString('hex');
/** Read a text field: trimmed, length-limited, optionally required. */
function text(body, key, { max = 2000, required = false, label = key } = {}) {
  const v = String(body?.[key] ?? '').trim();
  if (required && !v) fail(400, `${label} is required.`);
  if (v.length > max) fail(400, `${label} is too long.`);
  return v;
}
const isEmail = v => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(v);

const hits = new Map();
/** Simple in-memory limiter: at most `max` calls per key per window. */
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  if (hits.size > 10000) for (const [k, h] of hits) if (h.reset < now) hits.delete(k);
  let h = hits.get(key);
  if (!h || h.reset < now) hits.set(key, h = { n: 0, reset: now + windowMs });
  if (++h.n > max) fail(429, 'Too many attempts. Please wait a few minutes and try again.');
}
module.exports = { HttpError, fail, uid, text, isEmail, rateLimit };
