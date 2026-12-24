'use strict';
/* Minimal SMTP client (implicit TLS or STARTTLS, AUTH PLAIN). */
const net = require('net');
const tls = require('tls');

function send(cfg, { to, subject, text }) {
  return new Promise((resolve, reject) => {
    let socket, buffer = '', waiting = null, done = false;
    const fail = (e) => { if (done) return; done = true; socket?.destroy(); reject(e); };
    const attach = (s) => {
      socket = s;
      s.setTimeout(15000, () => fail(new Error('SMTP timeout')));
      s.on('error', fail);
      s.on('close', () => fail(new Error('SMTP connection closed')));
      s.on('data', (d) => {
        buffer += d.toString('utf8');
        const m = buffer.match(/(?:^|\r\n)(\d{3}) [^\r\n]*\r\n$/);
        if (m && waiting) { const w = waiting; waiting = null; const reply = buffer; buffer = ''; w({ code: +m[1], reply }); }
      });
    };
    const read = () => new Promise((r) => { waiting = r; });
    const cmd = async (line, ok, label) => {
      const p = read();
      if (line !== null) socket.write(line + '\r\n');
      const r = await p;
      if (!ok.includes(r.code)) throw new Error(`SMTP ${label || 'command'} rejected (${r.code})`);
      return r;
    };
    (async () => {
      attach(cfg.secure ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host }) : net.connect(cfg.port, cfg.host));
      await cmd(null, [220], 'greeting');
      let ehlo = await cmd('EHLO zynkro.local', [250], 'EHLO');
      if (!cfg.secure && /STARTTLS/i.test(ehlo.reply)) {
        await cmd('STARTTLS', [220], 'STARTTLS');
        const plain = socket;
        plain.removeAllListeners('data'); plain.removeAllListeners('close'); plain.setTimeout(0);
        attach(tls.connect({ socket: plain, servername: cfg.host }));
        await new Promise((r) => socket.once('secureConnect', r));
        ehlo = await cmd('EHLO zynkro.local', [250], 'EHLO');
      }
      if (cfg.user) {
        const local = ['localhost', '127.0.0.1'].includes(cfg.host);
        if (!socket.encrypted && !local) throw new Error('Refusing to send SMTP credentials without TLS');
        await cmd('AUTH PLAIN ' + Buffer.from(`\0${cfg.user}\0${cfg.pass}`).toString('base64'), [235], 'authentication');
      }
      const addr = (s) => (String(s).match(/<([^>]+)>/)?.[1] || String(s)).replace(/[\r\n<>]/g, '');
      const head = (s) => String(s).replace(/[\r\n]+/g, ' ');
      await cmd(`MAIL FROM:<${addr(cfg.from)}>`, [250], 'sender');
      await cmd(`RCPT TO:<${addr(to)}>`, [250, 251], 'recipient');
      await cmd('DATA', [354], 'DATA');
      const body = Buffer.from(text, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
      await cmd([
        `From: ${head(cfg.from)}`, `To: ${addr(to)}`, `Subject: =?UTF-8?B?${Buffer.from(head(subject)).toString('base64')}?=`,
        `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64', '', body, '.',
      ].join('\r\n'), [250], 'message');
      done = true;
      socket.end('QUIT\r\n');
      resolve();
    })().catch(fail);
  });
}
module.exports = { send };
