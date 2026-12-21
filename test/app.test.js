import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyState, apply, plan, startDay, weekday, dayNumber } from '../shared/planner.js';
import { createApp } from '../server.js';

const T = dayNumber(new Date('2026-12-21T20:00:00Z'), 'America/Los_Angeles'); // a Monday
const ROOMS = [{ name: 'Kitchen', type: 'kitchen' }, { name: 'Living room', type: 'common', floor: 'rug' }, { name: 'Bathroom', type: 'bathroom' }, { name: 'Bedroom', type: 'bedroom', floor: 'hard', basket: true }, { name: 'Piano room', type: 'common', floor: 'hard' }];
const home = (max = 4) => { const s = emptyState(); apply(s, { type: 'setup', rooms: ROOMS, max, trash: 2 }, T); return s; };
const names = (s, ids) => ids.map((id) => s.tasks.find((t) => t.id === id).name);

test('the day changes at local midnight, not UTC midnight', () => {
  assert.equal(weekday(T), 1);
  assert.equal(dayNumber(new Date('2026-12-22T07:59:00Z'), 'America/Los_Angeles'), T);
  assert.equal(dayNumber(new Date('2026-12-22T08:00:00Z'), 'America/Los_Angeles'), T + 1);
});
test('no day goes over the limit', () => { for (const max of [1, 2, 4, 6, 12]) assert.ok(plan(home(max), T).every((d) => d.length <= max)); });
test('trash shows up on trash day', () => { const s = home(1); assert.deepEqual(names(s, plan(s, T)[1]), ['Take out the trash']); });
test('due tomorrow moves a chore to the front of tomorrow, and undo brings it back', () => {
  const s = home(), id = s.day.slots[0].id;
  apply(s, { type: 'later', id }, T);
  assert.equal(plan(s, T)[1][0], id); assert.ok(!plan(s, T)[0].includes(id));
  apply(s, { type: 'undo' }, T); assert.equal(s.day.slots[0].status, 'open');
});
test('done schedules the next time from today; pressing twice changes nothing', () => {
  const s = home(), id = s.day.slots[0].id, t = () => s.tasks.find((x) => x.id === id);
  apply(s, { type: 'done', id }, T); assert.equal(t().due, T + t().every);
  const before = JSON.stringify(s); apply(s, { type: 'done', id }, T); assert.equal(JSON.stringify(s), before);
});
test('changing the limit keeps finished chores and never brings a postponed one back today', () => {
  const s = home(), [a, b] = s.day.slots.map((x) => x.id);
  apply(s, { type: 'done', id: a }, T); apply(s, { type: 'later', id: b }, T); apply(s, { type: 'settings', max: 6 }, T);
  assert.equal(s.day.slots.filter((x) => x.id === b).length, 1);
  assert.equal(s.day.slots.filter((x) => x.status !== 'later').length <= 6, true);
});
test('over a year at 4 a day, nothing falls far behind', () => {
  const s = home(); let worst = 0;
  for (let d = T; d < T + 365; d++) { startDay(s, d); for (const x of s.day.slots.slice()) { const t = s.tasks.find((k) => k.id === x.id); if (t.fix == null) worst = Math.max(worst, d - t.due); apply(s, { type: 'done', id: x.id }, d); } }
  assert.ok(worst <= 3, `worst was ${worst} days late`);
});
test('changing a room swaps its starter chores and keeps custom ones', () => {
  const s = home(), r = s.rooms[1];
  apply(s, { type: 'addTask', name: 'Tune the piano', every: 182, room: r.id }, T);
  apply(s, { type: 'saveRoom', room: { ...r, floor: 'carpet' } }, T);
  const l = s.tasks.filter((t) => t.room === r.id).map((t) => t.name);
  assert.ok(l.includes('Tune the piano') && l.includes('Vacuum the carpet') && !l.includes('Vacuum the rug'));
});
test('bad input is refused', () => {
  const s = home();
  for (const a of [{ type: 'nope' }, { type: 'constructor' }, { type: 'addTask', name: ' ', every: 7 }, { type: 'addTask', name: 'x', every: 5 }, { type: 'settings', max: 99 }, { type: 'settings', people: Array(6).fill('x') }]) assert.throws(() => apply(s, a, T));
});

const boot = async (opt) => { const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-')); const srv = createApp({ dataDir, ...opt }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); return { srv, dataDir, url: `http://127.0.0.1:${srv.address().port}` }; };
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('the server: PIN, saving, photos, restart', async () => {
  const { srv, dataDir, url } = await boot({ passcode: 'test-code' });
  assert.equal((await fetch(url + '/api/state')).status, 401);
  assert.equal((await post(url + '/api/login', { code: 'wrong' })).status, 401);
  const cookie = (await post(url + '/api/login', { code: 'test-code' })).headers.get('set-cookie').split(';')[0], h = { cookie };
  assert.equal((await fetch(url + '/api/state', { headers: { cookie: 'hcd=9999999999999.fake' } })).status, 401);
  const v = await (await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/New_York' }, h)).json();
  assert.equal(v.settings.tz, 'America/New_York'); assert.ok(v.day.slots.length >= 1 && v.day.slots.length <= 4);
  assert.equal((await post(url + '/api/action', { type: 'addTask', name: '', every: 7 }, h)).status, 400);
  const up = (b) => fetch(url + '/api/photos', { method: 'POST', headers: h, body: b });
  assert.equal((await up(Buffer.from('<svg>'))).status, 400);
  const p = (await (await up(Buffer.from([0xff, 0xd8, 0xff, 1, 2]))).json()).photos[0];
  assert.equal((await fetch(`${url}/photos/${p}`)).status, 401);
  assert.equal((await fetch(`${url}/photos/${p}`, { headers: h })).headers.get('content-type'), 'image/jpeg');
  for (const bad of ['/../server.js', '/%2e%2e/server.js', '/..%2fpackage.json', '/shared/../data/home.json']) assert.notEqual((await fetch(url + bad)).status, 200);
  await new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
  const again = createApp({ dataDir, passcode: 'test-code' }); await new Promise((r) => again.listen(0, '127.0.0.1', r));
  const kept = await (await fetch(`http://127.0.0.1:${again.address().port}/api/state`, { headers: h })).json();
  assert.equal(kept.rooms.length, 5); again.closeAllConnections(); again.close();
});
test('online without a PIN, the app stays closed', async () => {
  const { srv, url } = await boot({ production: true });
  assert.equal((await fetch(url + '/api/state')).status, 503); assert.equal((await fetch(url + '/health')).status, 200);
  srv.closeAllConnections(); srv.close();
});
test('the dashboard page and pictures are served', async () => {
  const { srv, url } = await boot({});
  const page = await fetch(url + '/');
  assert.equal(page.status, 200); assert.match(page.headers.get('content-type'), /text\/html/);
  const html = await page.text();
  assert.match(html, /Home Chore Dashboard/);
  assert.match(html, /src="\/app\.js"/);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/);
  assert.equal((await fetch(url + '/app.js')).status, 200);
  assert.equal((await fetch(url + '/app.css')).status, 200);
  const pic = await fetch(url + '/pictures/vacuum.svg');
  assert.equal(pic.status, 200); assert.match(pic.headers.get('content-type'), /svg/);
  const fresh = await (await fetch(url + '/api/state')).json();
  assert.equal(fresh.ready, false); assert.equal(fresh.volatile, false);
  srv.closeAllConnections(); srv.close();
});
test('undo cannot reverse a newer change from another client', async () => {
  const { srv, url } = await boot({});
  const setup = await (await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' })).json();
  const [first, second] = setup.day.slots.map((slot) => slot.id);
  const ipad = await (await post(url + '/api/action', { type: 'done', id: first })).json();
  const phone = await (await post(url + '/api/action', { type: 'later', id: second })).json();
  assert.equal((await post(url + '/api/action', { type: 'undo' })).status, 400);
  const stale = await post(url + '/api/action', { type: 'undo', version: ipad.version });
  assert.equal(stale.status, 400);
  const kept = await (await fetch(url + '/api/state')).json();
  assert.equal(kept.day.slots.find((slot) => slot.id === first).status, 'done');
  assert.equal(kept.day.slots.find((slot) => slot.id === second).status, 'later');
  const undone = await (await post(url + '/api/action', { type: 'undo', version: phone.version })).json();
  assert.equal(undone.day.slots.find((slot) => slot.id === second).status, 'open');
  assert.equal(undone.day.slots.find((slot) => slot.id === first).status, 'done');
  srv.closeAllConnections(); srv.close();
});
test('a new day and missing storage show up in state', async () => {
  let now = new Date('2026-12-21T20:00:00Z');
  const { srv, url } = await boot({ clock: () => now, volatile: true });
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  const before = await (await fetch(url + '/api/state')).json();
  const done = await (await post(url + '/api/action', { type: 'done', id: before.day.slots[0].id })).json();
  assert.equal(before.volatile, true); assert.equal(done.canUndo, true);
  now = new Date('2026-12-22T20:00:00Z');
  const after = await (await fetch(url + '/api/state')).json();
  assert.equal(after.today, before.today + 1); assert.equal(after.canUndo, false);
  assert.equal((await post(url + '/api/action', { type: 'undo', version: done.version })).status, 400);
  srv.closeAllConnections(); srv.close();
});
