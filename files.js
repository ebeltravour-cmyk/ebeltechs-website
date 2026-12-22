'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { records, UPLOAD_DIR } = require('./db');
const { fail, uid } = require('./util');

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', pdf: 'application/pdf', zip: 'application/zip', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', mp4: 'video/mp4', mp3: 'audio/mpeg'
};
/* Only these are shown inside the browser. Everything else is forced to download. */
const INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/** input: { name, dataUrl } as produced by FileReader in the browser. */
function saveUpload(input, { userId, projectId = null, category }) {
  const name = String(input?.name || '').replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(-100);
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!TYPES[ext]) fail(400, 'That file type is not allowed.');
  const m = /^data:[^,]*;base64,(.*)$/s.exec(String(input.dataUrl || ''));
  if (!m) fail(400, 'The file could not be read. The maximum size is 5 MB.');
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length || buf.length > MAX_BYTES) fail(413, 'The maximum file size is 5 MB.');
  const id = uid('f');
  fs.writeFileSync(path.join(UPLOAD_DIR, id), buf);
  return records.insert('file', userId,
    { id, projectId, name, category, type: TYPES[ext], size: buf.length, uploadedAt: Date.now() });
}
function sendFile(res, file) {
  res.writeHead(200, {
    'Content-Type': file.type,
    'Content-Disposition': `${INLINE.has(file.type) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, no-store'
  });
  fs.createReadStream(path.join(UPLOAD_DIR, file.id)).on('error', () => res.end()).pipe(res);
}
const fileView = f => ({ ...f, dataUrl: '/api/files/' + f.id });
module.exports = { saveUpload, sendFile, fileView };
