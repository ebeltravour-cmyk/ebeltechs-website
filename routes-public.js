'use strict';
const { db, records } = require('./db');
const auth = require('./auth');
const { fail, uid, text, isEmail, rateLimit } = require('./util');
const { notifyOwner } = require('./email');
const { verifyPayment, notify } = require('./domain');

module.exports = route => {
  route('POST /api/auth/register', 'public', async ({ body, res, ip }) => {
    rateLimit('reg:' + ip, 10, 3600000);
    const name = text(body, 'name', { max: 80, required: true, label: 'Name' });
    const email = text(body, 'email', { max: 200, required: true, label: 'Email' }).toLowerCase();
    if (!isEmail(email)) fail(400, 'Enter a valid email address.');
    auth.checkNewPassword(body.password);
    const user = await auth.createUser({ name, email, password: body.password });
    auth.startSession(res, user.id);
    notify(user.id, 'message', 'Welcome to EBELTECHS GRAPHIX', 'Your account is ready. Request your first design any time.');
    return { user: auth.publicUser(user) };
  });

  route('POST /api/auth/login', 'public', async ({ body, res, ip }) => {
    const email = text(body, 'email', { max: 200 }).toLowerCase();
    rateLimit('login:' + ip, 30, 900000);
    rateLimit('login:' + ip + ':' + email, 8, 900000);
    const user = auth.getUserByEmail(email);
    if (!user || !(await auth.checkPassword(String(body.password || ''), user.passwordHash))) fail(401, 'Invalid email or password.');
    auth.startSession(res, user.id);
    return { user: auth.publicUser(user) };
  });

  route('POST /api/auth/logout', 'public', ({ req, res }) => { auth.endSession(req, res); return {}; });
  route('GET /api/me', 'public', ({ req }) => {
    const u = auth.sessionUser(req);
    return { user: u ? auth.publicUser(u) : null };
  });

  /* Website quote form and shop orders (no account needed) */
  route('POST /api/enquiries', 'public', async ({ body, ip }) => {
    rateLimit('enq:' + ip, 20, 3600000);
    const e = { id: uid('e'), type: body.type === 'order' ? 'order' : 'quote', createdAt: Date.now(), fields: {} };
    for (const [k, v] of Object.entries(body.fields || {}).slice(0, 15)) e.fields[String(k).slice(0, 40)] = String(v).slice(0, 3000);
    if (!Object.keys(e.fields).length) fail(400, 'Nothing to send.');
    records.insert('enquiry', null, e);
    await notifyOwner(`New website ${e.type}`, Object.entries(e.fields).map(([k, v]) => `${k}: ${v}`));
    return { ok: true };
  });

  /* Safaricom calls this after the customer responds to the STK prompt. */
  route('POST /api/mpesa/callback/:secret', 'callback', ({ params, body }) => {
    if (!process.env.MPESA_CALLBACK_SECRET || params.secret !== process.env.MPESA_CALLBACK_SECRET) fail(404, 'Not found.');
    const cb = body?.Body?.stkCallback;
    const pay = cb && records.list('payment').find(p => p.checkoutId === cb.CheckoutRequestID);
    if (pay && pay.status === 'pending_verification') {
      const meta = Object.fromEntries((cb.CallbackMetadata?.Item || []).map(i => [i.Name, i.Value]));
      if (cb.ResultCode === 0 && Number(meta.Amount) === pay.amount) verifyPayment(pay, String(meta.MpesaReceiptNumber || ''));
      else if (cb.ResultCode !== 0) {
        records.update({ ...pay, status: 'failed' });
        notify(pay.userId, 'payment', 'Payment Not Completed', String(cb.ResultDesc || 'The M-Pesa request was not completed.'), pay.projectId);
      }
    }
    return { ResultCode: 0, ResultDesc: 'Accepted' };
  });
};
