'use strict';
/** Sends an alert to the business. Returns false if email is not set up or fails. */
async function notifyOwner(subject, lines, replyTo) {
  const { RESEND_API_KEY, MAIL_FROM, NOTIFY_EMAIL } = process.env;
  if (!RESEND_API_KEY || !MAIL_FROM || !NOTIFY_EMAIL) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: MAIL_FROM, to: [NOTIFY_EMAIL], subject, text: lines.join('\n'), reply_to: replyTo }),
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) console.warn('Email failed:', r.status, await r.text());
    return r.ok;
  } catch (e) { console.warn('Email failed:', e.message); return false; }
}
module.exports = { notifyOwner };
