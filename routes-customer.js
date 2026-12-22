'use strict';
const { db, records } = require('./db');
const auth = require('./auth');
const { fail, uid, text, isEmail, rateLimit } = require('./util');
const { saveUpload, sendFile, fileView } = require('./files');
const { notifyOwner } = require('./email');
const mpesa = require('./mpesa');
const { setStatus, notify, addMessage, paid } = require('./domain');

/** Fetch a record only if it belongs to the signed-in user. */
function own(kind, id, user) {
  const r = records.get(kind, id);
  if (!r || r.userId !== user.id) fail(404, 'Not found.');
  return r;
}
const ownProjectId = (id, user) => (id ? own('project', id, user).id : null);
const alertOwner = (user, subject, lines) => notifyOwner(subject, [`Client: ${user.name} <${user.email}>`, ...lines], user.email);

module.exports = route => {
  route('GET /api/state', 'user', ({ user }) => {
    const mine = k => records.list(k, user.id);
    return {
      user: auth.publicUser(user), mpesa: mpesa.enabled(),
      projects: mine('project'), quotations: mine('quotation'), payments: mine('payment').map(({ checkoutId, ...p }) => p),
      messages: mine('message'), notifications: mine('notification'), files: mine('file').map(fileView)
    };
  });

  route('POST /api/projects', 'user', async ({ user, body }) => {
    rateLimit('project:' + user.id, 20, 3600000);
    const now = Date.now();
    const files = Array.isArray(body.files) ? body.files.slice(0, 5) : [];
    const p = {
      id: uid('p'), ref: `EBG-${new Date().getFullYear()}-${String(records.count('project') + 1).padStart(4, '0')}`,
      title: text(body, 'title', { max: 150, required: true, label: 'Project title' }),
      category: text(body, 'category', { max: 80, required: true, label: 'Service' }),
      description: text(body, 'description', { max: 5000, required: true, label: 'Description' }),
      specs: text(body, 'specs'), colors: text(body, 'colors', { max: 200 }), dimensions: text(body, 'dimensions', { max: 200 }),
      budget: text(body, 'budget', { max: 60 }), instructions: text(body, 'instructions'),
      deadline: Number(body.deadline) || now + 10 * 86400000, expectedDelivery: now + 14 * 86400000,
      designer: 'Unassigned', createdAt: now, files: [], revisionRequests: [], quotationId: null
    };
    setStatus(p, 'Pending Review');
    for (const f of files) saveUpload(f, { userId: user.id, projectId: p.id, category: 'Uploaded References' });
    records.insert('project', user.id, p);
    notify(user.id, 'project', 'Project Submitted', `Your project "${p.title}" has been received and is pending review.`, p.id);
    const emailed = await alertOwner(user, `New project ${p.ref}: ${p.title}`,
      [`Service: ${p.category}`, `Budget: ${p.budget}`, '', p.description, '', `Files: ${files.length}`, `Admin panel: ${process.env.BASE_URL || ''}/admin.html`]);
    return { project: p, emailed };
  });

  route('POST /api/quotations/:id/accept', 'user', async ({ user, params }) => {
    const q = own('quotation', params.id, user);
    if (q.status !== 'pending') fail(409, 'This quotation has already been answered.');
    if (q.expiryDate < Date.now()) fail(409, 'This quotation has expired. Please ask us for a new one.');
    records.update({ ...q, status: 'accepted' });
    const p = own('project', q.projectId, user);
    records.update(setStatus(p, 'In Progress'));
    notify(user.id, 'status', 'Quotation Accepted', `You accepted quotation ${q.number}.`, p.id);
    await alertOwner(user, `Quotation accepted: ${q.number}`, [`Project: ${p.title}`, `Total: KSh ${q.total}`]);
    return {};
  });
  route('POST /api/quotations/:id/decline', 'user', async ({ user, params }) => {
    const q = own('quotation', params.id, user);
    if (q.status !== 'pending') fail(409, 'This quotation has already been answered.');
    records.update({ ...q, status: 'declined' });
    records.update(setStatus(own('project', q.projectId, user), 'Cancelled'));
    notify(user.id, 'status', 'Quotation Declined', `You declined quotation ${q.number}.`, q.projectId);
    await alertOwner(user, `Quotation declined: ${q.number}`, []);
    return {};
  });

  route('POST /api/messages', 'user', async ({ user, body }) => {
    rateLimit('msg:' + user.id, 100, 3600000);
    const projectId = ownProjectId(body.projectId, user);
    const t = text(body, 'text', { max: 3000 });
    if (!t && !body.file) fail(400, 'Type a message or attach a file.');
    let attachments = [];
    if (body.file) {
      const f = fileView(saveUpload(body.file, { userId: user.id, projectId, category: 'Uploaded References' }));
      attachments = [{ name: f.name, dataUrl: f.dataUrl, type: f.type }];
    }
    addMessage(user.id, projectId, 'customer', t || '(Attachment)', attachments);
    await alertOwner(user, 'New client message', [t]);
    return {};
  });
  route('POST /api/messages/read', 'user', ({ user, body }) => {
    const projectId = body.projectId || null;
    for (const m of records.list('message', user.id))
      if (m.projectId === projectId && !m.readByCustomer) records.update({ ...m, readByCustomer: true });
    return {};
  });
  route('POST /api/notifications/read', 'user', ({ user, body }) => {
    for (const n of records.list('notification', user.id))
      if (!n.read && (!body.id || n.id === body.id)) records.update({ ...n, read: true });
    return {};
  });

  route('POST /api/files', 'user', ({ user, body }) => {
    rateLimit('file:' + user.id, 40, 3600000);
    const f = saveUpload(body.file, { userId: user.id, projectId: ownProjectId(body.projectId, user), category: 'Uploaded References' });
    notify(user.id, 'file', 'Reference Uploaded', `Your file "${f.name}" has been uploaded.`, f.projectId);
    return {};
  });
  route('GET /api/files/:id', 'user', ({ user, params, res }) => {
    const f = records.get('file', params.id);
    if (!f || (f.userId !== user.id && user.role !== 'admin')) fail(404, 'Not found.');
    sendFile(res, f);
  });

  route('POST /api/projects/:id/revisions', 'user', async ({ user, params, body }) => {
    const p = own('project', params.id, user);
    if (['Completed', 'Cancelled'].includes(p.status)) fail(409, 'This project can no longer be revised.');
    const rev = { id: uid('r'), description: text(body, 'description', { required: true, label: 'Description' }),
      areas: text(body, 'areas', { max: 500 }), instructions: text(body, 'instructions'), createdAt: Date.now(), status: 'pending' };
    if (body.file) saveUpload(body.file, { userId: user.id, projectId: p.id, category: 'Uploaded References' });
    p.revisionRequests.push(rev);
    records.update(setStatus(p, 'Under Revision'));
    notify(user.id, 'revision', 'Revision Request Submitted', `Your revision request for "${p.title}" has been received.`, p.id);
    await alertOwner(user, `Revision requested: ${p.title}`, [rev.description, rev.areas, rev.instructions]);
    return {};
  });

  route('POST /api/payments', 'user', async ({ user, body }) => {
    rateLimit('pay:' + user.id, 6, 600000);
    const q = records.list('quotation', user.id).find(x => x.projectId === body.projectId && x.status === 'accepted');
    if (!q) fail(404, 'There is no accepted quotation for this project.');
    const amount = Number(body.amount);
    if (!Number.isInteger(amount) || amount < 1) fail(400, 'Enter a whole amount in shillings.');
    if (amount > q.total - paid(q)) fail(400, 'The amount is more than the outstanding balance.');
    const method = body.method === 'M-Pesa' ? 'M-Pesa' : 'Card/Bank';
    const id = uid('pay');
    const pay = { id, ref: 'PAY-' + id.slice(-8).toUpperCase(), projectId: q.projectId, amount, method,
      phone: text(body, 'phone', { max: 30 }), status: 'pending_verification', createdAt: Date.now(), verifiedAt: null, receiptNo: null };
    let message = 'Payment recorded. It will show as paid once our team verifies it.';
    if (method === 'M-Pesa' && mpesa.enabled()) {
      try {
        pay.checkoutId = await mpesa.stkPush({ amount, phone: mpesa.normalisePhone(pay.phone), reference: pay.ref });
        message = 'Check your phone and enter your M-Pesa PIN to finish the payment.';
      } catch (e) {
        if (e.status) throw e;
        console.warn('STK push failed:', e.message);
        fail(502, 'M-Pesa could not start the payment. Please try again later.');
      }
    }
    records.insert('payment', user.id, pay);
    await alertOwner(user, `Payment started: KSh ${amount}`, [`Reference: ${pay.ref}`, `Method: ${method}`]);
    return { message };
  });

  route('POST /api/support', 'user', async ({ user, body }) => {
    rateLimit('support:' + user.id, 10, 3600000);
    const t = { id: uid('t'), subject: text(body, 'subject', { max: 200, required: true, label: 'Subject' }),
      category: text(body, 'category', { max: 60 }), message: text(body, 'message', { required: true, label: 'Message' }),
      status: 'open', createdAt: Date.now() };
    records.insert('ticket', user.id, t);
    notify(user.id, 'message', 'Support Request Submitted', `Your support request "${t.subject}" has been received.`);
    await alertOwner(user, 'Support request: ' + t.subject, [t.category, t.message]);
    return {};
  });

  route('POST /api/profile', 'user', async ({ user, body, res }) => {
    const name = text(body, 'name', { max: 80, required: true, label: 'Name' });
    const email = text(body, 'email', { max: 200, required: true, label: 'Email' }).toLowerCase();
    if (!isEmail(email)) fail(400, 'Enter a valid email address.');
    const other = auth.getUserByEmail(email);
    if (other && other.id !== user.id) fail(409, 'That email is already in use.');
    const sensitive = email !== user.email.toLowerCase() || body.newPassword;
    if (sensitive) {
      rateLimit('pw:' + user.id, 8, 900000);
      if (!(await auth.checkPassword(String(body.currentPassword || ''), user.passwordHash))) fail(403, 'Enter your current password to change your email or password.');
    }
    const data = JSON.parse(user.data);
    data.phone = text(body, 'phone', { max: 30 });
    data.company = text(body, 'company', { max: 100 });
    data.billing = { address: text(body.billing, 'address', { max: 200 }), city: text(body.billing, 'city', { max: 80 }), country: text(body.billing, 'country', { max: 80 }) || 'Kenya' };
    data.notifPrefs = { email: !!body.notifPrefs?.email, sms: !!body.notifPrefs?.sms, push: !!body.notifPrefs?.push };
    if (body.avatar) {
      const f = saveUpload(body.avatar, { userId: user.id, category: 'Profile Picture' });
      if (!f.type.startsWith('image/') || f.type === 'image/svg+xml') fail(400, 'Use a PNG, JPG, GIF or WebP picture.');
      data.avatar = '/api/files/' + f.id;
    }
    let hash = user.passwordHash;
    if (body.newPassword) { auth.checkNewPassword(body.newPassword); hash = await auth.hashPassword(body.newPassword); }
    db.prepare('UPDATE users SET name=?, email=?, data=?, passwordHash=? WHERE id=?').run(name, email, JSON.stringify(data), hash, user.id);
    if (body.newPassword) { auth.endAllSessions(user.id); auth.startSession(res, user.id); }
    return { user: auth.publicUser(auth.getUser(user.id)) };
  });
};
