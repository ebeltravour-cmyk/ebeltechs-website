'use strict';
let data, tab = 'Projects', open = new Set();
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = t => new Date(t).toLocaleString('en-GB');
const money = n => 'KSh ' + Number(n).toLocaleString('en-KE');

async function api(url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || 'Request failed');
  return out;
}
function note(t) {
  const n = $('#note'); n.textContent = t; n.classList.remove('hide');
  clearTimeout(note.t); note.t = setTimeout(() => n.classList.add('hide'), 4000);
}
const readFile = f => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok({ name: f.name, dataUrl: r.result }); r.onerror = no; r.readAsDataURL(f);
});
const client = id => data.users.find(u => u.id === id) || { name: 'Unknown', email: '' };

/* A form that posts its fields to `url`. */
const form = (url, inner, label) => `<form data-url="${url}">${inner}<button>${label}</button></form>`;

const views = {
  Projects: () => [...data.projects].reverse().map(p => {
    const u = client(p.userId), base = '/api/admin/projects/' + p.id;
    const msgs = data.messages.filter(m => m.projectId === p.id);
    const files = data.files.filter(f => f.projectId === p.id);
    const quotes = data.quotations.filter(q => q.projectId === p.id);
    return `<details class="card" data-id="${p.id}" ${open.has(p.id) ? 'open' : ''}>
      <summary>${esc(p.ref)} · ${esc(p.title)} <span class="muted">${esc(u.name)} · ${esc(p.status)}</span></summary>
      <p class="muted">${esc(u.email)} ${esc(u.phone)} · ${esc(p.category)} · ${esc(p.budget)} · due ${when(p.deadline)}</p>
      <p>${esc(p.description)}</p>
      <p class="muted">Specs: ${esc(p.specs)} | Colours: ${esc(p.colors)} | Size: ${esc(p.dimensions)} | Notes: ${esc(p.instructions)}</p>
      ${p.revisionRequests.map(r => `<div class="msg">Revision: ${esc(r.description)} ${esc(r.areas)} ${esc(r.instructions)}</div>`).join('')}
      ${files.map(f => `<div><a href="${f.dataUrl}" target="_blank">${esc(f.name)}</a> <span class="muted">${esc(f.category)}</span></div>`).join('')}
      <h4>Status</h4>
      ${form(base, `<div class="row">
        <select name="status">${data.statuses.map(s => `<option ${s === p.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <input name="designer" value="${esc(p.designer)}" placeholder="Designer">
        <input name="progress" type="number" min="0" max="100" value="${p.progress}"></div>`, 'Save and notify client')}
      <h4>Quotation</h4>
      ${quotes.map(q => `<div class="muted">${esc(q.number)} · ${money(q.total)} · ${esc(q.status)}</div>`).join('')}
      ${form(base + '/quotation', `<div class="row"><input name="description" placeholder="Description" required>
        <input name="qty" type="number" min="1" value="1" required><input name="rate" type="number" min="1" placeholder="Unit price (KSh)" required></div>
        <input name="terms" value="50% deposit, 50% on delivery">`, 'Send quotation')}
      <h4>Messages</h4>
      ${msgs.map(m => `<div class="msg"><b>${m.sender === 'admin' ? 'You' : esc(u.name)}</b> <span class="muted">${when(m.timestamp)}</span><br>${esc(m.text)}
        ${m.attachments.map(a => `<br><a href="${a.dataUrl}" target="_blank">${esc(a.name)}</a>`).join('')}</div>`).join('')}
      ${form(base + '/message', '<textarea name="text" required placeholder="Reply to client"></textarea>', 'Send message')}
      <h4>Upload design file</h4>
      ${form(base + '/files', `<div class="row"><select name="category"><option>Work in Progress</option><option>Design Previews</option>
        <option>Approved Designs</option><option>Final Deliverables</option></select><input type="file" name="file" required></div>`, 'Upload')}
    </details>`;
  }).join(''),

  Payments: () => [...data.payments].reverse().map(p => `<div class="card">
    <b>${money(p.amount)}</b> · ${esc(client(p.userId).name)} · ${esc(p.method)} · ${esc(p.phone)}<br>
    <span class="muted">${esc(p.ref)} · ${when(p.createdAt)} · ${esc(p.status)} ${esc(p.receiptNo)}</span>
    ${p.status === 'pending_verification' ? `<p class="muted">Confirm the money arrived in your M-Pesa or bank statement first.</p>
      ${form('/api/admin/payments/' + p.id, '<input type="hidden" name="action" value="verify"><input name="receipt" placeholder="M-Pesa code (optional)">', 'Verify')}
      ${form('/api/admin/payments/' + p.id, '<input type="hidden" name="action" value="reject">', 'Reject')}` : ''}</div>`).join(''),

  Clients: () => data.users.map(u => {
    const general = data.messages.filter(m => m.userId === u.id && !m.projectId);
    return `<details class="card" data-id="${u.id}" ${open.has(u.id) ? 'open' : ''}><summary>${esc(u.name)} <span class="muted">${esc(u.email)} ${esc(u.phone)}</span></summary>
      ${general.map(m => `<div class="msg"><b>${m.sender === 'admin' ? 'You' : esc(u.name)}</b>: ${esc(m.text)}
        ${m.attachments.map(a => `<br><a href="${a.dataUrl}" target="_blank">${esc(a.name)}</a>`).join('')}</div>`).join('')}
      ${form(`/api/admin/users/${u.id}/message`, '<textarea name="text" required placeholder="General message"></textarea>', 'Send')}
      ${form(`/api/admin/users/${u.id}/password`, '<input name="password" minlength="8" required placeholder="New temporary password">', 'Reset password')}
    </details>`;
  }).join(''),

  Enquiries: () => [
    ...data.tickets.map(t => ({ at: t.createdAt, html: `<b>Support: ${esc(t.subject)}</b> · ${esc(client(t.userId).email)}<br>${esc(t.message)}` })),
    ...data.enquiries.map(e => ({ at: e.createdAt, html: `<b>Website ${esc(e.type)}</b><br>${Object.entries(e.fields).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join('<br>')}` }))
  ].sort((a, b) => b.at - a.at).map(x => `<div class="card">${x.html}<div class="muted">${when(x.at)}</div></div>`).join('')
};

function render() {
  $('#tabs').innerHTML = Object.keys(views).map(t => `<button class="${t === tab ? '' : 'alt'}" data-tab="${t}">${t}</button>`).join('') +
    '<button class="alt" data-tab="refresh">Refresh</button><button class="alt" data-tab="out">Log out</button>';
  $('#view').innerHTML = views[tab]() || '<div class="card muted">Nothing here yet.</div>';
}
async function load() {
  const { user } = await api('/api/me');
  const admin = user?.role === 'admin';
  $('#login').classList.toggle('hide', admin);
  $('#panel').classList.toggle('hide', !admin);
  if (admin) { data = await api('/api/admin/overview'); render(); }
}

document.addEventListener('toggle', e => {
  const id = e.target.dataset?.id;
  if (id) e.target.open ? open.add(id) : open.delete(id);
}, true);
document.addEventListener('click', async e => {
  const t = e.target.dataset?.tab;
  if (!t) return;
  if (t === 'out') { await api('/api/auth/logout', {}); return load(); }
  if (t === 'refresh') return load();
  tab = t; render();
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, button = f.querySelector('button');
  button.disabled = true;
  try {
    const body = Object.fromEntries(new FormData(f));
    if (f.id === 'login') {
      const { user } = await api('/api/auth/login', body);
      if (user.role !== 'admin') { await api('/api/auth/logout', {}); throw new Error('That is not an admin account.'); }
      f.reset();
    } else {
      if (body.file) body.file = await readFile(body.file);
      await api(f.dataset.url, body);
      note('Saved.');
    }
    await load();
  } catch (err) { note(err.message); }
  finally { button.disabled = false; }
});
load().catch(err => note(err.message));
