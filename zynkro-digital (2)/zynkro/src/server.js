'use strict';
process.removeAllListeners('warning');
const { load } = require('./config');
const { createApp } = require('./app');

(async () => {
  const config = load();
  const ctx = await createApp(config);
  const chief = await ctx.db.get('SELECT 1 AS x FROM admins WHERE is_chief = 1');
  const server = ctx.app.listen(config.port, () => {
    console.log('\n  ZYNKRO DIGITAL  |  BUILD • AUTOMATE • GROW\n  -------------------------------------------');
    console.log(`  Server status : running`);
    console.log(`  Website       : ${config.baseUrl}/`);
    console.log(`  Admin login   : ${config.baseUrl}/admin/login`);
    console.log(`  Database      : connected (${ctx.db.type})`);
    console.log(`  Port          : ${config.port}`);
    console.log(`  Email         : ${config.smtp ? 'SMTP configured' : 'not configured'}`);
    if (!chief) console.log('\n  No Chief Admin yet. In a second window run:  npm run create-admin');
    console.log('');
  });
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Change PORT in .env.` : e.message); process.exit(1); });
  const clean = () => ctx.db.run('DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString()).catch(() => {});
  clean(); setInterval(clean, 3600e3).unref();
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => ctx.db.close().then(() => process.exit(0))));
})().catch((e) => { console.error('Startup failed:', e.message); process.exit(1); });
