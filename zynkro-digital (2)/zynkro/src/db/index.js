'use strict';
/* One async interface over SQLite (node:sqlite) and PostgreSQL (pg).
   SQL uses "?" placeholders and portable syntax only. */
const fs = require('fs');
const path = require('path');

const toPg = (sql) => { let n = 0; return sql.replace(/\?/g, () => `$${++n}`); };
const clean = (params) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p));

function helpers(run) {
  return {
    all: async (sql, ...p) => (await run(sql, p)).rows,
    get: async (sql, ...p) => (await run(sql, p)).rows[0],
    run: async (sql, ...p) => ({ changes: (await run(sql, p)).changes }),
  };
}

function sqlite(file) {
  const { DatabaseSync } = require('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  const exec = (sql, params) => {
    const st = db.prepare(sql);
    if (st.columns().length) return { rows: st.all(...clean(params)).map((r) => ({ ...r })), changes: 0 };
    return { rows: [], changes: Number(st.run(...clean(params)).changes) };
  };
  // A single connection: a queue keeps unrelated queries out of an open transaction.
  let queue = Promise.resolve();
  const locked = (fn) => { const r = queue.then(fn); queue = r.catch(() => {}); return r; };
  return {
    type: 'sqlite',
    ...helpers((sql, p) => locked(() => exec(sql, p))),
    tx: (fn) => locked(async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = await fn(helpers(async (sql, p) => exec(sql, p)));
        db.exec('COMMIT');
        return out;
      } catch (err) { db.exec('ROLLBACK'); throw err; }
    }),
    script: (sql) => locked(() => db.exec(sql)),
    close: async () => db.close(),
  };
}

function postgres(url, ssl) {
  const pg = require('pg');
  pg.types.setTypeParser(20, Number);   // int8 / COUNT()
  pg.types.setTypeParser(1700, Number); // numeric / SUM()
  const pool = new pg.Pool({ connectionString: url, ssl: ssl ? { rejectUnauthorized: true } : undefined, max: 10 });
  pool.on?.('error', (e) => console.error('PostgreSQL pool error:', e.message));
  const runner = (client) => async (sql, p) => {
    const r = await client.query(toPg(sql), clean(p));
    return { rows: r.rows, changes: r.rowCount };
  };
  const tx = async (fn) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      // Serialise multi-record business operations (card numbering, sales, assignments).
      await c.query('SELECT pg_advisory_xact_lock(727001)');
      const out = await fn({ ...helpers(runner(c)), script: (s) => c.query(s) });
      await c.query('COMMIT');
      return out;
    } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
  };
  return { type: 'postgresql', ...helpers(runner(pool)), tx, script: (s) => pool.query(s), close: () => pool.end() };
}

async function open(config) {
  const db = config.databaseUrl ? postgres(config.databaseUrl, config.pgssl) : sqlite(config.sqlitePath);
  await db.get('SELECT 1 AS ok');
  return db;
}

async function migrate(db) {
  await db.script('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const dir = path.join(__dirname, 'migrations');
  const done = new Set((await db.all('SELECT name FROM schema_migrations')).map((r) => r.name));
  const applied = [];
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    const statements = fs.readFileSync(path.join(dir, name), 'utf8')
      .replace(/^--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
    await db.tx(async (t) => {
      for (const s of statements) await t.run(s);
      await t.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', name, new Date().toISOString());
    });
    applied.push(name);
  }
  return applied;
}
module.exports = { open, migrate, toPg };
