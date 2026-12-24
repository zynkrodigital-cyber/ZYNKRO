'use strict';
process.removeAllListeners('warning');
const readline = require('readline');
const { load } = require('../src/config');
const { open, migrate } = require('../src/db');
/* Prompt that does not echo passwords. */
function ask(question, hidden = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  return new Promise((resolve) => {
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(question); };
    rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
  });
}
function run(fn) {
  (async () => {
    const config = load();
    const db = await open(config);
    await migrate(db);
    try { await fn(db, config); } finally { await db.close(); }
  })().catch((e) => { console.error('Error:', e.message); process.exit(1); });
}
module.exports = { ask, run };
