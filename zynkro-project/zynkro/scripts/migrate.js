'use strict';
process.removeAllListeners('warning');
const { load } = require('../src/config');
const { open, migrate } = require('../src/db');
(async () => {
  const db = await open(load());
  const applied = await migrate(db);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
  await db.close();
})().catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
