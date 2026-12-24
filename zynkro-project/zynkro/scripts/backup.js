'use strict';
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { load } = require('../src/config');
const config = load();
const dir = path.join(config.root, 'backups', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(dir, { recursive: true });
if (config.databaseUrl) {
  // credentials are passed through the environment so they do not appear in process listings
  const u = new URL(config.databaseUrl);
  execFileSync('pg_dump', ['--format=custom', '--file', path.join(dir, 'zynkro.dump')], { stdio: 'inherit', env: { ...process.env,
    PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: u.pathname.slice(1), ...(config.pgssl ? { PGSSLMODE: 'require' } : {}) } });
} else {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(config.sqlitePath);
  db.prepare('VACUUM INTO ?').run(path.join(dir, 'zynkro.db'));
  db.close();
}
if (config.storageDriver === 'disk' && fs.existsSync(config.storageDir)) fs.cpSync(config.storageDir, path.join(dir, 'uploads'), { recursive: true });
console.log('Backup written to', dir);
console.log('Keep a separate, secure copy of APP_SECRET: it is needed to read saved Wi-Fi passwords.');
