'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'ebg.sqlite'));
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  passwordHash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer', data TEXT NOT NULL DEFAULT '{}', createdAt INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (tokenHash TEXT PRIMARY KEY, userId TEXT NOT NULL, expiresAt INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, userId TEXT, data TEXT NOT NULL, createdAt INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS records_kind_user ON records (kind, userId);
`);

/* Every business object (project, quotation, payment...) is one JSON record. */
const unpack = r => r && { ...JSON.parse(r.data), id: r.id, userId: r.userId };
const records = {
  insert(kind, userId, obj) {
    db.prepare('INSERT INTO records (id,kind,userId,data,createdAt) VALUES (?,?,?,?,?)')
      .run(obj.id, kind, userId, JSON.stringify(obj), Date.now());
    return { ...obj, userId };
  },
  update(obj) {
    db.prepare('UPDATE records SET data=? WHERE id=?').run(JSON.stringify(obj), obj.id);
    return obj;
  },
  get(kind, id) {
    return unpack(db.prepare('SELECT * FROM records WHERE kind=? AND id=?').get(kind, String(id ?? '')));
  },
  list(kind, userId) {
    const rows = userId === undefined
      ? db.prepare('SELECT * FROM records WHERE kind=? ORDER BY createdAt').all(kind)
      : db.prepare('SELECT * FROM records WHERE kind=? AND userId=? ORDER BY createdAt').all(kind, userId);
    return rows.map(unpack);
  },
  count(kind) { return db.prepare('SELECT COUNT(*) AS n FROM records WHERE kind=?').get(kind).n; }
};

module.exports = { db, records, DATA_DIR, UPLOAD_DIR };
