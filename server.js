// Home Chore Dashboard server. No dependencies: Node's own http, crypto and fs.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { emptyState, startDay, plan, weeklyLoad, apply, dayNumber, BadInput, addPhoto, swapPhoto, removePhoto, needsPhoto, pickPhoto, MAX_PHOTOS } from './shared/planner.js';
import { createStore, openStore, parseState } from './store.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MB = 1048576;
// Photos are shrunk on the phone before upload, to about 0.3 to 1.5 MB each. These limits leave
// room on a small Railway volume (0.5 GB on the Free and Trial plans).
export const PHOTO_MAX_BYTES = 10 * MB, PHOTO_TOTAL_BYTES = 300 * MB;
// A backup with every photo is about 1.4 times the photos' size, because they travel as text.
export const RESTORE_MAX_BYTES = 460 * MB;
const BACKUP_KIND = 'home-chore-dashboard-backup';

// Check a backup before anything is replaced. Returns the home and its photos, or says what's wrong.
export function readBackup(body) {
  if (!body || typeof body !== 'object' || body.kind !== BACKUP_KIND || !body.state) throw new BadInput('That file isn’t a backup from this app.');
  let state;
  try { state = parseState(JSON.stringify(body.state)); } catch { throw new BadInput('That backup is damaged. Nothing was changed.'); }
  if (!state.ready) throw new BadInput('That backup has no home set up in it. Nothing was changed.');
  const photos = new Map();
  for (const [id, data] of Object.entries(body.photos || {})) {
    if (!/^[0-9a-f-]{36}$/.test(id) || typeof data !== 'string') throw new BadInput('A photo in that backup is damaged. Nothing was changed.');
    const buf = Buffer.from(data, 'base64');
    try { checkPhoto(buf); } catch { throw new BadInput('A photo in that backup is damaged. Nothing was changed.'); }
    photos.set(id, buf);
  }
  // Make sure new chores, rooms and reminders never reuse an id that is already in the backup.
  const ids = [...state.tasks, ...state.rooms, ...(state.notes || [])].map((x) => x.id).filter(Number.isInteger);
  state.nextId = Math.max(Number.isInteger(state.nextId) ? state.nextId : 1, ...ids.map((id) => id + 1));
  state.undo = null;
  state.photos = (Array.isArray(state.photos) ? state.photos : []).filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id));
  return { state, photos };
}

// Read a JPEG's size from its frame header, or say why the file can't be used.
export function checkPhoto(buf) {
  const head = buf.subarray(0, 32).toString('latin1');
  if (buf.length < 4) throw new BadInput('That file is empty or cut short.');
  if (/^[\s\S]{4}ftyp(heic|heix|hevc|heim|heis|mif1|msf1)/.test(head)) throw new BadInput('That is an iPhone HEIC photo this browser could not convert. Add it from the Photos picker on an iPhone or iPad, or save it as JPEG first.');
  if (/^[\s\S]{4}ftyp(avif|avis)/.test(head)) throw new BadInput('AVIF photos are not supported. Save it as JPEG first.');
  if (/^[\s\S]{4}ftyp(qt  |isom|mp4|M4V)/.test(head)) throw new BadInput('That is a video. Choose photos only.');
  if (head.startsWith('\x89PNG') || head.startsWith('GIF8') || head.startsWith('RIFF')) throw new BadInput('Photos are sent as JPEG. Add them from the Photos screen in Settings, which converts them.');
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) throw new BadInput('That file isn\'t a photo this app can use.');
  for (let i = 2; i + 9 < buf.length;) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) break;
    // Start-of-frame markers carry the size: C0 to CF, except C4 (tables), C8 and CC.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = buf.readUInt16BE(i + 5), width = buf.readUInt16BE(i + 7);
      if (!width || !height || len < 8 || i + 2 + len >= buf.length
        || buf.at(-2) !== 0xff || buf.at(-1) !== 0xd9) break;
      return { width, height };
    }
    if (marker === 0xda) break;
    i += 2 + len;
  }
  throw new BadInput('That photo is damaged or incomplete. Try adding it again.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const CSP = "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const NO_STORAGE = 'Storage is not available. Attach a Railway volume at /data.';

export { createStore, openStore, writeJsonAtomic } from './store.js';

export function createApp({ dataDir, store = null, passcode = '', production = false, clock = () => new Date(), volatile = false, storageError = '', photoTotalBytes = PHOTO_TOTAL_BYTES } = {}) {
  const storage = store || (dataDir ? createStore(dataDir, { now: () => +clock() }) : null);
  const dir = storage ? storage.info().path : null;
  const photoDir = dir ? path.join(dir, 'photos') : null;
  if (photoDir) {
    fs.mkdirSync(photoDir, { recursive: true });
    for (const name of fs.readdirSync(photoDir)) if (name.endsWith('.tmp')) fs.rmSync(path.join(photoDir, name), { force: true });
  }
  const photoBytes = (exclude) => (state.photos || []).filter(id => id !== exclude).reduce((sum, id) => { try { return sum + fs.statSync(path.join(photoDir, id + '.jpg')).size; } catch { return sum; } }, 0);
  // Write the photo beside its final name, flush it, then swap it in, so a crash never leaves half a photo.
  const writePhoto = (file, buf) => {
    const tmp = file + '.tmp', fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  };
  // Only unlink the previous JPEG after the new home.json is durable.
  function cleanupPhoto(id) {
    try { fs.rmSync(path.join(photoDir, id + '.jpg'), { force: true }); }
    catch (error) {
      console.error('Photo file cleanup failed:', error.code);
      return 'Removed from the frame, but the file is still on the storage volume.';
    }
  }
  let state = storage ? storage.getState() : emptyState();

  const listeners = new Set();
  let version = Date.now();
  // Checklist changes don't count as "something else changed" for chore Undo, because Undo never touches them.
  let choreVersion = version;
  // Work on a copy and swap it in only once it is saved, so an error can't leave half a change behind.
  const commit = (change, notesOnly = false) => {
    const next = structuredClone(state), result = change(next);
    storage.save(next); state = next; version++;
    if (!notesOnly) choreVersion = version;
    for (const res of listeners) res.write(`data: ${version}\n\n`);
    return result;
  };
  const today = () => dayNumber(clock(), state.settings.tz);
  const rollover = () => {
    const t = today();
    if (storage && state.ready && (state.day.date !== t || needsPhoto(state, t))) commit((s) => { startDay(s, t); pickPhoto(s, t); });
    return t;
  };
  const view = () => {
    const t = rollover(), { undo, ...rest } = state;
    // Older saved homes may lack postpone counts or the priority switch. Fill those in for the screens.
    const tasks = (rest.tasks || []).map((task) => ({ ...task, pushed: Number.isInteger(task.pushed) && task.pushed > 0 ? task.pushed : 0 }));
    const settings = { ...rest.settings, priority: rest.settings?.priority !== false };
    return { ...rest, tasks, settings, notes: Array.isArray(rest.notes) ? rest.notes : [], today: t, plan: state.ready ? plan(state, t) : [], load: weeklyLoad(state), canUndo: !!undo, volatile, version, choreVersion, secured: !!passcode };
  };

  // Sign-in: one household PIN, remembered on each device by a signed cookie.
  // The signing key mixes a random secret kept beside the data with the PIN, so changing the PIN signs everyone out.
  let key = crypto.randomBytes(32);
  if (dir) {
    const secretFile = path.join(dir, 'secret');
    if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32), { mode: 0o600 });
    key = crypto.scryptSync(passcode || 'none', fs.readFileSync(secretFile), 32);
  }
  const sign = (v) => crypto.createHmac('sha256', key).update(v).digest('base64url');
  const same = (a, b) => { const h = (x) => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
  const signedIn = (req) => {
    if (!passcode) return !production;
    const c = /(?:^|;\s*)hcd=(\d+)\.([\w-]+)/.exec(req.headers.cookie || '');
    return !!c && +c[1] > Date.now() && same(sign(c[1]), c[2]);
  };
  const tries = new Map();
  const tooMany = (ip) => { const now = Date.now(); for (const [k, v] of tries) if (v.until < now) tries.delete(k); return (tries.get(ip)?.n || 0) >= 10 || [...tries.values()].reduce((n, v) => n + v.n, 0) >= 100; };

  const send = (res, code, body, headers = {}) => {
    const json = typeof body === 'object' && !Buffer.isBuffer(body);
    res.writeHead(code, { 'Content-Type': json ? 'application/json' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(json ? JSON.stringify(body) : body);
  };
  const read = (req, limit) => new Promise((ok, fail) => {
    const parts = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { fail(Object.assign(new BadInput('That file is too big.'), { code: 413 })); req.resume(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', fail);
  });
  const readJson = async (req) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new BadInput('Expected JSON.');
    try { return JSON.parse(await read(req, MB)); } catch (e) { if (e instanceof BadInput) throw e; throw new BadInput('That request could not be read.'); }
  };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method;
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('Content-Security-Policy', CSP);
    if (p === '/health') return send(res, 200, { ok: true, storage: storage ? storage.info() : { ok: false, error: storageError || NO_STORAGE } });
    if (production && !passcode) return send(res, 503, 'Almost there. Add an APP_PIN variable to this service in Railway, then redeploy.');
    if (!storage && (p.startsWith('/api/') || p.startsWith('/photos/'))) return send(res, 503, {
      error: storageError.includes('No readable home')
        ? 'The home and its snapshots could not be read. Restore a good copy before restarting.'
        : storageError.startsWith("Can't use") ? 'Check the app’s storage and restart the server.' : NO_STORAGE
    });

    if (p === '/api/login' && m === 'POST') {
      // Behind Railway's proxy every request comes from the proxy. Use the visitor's address it passes on,
      // so ten wrong PINs from one phone can't lock out the whole house.
      const ip = req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
      if (tooMany(ip)) return send(res, 429, { error: 'Too many tries. Wait 15 minutes and try again.' });
      const { code } = await readJson(req);
      if (!passcode || !same(code, passcode)) {
        const t = tries.get(ip) || { n: 0 }; tries.set(ip, { n: t.n + 1, until: Date.now() + 9e5 });
        return send(res, 401, { error: 'That PIN isn\'t right.' });
      }
      tries.delete(ip);
      const exp = String(Date.now() + 365 * 864e5);
      return send(res, 200, { ok: true }, { 'Set-Cookie': `hcd=${exp}.${sign(exp)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${production ? '; Secure' : ''}` });
    }
    if (p.startsWith('/api/') || p.startsWith('/photos/')) {
      if (!signedIn(req)) return send(res, 401, { error: 'Sign in first.' });
      if (p === '/api/state' && m === 'GET') return send(res, 200, view());
      if (p === '/api/action' && m === 'POST') {
        const a = await readJson(req), t = rollover();
        const expected = a?.type === 'done' && a.fromLater ? 'later' : 'open';
        if ((a?.type === 'done' || a?.type === 'later') &&
          !state.day.slots.some((slot) => slot.id === a.id && slot.status === expected)) {
          throw new BadInput('That card already changed. Refreshing today’s chores.');
        }
        // Undo is tied to the version this device just saved, so a later change on another device cannot be reversed by accident.
        if (a?.type === 'undo' && a.version !== choreVersion) throw new BadInput('Something else changed. Undo is no longer available.');
        const notesOnly = a?.type === 'addNote' || a?.type === 'checkNote';
        const result = commit((s) => { if (a?.type === 'setup' && a.tz) apply({ ...s, ready: true }, { type: 'settings', tz: a.tz }, t); return apply(s, a, dayNumber(clock(), s.settings.tz)); }, notesOnly);
        return send(res, 200, { ...view(), result });
      }
      if (p === '/api/events' && m === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        res.write(`retry: 3000\ndata: ${version}\n\n`); listeners.add(res);
        return req.on('close', () => listeners.delete(res));
      }
      if (p === '/api/backup' && m === 'GET') {
        rollover();
        const { undo, ...home } = state;
        const withPhotos = url.searchParams.get('photos') === '1';
        const photos = {};
        if (withPhotos) for (const id of state.photos || []) { try { photos[id] = fs.readFileSync(path.join(photoDir, id + '.jpg')).toString('base64'); } catch { /* a missing file is left out */ } }
        const day = new Date(clock()).toISOString().slice(0, 10);
        const body = JSON.stringify({ kind: BACKUP_KIND, v: 1, savedAt: new Date(clock()).toISOString(), state: home, ...(withPhotos ? { photos } : {}) });
        return send(res, 200, body, { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="chores-backup-${day}${withPhotos ? '-with-photos' : ''}.json"` });
      }
      if (p === '/api/restore' && m === 'POST') {
        if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new BadInput('Expected JSON.');
        if ((+req.headers['content-length'] || 0) > RESTORE_MAX_BYTES) { req.resume(); throw Object.assign(new BadInput('That backup is too big to restore here.'), { code: 413 }); }
        let body;
        try { body = JSON.parse(await read(req, RESTORE_MAX_BYTES)); } catch (e) { if (e instanceof BadInput) throw e; throw new BadInput('That file isn’t a backup from this app.'); }
        const { state: incoming, photos } = readBackup(body);
        // Keep the current home before anything changes. Photo files already on the volume are never removed by a restore.
        const kept = storage.keepCopy ? storage.keepCopy('before-restore') : null;
        for (const [id, buf] of photos) {
          const file = path.join(photoDir, id + '.jpg');
          if (!fs.existsSync(file)) writePhoto(file, buf);
        }
        // A backup made without photos keeps the photos the frame has now, so a restore never hides them.
        if (!body.photos) incoming.photos = [...new Set([...incoming.photos, ...(state.photos || [])])];
        incoming.photos = incoming.photos.filter((id) => fs.existsSync(path.join(photoDir, id + '.jpg')));
        commit((s) => {
          for (const key of Object.keys(s)) delete s[key];
          Object.assign(s, incoming);
          pickPhoto(s, today());
        });
        return send(res, 200, { ...view(), result: { kept, tasks: incoming.tasks.length, rooms: incoming.rooms.length, photos: incoming.photos.length } });
      }
      const photo = /^\/(?:api\/)?photos\/([0-9a-f-]{36})$/.exec(p);
      const replacing = m === 'PUT' && p.startsWith('/api/') && photo?.[1];
      if ((p === '/api/photos' && m === 'POST') || replacing) {
        const declared = +req.headers['content-length'] || 0;
        if (declared > PHOTO_MAX_BYTES) { req.resume(); throw Object.assign(new BadInput('That photo is too big to upload. Add it from the Photos screen in Settings, which shrinks it first.'), { code: 413 }); }
        let buf;
        try { buf = await read(req, PHOTO_MAX_BYTES); } catch (e) { if (e.code === 413) e.message = 'That photo is too big to upload. Add it from the Photos screen in Settings, which shrinks it first.'; throw e; }
        const size = checkPhoto(buf);
        rollover();
        if (replacing && !state.photos.includes(replacing)) throw new BadInput('That photo has already changed.');
        if (!replacing && state.photos.length >= MAX_PHOTOS) throw new BadInput(`You can keep up to ${MAX_PHOTOS} photos. Swap a photo or remove some to add more.`);
        if (photoBytes(replacing) + buf.length > photoTotalBytes) throw new BadInput('Photo storage is full. Remove some photos to add more.');
        const id = crypto.randomUUID(), file = path.join(photoDir, id + '.jpg');
        try { writePhoto(file, buf); } catch (e) {
          fs.rmSync(file + '.tmp', { force: true });
          if (e.code === 'ENOSPC') throw new BadInput('The storage volume is full. Remove some photos, or make the volume bigger in Railway.');
          throw e;
        }
        try {
          commit(s => replacing ? swapPhoto(s, replacing, id, today()) : addPhoto(s, id, today()));
        } catch (e) {
          fs.rmSync(file, { force: true });
          throw e;
        }
        const warning = replacing ? cleanupPhoto(replacing) : undefined;
        return send(res, 200, { ...view(), warning, result: { id, ...size, bytes: buf.length } });
      }
      if (photo && (state.photos || []).includes(photo[1])) {
        const f = path.join(photoDir, photo[1] + '.jpg');
        if (m === 'DELETE') {
          // Keep the file available until the updated list is durable.
          commit((s) => removePhoto(s, photo[1], today()));
          const warning = cleanupPhoto(photo[1]);
          return send(res, 200, { ...view(), warning });
        }
        if (m === 'GET' && fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'private, max-age=31536000, immutable' }); return fs.createReadStream(f).on('error', () => res.destroy()).pipe(res); }
      }
      return send(res, 404, { error: 'Not found.' });
    }

    if (m !== 'GET' && m !== 'HEAD') return send(res, 405, 'Not allowed.');
    const rel = p === '/' ? 'public/index.html' : p.startsWith('/shared/') ? p.slice(1) : 'public' + p;
    let full; try { full = path.join(ROOT, decodeURIComponent(rel)); } catch { return send(res, 400, 'Bad address.'); }
    const inside = ['public', 'shared'].some((d) => full.startsWith(path.join(ROOT, d) + path.sep));
    if (!inside || !fs.existsSync(full) || !fs.statSync(full).isFile()) return send(res, 404, 'Not found.');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    if (m === 'HEAD') return res.end();
    fs.createReadStream(full).pipe(res);
  }

  const server = http.createServer((req, res) => handle(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
    if (e instanceof BadInput) return send(res, e.code || 400, { error: e.message });
    if (['ENOSPC', 'EDQUOT', 'EROFS', 'EACCES', 'EIO'].includes(e.code)) {
      return send(res, 503, { error: 'Storage is full or unavailable. Check the app’s storage and try again.' });
    }
    console.error(e); send(res, 500, { error: 'Something went wrong. Try again.' });
  }));
  const timer = setInterval(() => { try { rollover(); } catch (e) { console.error(e); } for (const r of listeners) r.write(': keep-alive\n\n'); }, 20000);
  timer.unref();
  server.on('close', () => clearInterval(timer));
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env, onRailway = !!env.RAILWAY_ENVIRONMENT_NAME || !!env.RAILWAY_ENVIRONMENT || !!env.RAILWAY_PROJECT_ID;
  const production = onRailway || env.NODE_ENV === 'production';
  const { store, error } = openStore(env, ROOT);
  if (error) console.error(`${error}; the app will load, but nothing can be saved until this is fixed.`);
  const passcode = (env.APP_PIN || '').trim();
  const server = createApp({ store, dataDir: store ? store.info().path : undefined, passcode, production, storageError: error || '' });
  // With no passcode, only this computer can reach the app.
  const host = production || passcode ? '0.0.0.0' : '127.0.0.1';
  server.listen(+env.PORT || 3000, host, () => console.log(`Home Chore Dashboard: http://localhost:${server.address().port}${passcode ? '' : ' (this computer only; set APP_PIN to use it from other devices)'}`));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.closeAllConnections(); server.close(() => process.exit(0)); });
}
