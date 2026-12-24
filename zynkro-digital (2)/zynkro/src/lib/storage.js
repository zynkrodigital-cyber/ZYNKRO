'use strict';
const fs = require('fs');
const path = require('path');
const { id } = require('./security');
const { HttpError } = require('./validate');

const KINDS = [
  { mime: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/gif', test: (b) => /^GIF8[79]a/.test(b.toString('latin1', 0, 6)) },
  { mime: 'image/webp', test: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
  { mime: 'video/mp4', test: (b) => b.toString('latin1', 4, 8) === 'ftyp' },
  { mime: 'video/webm', test: (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) },
];
/* Type is decided by file contents, never by the client's name or header. SVG is refused (scriptable). */
const sniff = (buf) => (buf.length > 12 ? KINDS.find((k) => k.test(buf))?.mime : undefined) || null;

function storage(db, config) {
  const file = (mediaId) => path.join(config.storageDir, mediaId.replace(/[^a-f0-9-]/gi, ''));
  return {
    async save(buf, { businessId = null, name = 'upload', videoAllowed = false }) {
      const mime = sniff(buf);
      if (!mime) throw new HttpError(400, 'Unsupported file. Use PNG, JPG, WEBP, GIF, MP4 or WEBM.');
      const video = mime.startsWith('video/');
      if (video && !videoAllowed) throw new HttpError(400, 'Videos are only allowed in galleries.');
      const max = video ? config.maxVideo : config.maxImage;
      if (buf.length > max) throw new HttpError(413, `File is too large (limit ${Math.round(max / 1048576)} MB).`);
      const mediaId = id();
      let content = null;
      if (config.storageDriver === 'database') content = buf.toString('base64');
      else { await fs.promises.mkdir(config.storageDir, { recursive: true }); await fs.promises.writeFile(file(mediaId), buf, { flag: 'wx' }); }
      await db.run('INSERT INTO media (id, business_id, mime, size, original_name, driver, content, created_at) VALUES (?,?,?,?,?,?,?,?)',
        mediaId, businessId, mime, buf.length, String(name).slice(0, 120), config.storageDriver, content, new Date().toISOString());
      return { id: mediaId, mime, size: buf.length, url: `/media/${mediaId}` };
    },
    async read(mediaId) {
      const m = await db.get('SELECT * FROM media WHERE id = ?', mediaId);
      if (!m) return null;
      try { return { mime: m.mime, data: m.driver === 'database' ? Buffer.from(m.content, 'base64') : await fs.promises.readFile(file(m.id)) }; }
      catch { return null; }
    },
    async remove(mediaId) {
      if (!mediaId) return;
      await db.run('DELETE FROM media WHERE id = ?', mediaId);
      await fs.promises.rm(file(mediaId), { force: true });
    },
  };
}
module.exports = { storage, sniff };
