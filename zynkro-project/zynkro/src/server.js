
'use strict';

process.removeAllListeners('warning');

const { load } = require('./config');
const { createApp } = require('./app');
const sec = require('./lib/security');
const V = require('./lib/validate');

(async () => {
  const config = load();
  const ctx = await createApp(config);

  let chief = await ctx.db.get(
    'SELECT 1 AS x FROM admins WHERE is_chief = 1'
  );

  // Create the first Chief Admin automatically.
  if (!chief) {
    const email = process.env.ADMIN_EMAIL;
    const name = process.env.ADMIN_NAME;
    const password = process.env.ADMIN_PASSWORD;

    if (email || name || password) {
      if (!email || !name || !password) {
        throw new Error(
          'ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD are all required.'
        );
      }

      const validEmail = V.email(email);
      const validName = V.str(name, 100);

      if (validName.length < 2) {
        throw new Error('Invalid Chief Admin name.');
      }

      const validPassword = V.password(password);
      const passwordHash = await sec.hashPassword(validPassword);

      await ctx.db.run(
        `INSERT INTO admins
        (id, email, name, password_hash, is_chief, created_at)
        VALUES (?, ?, ?, ?, 1, ?)`,
        sec.id(),
        validEmail,
        validName,
        passwordHash,
        new Date().toISOString()
      );

      chief = true;
      console.log('Chief Admin created successfully.');
    }
  }

  const server = ctx.app.listen(config.port, () => {
    console.log('\nZYNKRO DIGITAL');
    console.log('Server status: running');
    console.log(`Website: ${config.baseUrl}/`);
    console.log(`Admin login: ${config.baseUrl}/admin/login`);
    console.log(`Database: connected (${ctx.db.type})`);
    console.log(`Port: ${config.port}`);

    if (!chief) {
      console.log('No Chief Admin configured.');
    }
  });

  server.on('error', (e) => {
    console.error('Server error:', e.message);
    process.exit(1);
  });

  const clean = () =>
    ctx.db.run(
      'DELETE FROM sessions WHERE expires_at < ?',
      new Date().toISOString()
    ).catch(() => {});

  clean();
  setInterval(clean, 3600e3).unref();

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      server.close(() =>
        ctx.db.close().then(() => process.exit(0))
      );
    });
  }

})().catch((e) => {
  console.error('Startup failed:', e.message);
  process.exit(1);
});
