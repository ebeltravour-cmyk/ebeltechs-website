'use strict';
/* Safaricom Daraja "Lipa na M-Pesa Online" (STK push). */
const { fail } = require('./util');
const env = () => process.env;
const enabled = () => ['MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_SHORTCODE', 'MPESA_PASSKEY', 'MPESA_CALLBACK_SECRET']
  .every(k => env()[k]);
const host = () => env().MPESA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';

function normalisePhone(p) {
  const d = String(p).replace(/\D/g, '').replace(/^0/, '254');
  if (!/^254[17]\d{8}$/.test(d)) fail(400, 'Enter a valid Kenyan phone number, for example 0712 345678.');
  return d;
}
async function call(url, options) {
  const r = await fetch(host() + url, { ...options, signal: AbortSignal.timeout(20000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.errorMessage || 'M-Pesa error ' + r.status);
  return data;
}
async function stkPush({ amount, phone, reference }) {
  const e = env();
  const auth = Buffer.from(`${e.MPESA_CONSUMER_KEY}:${e.MPESA_CONSUMER_SECRET}`).toString('base64');
  const { access_token } = await call('/oauth/v1/generate?grant_type=client_credentials', { headers: { Authorization: 'Basic ' + auth } });
  const timestamp = new Date(Date.now() + 3 * 3600000).toISOString().replace(/\D/g, '').slice(0, 14); // East Africa Time
  const res = await call('/mpesa/stkpush/v1/processrequest', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      BusinessShortCode: e.MPESA_SHORTCODE,
      Password: Buffer.from(e.MPESA_SHORTCODE + e.MPESA_PASSKEY + timestamp).toString('base64'),
      Timestamp: timestamp,
      TransactionType: e.MPESA_TILL ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline',
      Amount: amount, PartyA: phone, PartyB: e.MPESA_TILL || e.MPESA_SHORTCODE, PhoneNumber: phone,
      CallBackURL: `${e.BASE_URL}/api/mpesa/callback/${e.MPESA_CALLBACK_SECRET}`,
      AccountReference: reference.slice(0, 12), TransactionDesc: 'Design payment'
    })
  });
  if (!res.CheckoutRequestID) throw new Error(res.errorMessage || 'M-Pesa did not accept the request');
  return res.CheckoutRequestID;
}
module.exports = { enabled, stkPush, normalisePhone };
