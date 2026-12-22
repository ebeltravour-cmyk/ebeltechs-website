'use strict';
const { db, records } = require('./db');
const auth = require('./auth');
const { fail, uid, text } = require('./util');
const { saveUpload, fileView } = require('./files');
const { STATUSES, setStatus, notify, addMessage, verifyPayment } = require('./domain');

const need = (kind, id) => records.get(kind, id) || fail(404, 'Not found.');

module.exports = route => {
  route('GET /api/admin/overview', 'admin', () => ({
    statuses: Object.keys(STATUSES),
    users: db.prepare("SELECT * FROM users WHERE role='customer' ORDER BY createdAt DESC").all().map(auth.publicUser),
    projects: records.list('project'), quotations: records.list('quotation'), payments: records.list('payment'),
    messages: records.list('message'), files: records.list('file').map(fileView),
    tickets: records.list('ticket'), enquiries: records.list('enquiry')
  }));

  route('POST /api/admin/projects/:id', 'admin', ({ params, body }) => {
    const p = need('project', params.id);
    const changes = [];
    if (body.status && body.status !== p.status) {
      if (!STATUSES[body.status]) fail(400, 'Unknown status.');
      setStatus(p, body.status);
      changes.push('status is now ' + body.status);
    } else if (body.progress !== undefined) {
      const n = Math.round(Number(body.progress));
      if (!(n >= 0 && n <= 100)) fail(400, 'Progress must be 0 to 100.');
      if (n !== p.progress) { p.progress = n; changes.push(`progress is ${n}%`); }
    }
    const designer = text(body, 'designer', { max: 80 });
    if (designer && designer !== p.designer) { p.designer = designer; changes.push(designer + ' is your designer'); }
    if (changes.length) {
      records.update(p);
      notify(p.userId, 'status', 'Project Updated', `"${p.title}": ${changes.join(', ')}.`, p.id);
    }
    return {};
  });

  route('POST /api/admin/projects/:id/quotation', 'admin', ({ params, body }) => {
    const p = need('project', params.id);
    const desc = text(body, 'description', { max: 500, required: true, label: 'Description' });
    const qty = Number(body.qty), rate = Number(body.rate);
    if (!Number.isInteger(qty) || qty < 1 || !Number.isInteger(rate) || rate < 1) fail(400, 'Enter a whole quantity and price.');
    if (records.list('quotation', p.userId).some(q => q.projectId === p.id && q.status === 'accepted'))
      fail(409, 'This project already has an accepted quotation.');
    for (const old of records.list('quotation', p.userId))
      if (old.projectId === p.id && old.status === 'pending') records.update({ ...old, status: 'replaced' });
    const q = { id: uid('q'), number: `EBG-Q-${new Date().getFullYear()}-${String(records.count('quotation') + 1).padStart(4, '0')}`,
      projectId: p.id, items: [{ desc, qty, rate, amount: qty * rate }], total: qty * rate, issuedDate: Date.now(),
      expiryDate: Date.now() + 14 * 86400000, terms: text(body, 'terms', { max: 500 }) || '50% deposit, 50% on delivery', status: 'pending' };
    records.insert('quotation', p.userId, q);
    records.update({ ...setStatus(p, 'Awaiting Customer Approval'), quotationId: q.id });
    notify(p.userId, 'quotation', 'Quotation Available', `A quotation for "${p.title}" is ready for your review.`, p.id);
    return {};
  });

  route('POST /api/admin/projects/:id/message', 'admin', ({ params, body }) => {
    const p = need('project', params.id);
    addMessage(p.userId, p.id, 'admin', text(body, 'text', { max: 3000, required: true, label: 'Message' }));
    notify(p.userId, 'message', 'New Message from Design Team', `You have a new message about "${p.title}".`, p.id);
    return {};
  });

  /* Reply in a client's "General Enquiry" conversation */
  route('POST /api/admin/users/:id/message', 'admin', ({ params, body }) => {
    if (!auth.getUser(params.id)) fail(404, 'Not found.');
    addMessage(params.id, null, 'admin', text(body, 'text', { max: 3000, required: true, label: 'Message' }));
    notify(params.id, 'message', 'New Message from Design Team', 'You have a new message from our team.');
    return {};
  });

  route('POST /api/admin/projects/:id/files', 'admin', ({ params, body }) => {
    const p = need('project', params.id);
    const allowed = ['Work in Progress', 'Design Previews', 'Approved Designs', 'Final Deliverables'];
    const category = allowed.includes(body.category) ? body.category : allowed[0];
    saveUpload(body.file, { userId: p.userId, projectId: p.id, category });
    notify(p.userId, 'file', 'New Design File', `A new file (${category}) was uploaded for "${p.title}".`, p.id);
    return {};
  });

  route('POST /api/admin/payments/:id', 'admin', ({ params, body }) => {
    const pay = need('payment', params.id);
    if (pay.status !== 'pending_verification') fail(409, 'This payment is not pending.');
    if (body.action === 'verify') verifyPayment(pay, text(body, 'receipt', { max: 30 }));
    else if (body.action === 'reject') {
      records.update({ ...pay, status: 'failed' });
      notify(pay.userId, 'payment', 'Payment Not Confirmed', 'We could not confirm your payment. Please contact us.', pay.projectId);
    } else fail(400, 'Unknown action.');
    return {};
  });

  route('POST /api/admin/users/:id/password', 'admin', async ({ params, body }) => {
    const u = auth.getUser(params.id);
    if (!u || u.role !== 'customer') fail(404, 'Not found.');
    auth.checkNewPassword(body.password);
    db.prepare('UPDATE users SET passwordHash=? WHERE id=?').run(await auth.hashPassword(body.password), u.id);
    auth.endAllSessions(u.id);
    return {};
  });
};
