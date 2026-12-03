import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 256) {
    throw Object.assign(new Error('A senha deve ter entre 10 e 256 caracteres.'), { status: 400 });
  }
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || password.length > 256 || !encoded) return false;
  try {
    const [salt, hash] = encoded.split(':');
    const actual = scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch { return false; }
}

const digest = token => createHash('sha256').update(token).digest('hex');

export function createAuth(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS resets (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires_at INTEGER NOT NULL);
  `);
  return {
    issue(userId) {
      const token = randomBytes(32).toString('hex');
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), String(userId), Date.now() + 12 * 3600_000);
      return token;
    },
    lookup(token) {
      if (!token || token.length > 128) return null;
      const row = db.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>?').get(digest(token), Date.now());
      return row?.user_id || null;
    },
    revoke(token) { if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token)); },
    resetToken(userId) {
      const token = randomBytes(32).toString('hex');
      db.prepare('DELETE FROM resets WHERE user_id=?').run(String(userId));
      db.prepare('INSERT INTO resets VALUES(?,?,?)').run(digest(token), String(userId), Date.now() + 30 * 60_000);
      return token;
    },
    consumeReset(token, apply) {
      if (typeof token !== 'string' || token.length > 128) throw Object.assign(new Error('Link invalido.'), { status: 400 });
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db.prepare('SELECT * FROM resets WHERE token_hash=? AND expires_at>?').get(digest(token), Date.now());
        if (!row) throw Object.assign(new Error('Link invalido ou expirado.'), { status: 400 });
        apply(row.user_id);
        db.prepare('DELETE FROM resets WHERE user_id=?').run(row.user_id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.user_id);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    prune() {
      db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
      db.prepare('DELETE FROM resets WHERE expires_at<?').run(Date.now());
    },
    close() { db.close(); }
  };
}
