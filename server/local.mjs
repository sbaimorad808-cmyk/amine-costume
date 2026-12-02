import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, statSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ApiError, snapshotOrder } from './api.mjs';
import { defaultSettings } from './seed.mjs';
import { limits } from './security.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const passwordHash = (password, salt) => scryptSync(password, salt, 64).toString('hex');
const secret = () => randomBytes(32).toString('hex');
const orderFailure = () => new ApiError(404, 'not_found');
function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function localServices({ directory, products, email, password, deliverMail }) {
  const mediaDir = join(directory, 'media');
  mkdirSync(mediaDir, { recursive: true });
  const db = new DatabaseSync(join(directory, 'store.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 2000;
    CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS account (id INTEGER PRIMARY KEY, email TEXT NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, kind TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS recovery (id INTEGER PRIMARY KEY, code_hash TEXT NOT NULL, expires INTEGER NOT NULL, attempts INTEGER NOT NULL, sent INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mailbox (id INTEGER PRIMARY KEY, email TEXT NOT NULL, code TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pageviews (id TEXT PRIMARY KEY, visitor TEXT NOT NULL, source TEXT NOT NULL,
      connection TEXT NOT NULL, viewed_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS pageviews_viewed_at ON pageviews (viewed_at);
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT, action TEXT NOT NULL, target TEXT);
  `);
  transaction(db, () => {
    if (!db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'idle_until')) {
      db.exec('ALTER TABLE sessions ADD COLUMN idle_until INTEGER NOT NULL DEFAULT 0');
    }
  });
  const initial = { products, settings: defaultSettings, stock: products.map(product => product.image), media: {} };
  db.prepare('INSERT OR IGNORE INTO state VALUES (1, 0, ?)').run(JSON.stringify(initial));
  if (db.prepare('PRAGMA user_version').get().user_version < 1) {
    transaction(db, () => {
      if (db.prepare('PRAGMA user_version').get().user_version >= 1) return;
      const state = JSON.parse(db.prepare('SELECT data FROM state WHERE id=1').get().data);
      const jacketIds = new Set(products.filter(product => product.category === 'jackets').map(product => product.photo));
      let changed = false;
      for (const product of state.products) {
        if (product.category === 'suits' && jacketIds.has(product.photo)) {
          product.category = 'jackets';
          changed = true;
        }
      }
      if (changed) db.prepare('UPDATE state SET version=version+1,data=? WHERE id=1').run(JSON.stringify(state));
      db.exec('PRAGMA user_version=1');
    });
  }
  if (!db.prepare('SELECT 1 FROM account').get()) {
    const salt = secret();
    db.prepare('INSERT INTO account VALUES (1, ?, ?, ?)').run(email, salt, passwordHash(password, salt));
  }
  const account = () => db.prepare('SELECT * FROM account WHERE id = 1').get();
  const session = (token, kind) => {
    if (!token) return false;
    const now = Date.now();
    return db.prepare('UPDATE sessions SET idle_until=? WHERE token=? AND kind=? AND expires>? AND idle_until>?')
      .run(now + 900_000, hash(token), kind, now, now).changes === 1;
  };
  function grant(kind, age) {
    const token = secret();
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
    const now = Date.now();
    db.prepare('INSERT INTO sessions (token,kind,expires,idle_until) VALUES (?,?,?,?)')
      .run(hash(token), kind, now + age * 1000, now + 900_000);
    return { token, age, email: account().email };
  }
  const attempts = new Map();
  function limit(key, quantity = 8, window = 300_000) {
    const now = Date.now();
    for (const [entry, tracker] of attempts) if (tracker.until <= now) attempts.delete(entry);
    const tracker = attempts.get(key) ?? { count: 0, until: now + window };
    tracker.count++;
    attempts.set(key, tracker);
    if (tracker.count > quantity) throw new ApiError(429, 'rate_limit', Math.ceil((tracker.until - now) / 1000));
  }
  const repo = {
    audit({ actor, action, target = null }) {
      db.prepare('INSERT INTO audit (at,actor,action,target) VALUES (?,?,?,?)').run(new Date().toISOString(), actor, action, target);
      db.exec('DELETE FROM audit WHERE id < (SELECT id FROM audit ORDER BY id DESC LIMIT 1 OFFSET 999)');
    },
    auditRecent() { return db.prepare('SELECT at, actor, action, target FROM audit ORDER BY id DESC LIMIT 50').all(); },
    trackView({ id, visitorKey, source, connection }) {
      const now = Date.now();
      db.prepare('DELETE FROM pageviews WHERE viewed_at < ?').run(now - 30 * 86_400_000);
      db.prepare('INSERT OR IGNORE INTO pageviews VALUES (?,?,?,?,?)').run(id, visitorKey, source, connection, now);
    },
    analytics(days) {
      const since = Date.now() - days * 86_400_000;
      const { visitors, pageviews } = db.prepare(
        'SELECT count(DISTINCT visitor) AS visitors, count(*) AS pageviews FROM pageviews WHERE viewed_at >= ?'
      ).get(since);
      const sources = db.prepare('SELECT source, count(*) AS total FROM pageviews WHERE viewed_at >= ? GROUP BY source').all(since);
      const connections = db.prepare('SELECT connection, count(*) AS total FROM pageviews WHERE viewed_at >= ? GROUP BY connection').all(since);
      return { visitors, pageviews, sources: Object.fromEntries(sources.map(row => [row.source, row.total])),
        connections: Object.fromEntries(connections.map(row => [row.connection, row.total])) };
    },
    resetAnalytics(actor) {
      transaction(db, () => {
        const deleted = db.prepare('DELETE FROM pageviews').run().changes;
        if (deleted) repo.audit({ actor, action: 'analytics_reset' });
      });
    },
    readState() {
      const row = db.prepare('SELECT version, data FROM state WHERE id = 1').get();
      return { version: row.version, state: JSON.parse(row.data) };
    },
    writeState(version, state, audit) {
      return transaction(db, () => {
        const changed = db.prepare('UPDATE state SET version=version+1, data=? WHERE id=1 AND version=?')
          .run(JSON.stringify(state), version).changes === 1;
        if (changed && audit) repo.audit(audit);
        return changed;
      });
    },
    putMedia(path, bytes) { writeFileSync(join(mediaDir, basename(path)), Buffer.from(bytes), { flag: 'wx' }); },
    removeMedia(path) { rmSync(join(mediaDir, basename(path)), { force: true }); },
    media(path) {
      const file = join(mediaDir, basename(path));
      if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return null;
      return readFileSync(file);
    },
    createOrder(details) {
      return transaction(db, () => {
        const existing = db.prepare('SELECT data FROM orders WHERE request_id=?').get(details.requestId);
        if (existing) {
          const order = JSON.parse(existing.data);
          if (order.phone !== details.phone || order.name !== details.name ||
              JSON.stringify(order.items.map(({ id, quantity }) => ({ id, quantity }))) !== JSON.stringify(details.items))
            throw new ApiError(409, 'order_conflict');
          return { reference: order.reference };
        }
        const order = snapshotOrder(repo.readState().state, details);
        order.id = crypto.randomUUID();
        order.reference = 'AC-' + order.id.slice(0, 8).toUpperCase();
        order.status = 'new';
        order.createdAt = new Date().toISOString();
        db.prepare('INSERT INTO orders VALUES (?,?,?)').run(order.id, order.requestId, JSON.stringify(order));
        return { reference: order.reference };
      });
    },
    resetOrders(actor) {
      transaction(db, () => {
        const deleted = db.prepare('DELETE FROM orders').run().changes;
        if (deleted) repo.audit({ actor, action: 'orders_reset' });
      });
    },
    orders({ status, query, page }) {
      const range = db.prepare(`
        SELECT data FROM orders
        WHERE (? IS NULL OR json_extract(data,'$.status')=?)
        AND (instr(lower(json_extract(data,'$.name')),lower(?))>0
          OR instr(lower(json_extract(data,'$.phone')),lower(?))>0
          OR instr(lower(json_extract(data,'$.reference')),lower(?))>0
          OR ?='')
        ORDER BY json_extract(data,'$.createdAt') DESC, id DESC LIMIT 26 OFFSET ?
      `).all(status, status, query, query, query, query, page * 25);
      return { orders: range.slice(0, 25).map(row => JSON.parse(row.data)), more: range.length > 25 };
    },
    changeOrder(id, status, actor) {
      return transaction(db, () => {
        const saved = db.prepare('SELECT data FROM orders WHERE id=?').get(id);
        if (!saved) throw orderFailure();
        const order = { ...JSON.parse(saved.data), status, updatedAt: new Date().toISOString() };
        db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(order), id);
        repo.audit({ actor, action: 'order_update', target: id + ' · ' + status });
        return order;
      });
    }
  };
  const auth = {
    loginActor(input) { return input === account().email ? input : null; },
    guard(action) {
      const [quantity, seconds] = limits[action];
      limit(action, quantity, seconds * 1000);
    },
    login(input, candidate) {
      const user = account();
      const matches = timingSafeEqual(Buffer.from(passwordHash(candidate, user.salt), 'hex'), Buffer.from(user.password, 'hex'));
      if (input !== user.email || !matches) throw new ApiError(401, 'invalid_login');
      return grant('admin', 3600);
    },
    user(token) { return session(token, 'admin') ? { email: account().email } : null; },
    logout(token) { if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token)); },
    async sendRecovery(input) {
      if (input !== account().email) return;
      const existing = db.prepare('SELECT sent FROM recovery WHERE id=1').get();
      const now = Date.now();
      if (existing && existing.sent > now - 60_000) throw new ApiError(429, 'rate_limit');
      const code = String(randomInt(1_000_000)).padStart(6, '0');
      const expiry = now + 600_000;
      transaction(db, () => {
        db.prepare('INSERT OR REPLACE INTO recovery VALUES (1,?,?,0,?)').run(hash(code), expiry, now);
        if (!deliverMail) db.prepare('INSERT OR REPLACE INTO mailbox VALUES (1,?,?,?)').run(input, code, expiry);
      });
      if (deliverMail) {
        try { await deliverMail(input, code); }
        catch {
          db.prepare('DELETE FROM recovery WHERE code_hash = ? AND sent = ?').run(hash(code), now);
          throw new ApiError(503, 'service_unavailable');
        }
      }
    },
    verify(input, code) {
      const active = db.prepare('SELECT * FROM recovery WHERE id=1').get();
      if (input !== account().email || !active || active.expires <= Date.now() || active.attempts >= 5)
        throw new ApiError(400, 'invalid_code');
      db.prepare('UPDATE recovery SET attempts=attempts+1 WHERE id=1').run();
      if (!timingSafeEqual(Buffer.from(active.code_hash, 'hex'), Buffer.from(hash(code), 'hex')))
        throw new ApiError(400, 'invalid_code');
      return transaction(db, () => {
        db.exec('DELETE FROM recovery; DELETE FROM mailbox;');
        return grant('recovery', 600);
      });
    },
    changePassword(token, next) {
      if (!session(token, 'recovery')) throw new ApiError(401, 'invalid_code');
      const salt = secret();
      transaction(db, () => {
        db.prepare('UPDATE account SET salt=?, password=? WHERE id=1').run(salt, passwordHash(next, salt));
        db.exec('DELETE FROM sessions; DELETE FROM recovery; DELETE FROM mailbox;');
        repo.audit({ actor: account().email, action: 'password_change' });
      });
      attempts.clear();
    },
    inbox() { return db.prepare('SELECT email, code, expires FROM mailbox WHERE expires > ?').get(Date.now()) ?? null; }
  };
  return { repo, auth, verifyOrder: { check() {} }, close: () => db.close() };
}
