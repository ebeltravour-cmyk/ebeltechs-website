'use strict';
const { records } = require('./db');
const { uid } = require('./util');

const STEPS = ['Project Submitted', 'Request Reviewed', 'Quotation Prepared', 'Customer Approval', 'Project In Progress',
  'Design Review', 'Revisions', 'Final Approval', 'Project Completed', 'Files Delivered'];
const STATUSES = {
  'Pending Review': [5, 1], 'Awaiting Quotation': [15, 2], 'Awaiting Customer Approval': [25, 3],
  'In Progress': [50, 5], 'Under Revision': [75, 7], 'Completed': [100, 10], 'Cancelled': [0, 1]
};
function setStatus(p, status) {
  const [progress, done] = STATUSES[status];
  p.status = status;
  p.progress = progress;
  p.timeline = STEPS.map((step, i) => ({ step, done: i < done, date: i < done ? (p.timeline?.[i]?.date || Date.now()) : null }));
  return p;
}
const notify = (userId, type, title, message, projectId = null) =>
  records.insert('notification', userId, { id: uid('n'), type, title, message, projectId, read: false, createdAt: Date.now() });
const addMessage = (userId, projectId, sender, body, attachments = []) =>
  records.insert('message', userId, { id: uid('m'), projectId, sender, text: body, attachments,
    timestamp: Date.now(), status: 'delivered', readByCustomer: sender === 'customer', readByAdmin: sender === 'admin' });
const paid = quotation => records.list('payment', quotation.userId)
  .filter(p => p.projectId === quotation.projectId && p.status === 'verified').reduce((s, p) => s + p.amount, 0);
function verifyPayment(pay, receipt) {
  pay.status = 'verified';
  pay.verifiedAt = Date.now();
  pay.receiptNo = receipt || 'RCPT-' + String(records.list('payment').filter(p => p.receiptNo).length + 1).padStart(4, '0');
  records.update(pay);
  notify(pay.userId, 'payment', 'Payment Verified',
    `Your payment of KSh ${pay.amount.toLocaleString('en-KE')} has been verified. Receipt ${pay.receiptNo} is available.`, pay.projectId);
}
module.exports = { STATUSES, setStatus, notify, addMessage, paid, verifyPayment };
