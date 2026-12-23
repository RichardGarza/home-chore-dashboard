import { choreTitle, choresFor, FLOORS, inRoom } from '../shared/templates.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { emptyState, apply, plan, startDay, weekday, dayNumber, addPhoto, removePhoto, pickPhoto, MAX_PHOTOS } from '../shared/planner.js';
import { createApp, openStore, createStore, checkPhoto } from '../server.js';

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
test('Do tomorrow moves a chore to the front of tomorrow, and undo brings it back', () => {
  const s = home(), id = s.day.slots[0].id;
  apply(s, { type: 'later', id }, T);
  assert.equal(plan(s, T)[1][0], id); assert.ok(!plan(s, T)[0].includes(id));
  apply(s, { type: 'undo' }, T); assert.equal(s.day.slots[0].status, 'open');
});
test('postpone count rises with each Later, survives the next day, and resets on Done or undo', () => {
  const s = home(), id = s.day.slots[0].id, t = () => s.tasks.find((x) => x.id === id);
  assert.equal(t().pushed, 0);
  apply(s, { type: 'later', id }, T);
  assert.equal(t().pushed, 1);
  apply(s, { type: 'undo' }, T);
  assert.equal(t().pushed, 0); assert.equal(s.day.slots.find((x) => x.id === id).status, 'open');
  apply(s, { type: 'later', id }, T);
  assert.equal(t().pushed, 1);
  startDay(s, T + 1);
  assert.equal(t().pushed, 1); assert.equal(s.day.slots.find((x) => x.id === id).status, 'open');
  apply(s, { type: 'later', id }, T + 1);
  assert.equal(t().pushed, 2);
  startDay(s, T + 2);
  apply(s, { type: 'later', id }, T + 2);
  assert.equal(t().pushed, 3);
  startDay(s, T + 3);
  assert.equal(t().pushed, 3);
  apply(s, { type: 'done', id }, T + 3);
  assert.equal(t().pushed, 0);
});
test('postpone priority colors default on and can be switched off', () => {
  const s = home();
  assert.equal(s.settings.priority, true);
  apply(s, { type: 'settings', priority: false }, T);
  assert.equal(s.settings.priority, false);
  apply(s, { type: 'settings', priority: true }, T);
  assert.equal(s.settings.priority, true);
});
test('an older home without postpone counts treats them as zero', () => {
  const s = home(), id = s.day.slots[0].id, t = () => s.tasks.find((x) => x.id === id);
  delete t().pushed;
  delete s.settings.priority;
  apply(s, { type: 'later', id }, T);
  assert.equal(t().pushed, 1);
  apply(s, { type: 'undo' }, T);
  assert.equal(t().pushed, undefined);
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
  for (const a of [{ type: 'nope' }, { type: 'constructor' }, { type: 'addTask', name: ' ', every: 7 }, { type: 'addTask', name: 'x', every: 5 }, { type: 'settings', max: 99 }, { type: 'settings', max: 13 }, { type: 'settings', people: Array(6).fill('x') }]) assert.throws(() => apply(s, a, T));
});
test('a chore can be renamed, rescheduled and removed', () => {
  const s = home();
  const added = apply(s, { type: 'addTask', name: 'Water the plants', every: 7, room: 0 }, T);
  const task = s.tasks.find((t) => t.name === 'Water the plants');
  assert.equal(typeof added.firstUp, 'number');
  apply(s, { type: 'editTask', id: task.id, name: 'Water the ferns', room: s.rooms[0].id, who: null, min: task.min, every: 14 }, T);
  const edited = s.tasks.find((t) => t.id === task.id);
  assert.equal(edited.name, 'Water the ferns'); assert.equal(edited.every, 14); assert.equal(edited.room, s.rooms[0].id);
  apply(s, { type: 'removeTask', id: task.id }, T);
  assert.ok(!s.tasks.some((t) => t.id === task.id));
  assert.ok(!s.day.slots.some((slot) => slot.id === task.id));
});
test('renaming trash keeps its weekday unless a new schedule is sent', () => {
  const s = home();
  const trash = s.tasks.find((t) => t.fix != null);
  apply(s, { type: 'editTask', id: trash.id, name: 'Take out recycling', room: 0, who: null, min: trash.min }, T);
  const kept = s.tasks.find((t) => t.id === trash.id);
  assert.equal(kept.name, 'Take out recycling'); assert.equal(kept.fix, 2);
  apply(s, { type: 'settings', trash: 5 }, T);
  assert.equal(s.settings.trash, 5); assert.equal(s.tasks.find((t) => t.id === trash.id).fix, 5);
});
test('rooms can be added, edited and removed from settings actions', () => {
  const s = home();
  apply(s, { type: 'saveRoom', room: { name: 'Office', type: 'common', floor: 'hard' } }, T);
  const office = s.rooms.find((room) => room.name === 'Office');
  assert.ok(office); assert.ok(s.tasks.some((task) => task.room === office.id));
  apply(s, { type: 'saveRoom', room: { ...office, name: 'Study' } }, T);
  assert.equal(s.rooms.find((room) => room.id === office.id).name, 'Study');
  apply(s, { type: 'removeRoom', id: office.id }, T);
  assert.ok(!s.rooms.some((room) => room.id === office.id));
  assert.ok(!s.tasks.some((task) => task.room === office.id));
});
test('the daily limit can be set anywhere from 1 to 12', () => {
  const s = home();
  apply(s, { type: 'settings', max: 12 }, T);
  assert.equal(s.settings.max, 12);
  apply(s, { type: 'settings', max: 1 }, T);
  assert.equal(s.settings.max, 1);
  assert.ok(plan(s, T).every((day) => day.length <= 1));
});

const finishOpen = (s, d) => { startDay(s, d); for (const x of s.day.slots.slice()) if (x.status === 'open') apply(s, { type: 'done', id: x.id }, d); };
const kitchen = (max = 4) => { const s = emptyState(); apply(s, { type: 'setup', rooms: [{ name: 'Kitchen', type: 'kitchen' }], max, trash: 2 }, T); return s; };
const arrangeThursdayLight = (s) => {
  // Two flexible tasks per non-Thursday, independent of starter list size.
  for (let n = s.tasks.filter(t => t.fix == null).length; n < 12; n++) {
    apply(s, { type: 'addTask', name: 'Test chore ' + n, every: 14 }, T);
  }
  const flex = s.tasks.filter((t) => t.fix == null);
  let i = 0;
  for (let d = 0; d < 7; d++) if (d !== 3) for (let n = 0; n < 2 && i < flex.length; n++) flex[i++].due = T + d;
  while (i < flex.length) flex[i++].due = T + 10;
  s.day.date = null; startDay(s, T);
};

test('new recurring chores spread across the week instead of stacking on the add day', () => {
  const s = home(), dues = [];
  for (let i = 0; i < 6; i++) { apply(s, { type: 'addTask', name: 'Weekly extra ' + i, every: 7 }, T); dues.push(s.tasks.at(-1).due); }
  assert.ok(dues.filter((d) => d === T).length < 6, 'all landed on Monday');
  assert.ok(new Set(dues).size >= 4, `only ${new Set(dues).size} distinct days`);
  assert.ok(plan(s, T).every((d) => d.length <= 4));
});
test('a six-month chore added Monday goes on a light Thursday and stays every six months', () => {
  const s = kitchen(); arrangeThursdayLight(s);
  const loads = plan(s, T).map((d) => d.length);
  assert.equal(weekday(T), 1); assert.equal(loads[3], Math.min(...loads));
  assert.ok(loads[3] < loads[0], 'Thursday was not lighter than Monday');
  assert.ok(loads.every((n) => n <= 4));
  const added = apply(s, { type: 'addTask', name: 'Clean the garage', every: 182 }, T);
  const t = s.tasks.find((x) => x.name === 'Clean the garage');
  assert.equal(added.firstUp, 3); assert.equal(t.due, T + 3); assert.equal(weekday(t.due), 4); assert.equal(t.every, 182);
  for (let d = T; d < T + 3; d++) finishOpen(s, d);
  startDay(s, T + 3); assert.ok(s.day.slots.some((x) => x.id === t.id));
  apply(s, { type: 'done', id: t.id }, T + 3);
  assert.equal(t.every, 182); assert.equal(t.due, T + 3 + 182); assert.notEqual(weekday(t.due), 1);
});
test('weekly and six-month chores keep their intervals after they are finished', () => {
  const s = kitchen();
  apply(s, { type: 'addTask', name: 'Water the plants', every: 7 }, T);
  apply(s, { type: 'addTask', name: 'Clean the garage', every: 182 }, T);
  const weekly = s.tasks.find((x) => x.name === 'Water the plants'), half = s.tasks.find((x) => x.name === 'Clean the garage');
  const trash = s.tasks.find((t) => t.fix != null);
  const seen = { weekly: [], half: [] };
  let lastWeeklyDone = null;
  for (let d = T; d < T + 40; d++) {
    startDay(s, d);
    if (weekday(d) === trash.fix) assert.ok(plan(s, d)[0].includes(trash.id) || s.day.slots.some((x) => x.id === trash.id));
    else assert.ok(!s.day.slots.some((x) => x.id === trash.id));
    assert.equal(trash.fix, 2);
    for (const x of s.day.slots.slice()) {
      if (x.id === weekly.id) {
        seen.weekly.push(d);
        assert.equal(weekly.every, 7);
        assert.ok(d >= weekly.due, 'weekly chore appeared before its due date');
        assert.ok(d - weekly.due <= 1, `weekly chore was ${d - weekly.due} days after due`);
        if (lastWeeklyDone != null) {
          assert.ok(weekly.due >= lastWeeklyDone + 7, 'next weekly due moved before the finish-day interval');
          assert.ok(weekly.due - (lastWeeklyDone + 7) <= 1, 'weekly due drifted more than one day past the finish-day interval');
        }
      }
      if (x.id === half.id) seen.half.push(d);
      if (x.status === 'open') {
        apply(s, { type: 'done', id: x.id }, d);
        if (x.id === weekly.id) { assert.equal(weekly.every, 7); assert.equal(weekly.due, d + 7); lastWeeklyDone = d; }
        if (x.id === half.id) { assert.equal(half.every, 182); assert.equal(half.due, d + 182); }
      }
    }
  }
  assert.ok(seen.weekly.length >= 4);
  for (let i = 1; i < seen.weekly.length; i++) assert.ok(Math.abs(seen.weekly[i] - seen.weekly[i - 1] - 7) <= 1);
  const span = seen.weekly.at(-1) - seen.weekly[0];
  assert.ok(Math.abs(span - 7 * (seen.weekly.length - 1)) <= 2, `weekly cadence drifted: span ${span} over ${seen.weekly.length} showings`);
  assert.equal(weekly.every, 7); assert.equal(half.every, 182);
  assert.equal(half.due, seen.half[0] + 182);
});
test('a Sunday chore can move to Monday, but not jump to a distant light day', () => {
  const s = kitchen(2), Sun = T + 6;
  for (let d = T; d < Sun; d++) finishOpen(s, d);
  const dueSunday = s.tasks.filter((t) => t.fix == null).slice(0, 4);
  dueSunday.forEach((t) => { t.due = Sun; t.pin = null; });
  s.day.date = null; startDay(s, Sun);
  const week = plan(s, Sun);
  assert.ok(week[0].length <= 2 && week[1].length <= 2);
  assert.ok(dueSunday.some((t) => week[0].includes(t.id)));
  assert.ok(dueSunday.some((t) => week[1].includes(t.id)));
  assert.ok(dueSunday.every((t) => !week[3].includes(t.id)));
  assert.ok(dueSunday.every((t) => t.due === Sun || t.due === Sun + 1));
});
test('a chore stays on its due date when that day is not overloaded', () => {
  const s = kitchen();
  const sink = s.tasks.find((t) => t.name === 'Clean the sink' && t.room === s.rooms[0].id);
  const due = sink.due;
  assert.ok(due >= T && due < T + 7);
  assert.ok(plan(s, T)[due - T].includes(sink.id));
});
test('trash stays on its weekday and a postponed chore still leads the next day', () => {
  const s = home(), trash = s.tasks.find((t) => t.fix != null), id = s.day.slots[0].id;
  assert.equal(weekday(T + 1), trash.fix);
  assert.ok(plan(s, T)[1].includes(trash.id));
  apply(s, { type: 'later', id }, T);
  assert.equal(plan(s, T)[1][0], id);
  for (let i = 0; i < 5; i++) apply(s, { type: 'addTask', name: 'Spread extra ' + i, every: 14 }, T);
  assert.ok(plan(s, T)[1].includes(trash.id));
  assert.equal(plan(s, T)[1][0], id);
  assert.ok(plan(s, T).every((d) => d.length <= 4));
});

const clusterWeek = (s, counts, today = T) => {
  const flex = s.tasks.filter((t) => t.fix == null);
  flex.forEach((t) => { t.pin = null; t.due = today + 20; t.pushed = 0; });
  const placed = [];
  let i = 0;
  counts.forEach((n, d) => { for (let k = 0; k < n && i < flex.length; k++) { flex[i].due = today + d; placed.push(flex[i]); i++; } });
  return placed;
};
const weekLoads = (s, today = T) => plan(s, today).map((d) => d.length);
const weekGap = (loads) => Math.max(...loads) - Math.min(...loads);

test('a large cluster below the daily limit spreads across the week and stays close to due dates', () => {
  const s = home(4), placed = clusterWeek(s, [3, 3, 3, 3]);
  const originals = placed.map((t) => ({ id: t.id, due: t.due, every: t.every }));
  s.day.date = null; startDay(s, T);
  const loads = weekLoads(s);
  assert.ok(loads.every((n) => n <= 4));
  assert.ok(loads.every((n) => n < 4), `a day hit the hard limit: ${loads}`);
  assert.ok(weekGap(loads) <= 2, `week stayed uneven: ${loads}`);
  assert.ok(loads.filter((n) => n > 0).length >= 6, `chores stayed bunched: ${loads}`);
  originals.forEach(({ id, due, every }) => {
    const t = s.tasks.find((x) => x.id === id);
    assert.equal(t.every, every);
    assert.ok(t.due >= due, `${t.name} moved before its due date`);
    assert.ok(t.due - due <= 3, `${t.name} jumped ${t.due - due} days`);
  });
});
test('days under the hard limit still even out when several chores share the same due dates', () => {
  const s = home(4), placed = clusterWeek(s, [3, 3, 2]);
  s.day.date = null; startDay(s, T);
  const loads = weekLoads(s);
  assert.deepEqual(loads.map((n) => n <= 4), Array(7).fill(true));
  assert.ok(loads[0] < 4 && loads[1] < 4 && loads[2] < 4);
  assert.ok(weekGap(loads) <= 2, `week stayed uneven: ${loads}`);
  assert.ok(placed.every((t) => t.due >= T && t.due < T + 7));
  assert.ok(placed.some((t) => t.due >= T + 3), 'cluster never left the first three days');
});
test('an already even week keeps each chore on its due date', () => {
  const s = home(4), placed = clusterWeek(s, [3, 2, 2, 2, 2, 2, 2]);
  const dues = placed.map((t) => t.due);
  s.day.date = null; startDay(s, T);
  assert.deepEqual(placed.map((t) => t.due), dues);
  assert.ok(weekGap(weekLoads(s)) <= 2);
});
test('balancing a cluster keeps trash, a postponed chore, postpone counts and undo', () => {
  const s = home(4), placed = clusterWeek(s, [3, 3, 3, 3]);
  const trash = s.tasks.find((t) => t.fix != null);
  const pinned = placed[0];
  pinned.pin = T + 1; pinned.pushed = 2;
  s.day.date = null; startDay(s, T);
  assert.equal(trash.fix, 2); assert.ok(plan(s, T)[1].includes(trash.id));
  assert.equal(pinned.pin, T + 1); assert.equal(pinned.pushed, 2);
  assert.equal(plan(s, T)[1][0], pinned.id);
  const open = s.day.slots.find((x) => x.status === 'open');
  apply(s, { type: 'later', id: open.id }, T);
  assert.equal(s.tasks.find((t) => t.id === open.id).pushed, 1);
  apply(s, { type: 'undo' }, T);
  assert.equal(s.tasks.find((t) => t.id === open.id).pushed, 0);
  assert.equal(s.day.slots.find((x) => x.id === open.id).status, 'open');
  assert.equal(pinned.pushed, 2); assert.equal(trash.fix, 2);
});
test('lowering the daily limit rebalances a cluster without breaking recurrence', () => {
  const s = home(4), placed = clusterWeek(s, [3, 3, 3, 3]);
  s.day.date = null; startDay(s, T);
  const every = placed.map((t) => t.every);
  apply(s, { type: 'settings', max: 3 }, T);
  assert.ok(plan(s, T).every((d) => d.length <= 3));
  assert.deepEqual(placed.map((t) => t.every), every);
});
test('undo after finishing a chore restores the balanced week', () => {
  const s = home(4); clusterWeek(s, [3, 3, 3, 3]);
  s.day.date = null; startDay(s, T);
  const dues = s.tasks.map((t) => t.due), id = s.day.slots.find((x) => x.status === 'open').id;
  apply(s, { type: 'done', id }, T);
  apply(s, { type: 'undo' }, T);
  assert.deepEqual(s.tasks.map((t) => t.due), dues);
  assert.equal(s.day.slots.find((x) => x.id === id).status, 'open');
});

// A synthetic JPEG: start marker, a frame header with the size, padding, end marker. No real photos.
const jpeg = (w = 2560, h = 1920, pad = 64) => Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]),
  Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]),
  crypto.randomBytes(pad), Buffer.from([0xff, 0xd9])
]);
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
  const p = (await (await up(jpeg())).json()).photos[0];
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
  assert.equal((await fetch(url + '/tasks.js')).status, 200);
  const tasksJs = await (await fetch(url + '/tasks.js')).text();
  assert.match(tasksJs, /Changes save as soon as you make them/);
  assert.doesNotMatch(tasksJs, />Save</);
  assert.match(tasksJs, /Add task/);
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
  assert.equal(phone.tasks.find((task) => task.id === second).pushed, 1);
  assert.equal((await post(url + '/api/action', { type: 'undo' })).status, 400);
  const stale = await post(url + '/api/action', { type: 'undo', version: ipad.version });
  assert.equal(stale.status, 400);
  const kept = await (await fetch(url + '/api/state')).json();
  assert.equal(kept.day.slots.find((slot) => slot.id === first).status, 'done');
  assert.equal(kept.day.slots.find((slot) => slot.id === second).status, 'later');
  assert.equal(kept.tasks.find((task) => task.id === second).pushed, 1);
  const undone = await (await post(url + '/api/action', { type: 'undo', version: phone.version })).json();
  assert.equal(undone.day.slots.find((slot) => slot.id === second).status, 'open');
  assert.equal(undone.day.slots.find((slot) => slot.id === first).status, 'done');
  assert.equal(undone.tasks.find((task) => task.id === second).pushed, 0);
  srv.closeAllConnections(); srv.close();
});
test('the server keeps postpone counts and the priority setting', async () => {
  let now = new Date('2026-12-21T20:00:00Z');
  const { srv, dataDir, url } = await boot({ clock: () => now });
  const setup = await (await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' })).json();
  assert.equal(setup.settings.priority, true);
  const id = setup.day.slots[0].id;
  const first = await (await post(url + '/api/action', { type: 'later', id })).json();
  assert.equal(first.tasks.find((task) => task.id === id).pushed, 1);
  now = new Date('2026-12-22T20:00:00Z');
  const day2 = await (await fetch(url + '/api/state')).json();
  assert.equal(day2.tasks.find((task) => task.id === id).pushed, 1);
  const second = await (await post(url + '/api/action', { type: 'later', id })).json();
  assert.equal(second.tasks.find((task) => task.id === id).pushed, 2);
  now = new Date('2026-12-23T20:00:00Z');
  await fetch(url + '/api/state');
  const third = await (await post(url + '/api/action', { type: 'later', id })).json();
  assert.equal(third.tasks.find((task) => task.id === id).pushed, 3);
  const off = await (await post(url + '/api/action', { type: 'settings', priority: false })).json();
  assert.equal(off.settings.priority, false);
  await new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
  const again = createApp({ dataDir, clock: () => now }); await new Promise((r) => again.listen(0, '127.0.0.1', r));
  const kept = await (await fetch(`http://127.0.0.1:${again.address().port}/api/state`)).json();
  assert.equal(kept.tasks.find((task) => task.id === id).pushed, 3);
  assert.equal(kept.settings.priority, false);
  again.closeAllConnections(); again.close();
});
test('older saved homes without postpone counts or priority still load', async () => {
  const { srv, dataDir, url } = await boot({});
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  await new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
  const file = path.join(dataDir, 'home.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.tasks.forEach((task) => { delete task.pushed; });
  delete saved.settings.priority;
  fs.writeFileSync(file, JSON.stringify(saved));
  const again = createApp({ dataDir }); await new Promise((r) => again.listen(0, '127.0.0.1', r));
  const kept = await (await fetch(`http://127.0.0.1:${again.address().port}/api/state`)).json();
  assert.ok(kept.tasks.every((task) => task.pushed === 0));
  assert.equal(kept.settings.priority, true);
  again.closeAllConnections(); again.close();
});
test('a new day shows up in state', async () => {
  let now = new Date('2026-12-21T20:00:00Z');
  const { srv, url } = await boot({ clock: () => now });
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  const before = await (await fetch(url + '/api/state')).json();
  const done = await (await post(url + '/api/action', { type: 'done', id: before.day.slots[0].id })).json();
  assert.equal(before.volatile, false); assert.equal(done.canUndo, true);
  now = new Date('2026-12-22T20:00:00Z');
  const after = await (await fetch(url + '/api/state')).json();
  assert.equal(after.today, before.today + 1); assert.equal(after.canUndo, false);
  assert.equal((await post(url + '/api/action', { type: 'undo', version: done.version })).status, 400);
  srv.closeAllConnections(); srv.close();
});
test('settings save as soon as they change and survive a restart', async () => {
  const { srv, dataDir, url } = await boot({});
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  const limited = await (await post(url + '/api/action', { type: 'settings', max: 6 })).json();
  assert.equal(limited.settings.max, 6);
  const trash = await (await post(url + '/api/action', { type: 'settings', trash: 5 })).json();
  assert.equal(trash.settings.trash, 5);
  const priority = await (await post(url + '/api/action', { type: 'settings', priority: false })).json();
  assert.equal(priority.settings.priority, false);
  await new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
  const again = createApp({ dataDir }); await new Promise((r) => again.listen(0, '127.0.0.1', r));
  const kept = await (await fetch(`http://127.0.0.1:${again.address().port}/api/state`)).json();
  assert.equal(kept.settings.max, 6);
  assert.equal(kept.settings.trash, 5);
  assert.equal(kept.settings.priority, false);
  again.closeAllConnections(); again.close();
});
test('the server adds, edits and removes tasks and rooms, and keeps the daily limit at 12', async () => {
  const { srv, url } = await boot({});
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  const added = await (await post(url + '/api/action', { type: 'addTask', name: 'Wipe the shelves', every: 30, room: 0 })).json();
  const task = added.tasks.find((item) => item.name === 'Wipe the shelves');
  assert.ok(task); assert.equal(typeof added.result.firstUp, 'number');
  const edited = await (await post(url + '/api/action', { type: 'editTask', id: task.id, name: 'Wipe the bookcase', room: added.rooms[0].id, who: null, min: task.min, every: 60 })).json();
  assert.equal(edited.tasks.find((item) => item.id === task.id).name, 'Wipe the bookcase');
  const roomed = await (await post(url + '/api/action', { type: 'saveRoom', room: { name: 'Office', type: 'common', floor: 'hard' } })).json();
  const office = roomed.rooms.find((room) => room.name === 'Office');
  assert.ok(office);
  const limited = await (await post(url + '/api/action', { type: 'settings', max: 12 })).json();
  assert.equal(limited.settings.max, 12);
  assert.equal((await post(url + '/api/action', { type: 'settings', max: 13 })).status, 400);
  const gone = await (await post(url + '/api/action', { type: 'removeTask', id: task.id })).json();
  assert.ok(!gone.tasks.some((item) => item.id === task.id));
  const removed = await (await post(url + '/api/action', { type: 'removeRoom', id: office.id })).json();
  assert.ok(!removed.rooms.some((room) => room.id === office.id));
  srv.closeAllConnections(); srv.close();
});

const snapshotNames = (dir) => fs.readdirSync(path.join(dir, 'snapshots')).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort();

test('saves are flushed atomic replacements of home.json', async () => {
  const { srv, dataDir, url } = await boot({});
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'home.json'), 'utf8'));
  assert.equal(saved.rooms.length, 5);
  assert.equal(fs.readdirSync(dataDir).some((name) => name.endsWith('.tmp')), false);
  assert.equal(snapshotNames(dataDir).length, 1);
  srv.closeAllConnections(); srv.close();
});
test('daily snapshots keep the last 30 days', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  let t = Date.parse('2026-01-01T12:00:00Z');
  const store = createStore(dir, { now: () => t });
  for (let i = 0; i < 31; i++) {
    t = Date.parse('2026-01-01T12:00:00Z') + i * 864e5;
    store.save({ ...emptyState(), ready: true, nextId: i + 2 });
  }
  const names = snapshotNames(dir);
  assert.equal(names.length, 30);
  assert.equal(names[0], '2026-01-02.json');
  assert.equal(names.at(-1), '2026-01-31.json');
});
test('a damaged home.json is kept and restored from the newest good snapshot', async () => {
  const { srv, dataDir, url } = await boot({});
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  await new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
  fs.writeFileSync(path.join(dataDir, 'home.json'), '{not json');
  fs.writeFileSync(path.join(dataDir, 'snapshots', '2026-01-01.json'), '{also bad');
  const again = createApp({ dataDir }); await new Promise((r) => again.listen(0, '127.0.0.1', r));
  const kept = await (await fetch(`http://127.0.0.1:${again.address().port}/api/state`)).json();
  assert.equal(kept.rooms.length, 5);
  assert.ok(fs.readdirSync(dataDir).some((name) => name.startsWith('home.corrupt-')));
  again.closeAllConnections(); again.close();
});
test('a missing home.json loads the newest snapshot', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  const store = createStore(dir);
  store.save({ ...emptyState(), ready: true, nextId: 9, rooms: [{ id: 1, name: 'Kitchen' }] });
  fs.rmSync(path.join(dir, 'home.json'));
  const again = createStore(dir);
  assert.equal(again.getState().nextId, 9);
  assert.equal(again.getState().rooms[0].name, 'Kitchen');
});
test('local development stores data without a volume', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-root-'));
  const opened = openStore({}, root);
  assert.ok(opened.store);
  assert.equal(opened.store.info().path, path.join(root, 'data'));
  const custom = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-custom-'));
  const fromEnv = openStore({ DATA_DIR: custom }, root);
  assert.equal(fromEnv.store.info().path, custom);
});
test('on Railway without a volume, the API returns 503 and writes nothing', async () => {
  const unused = path.join(os.tmpdir(), 'hcd-missing-volume-' + crypto.randomUUID());
  const opened = openStore({ RAILWAY_ENVIRONMENT: 'production', RAILWAY_PROJECT_ID: 'proj' }, unused);
  assert.equal(opened.store, null);
  assert.match(opened.error, /volume/i);
  const srv = createApp({ production: true, passcode: 'test-code', storageError: opened.error });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  assert.equal((await fetch(url + '/health')).status, 200);
  const health = await (await fetch(url + '/health')).json();
  assert.equal(health.storage.ok, false);
  assert.equal((await fetch(url + '/')).status, 200);
  assert.equal((await fetch(url + '/api/state')).status, 503);
  assert.equal((await post(url + '/api/login', { code: 'test-code' })).status, 503);
  assert.equal((await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2 })).status, 503);
  assert.equal(fs.existsSync(unused), false);
  srv.closeAllConnections(); srv.close();
});
test('a Railway volume path is used when it is attached', () => {
  const volume = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-vol-'));
  const opened = openStore({ RAILWAY_ENVIRONMENT: 'production', RAILWAY_VOLUME_MOUNT_PATH: volume }, path.join(os.tmpdir(), 'hcd-unused-root'));
  assert.ok(opened.store);
  assert.equal(opened.store.info().path, volume);
  assert.equal(opened.store.info().volume, true);
});

test('one photo a day, and none repeats until every photo has had a turn', () => {
  const s = home(), ids = ['a', 'b', 'c', 'd', 'e'];
  assert.equal(s.photo, null);
  addPhoto(s, 'a', T); assert.equal(s.photo.id, 'a');
  for (const id of ids.slice(1)) addPhoto(s, id, T);
  assert.equal(s.photo.id, 'a', 'adding photos keeps today\'s');
  const shown = [s.photo.id];
  for (let d = T + 1; d < T + 5; d++) { startDay(s, d); shown.push(s.photo.id); }
  assert.deepEqual([...shown].sort(), ids);
  startDay(s, T + 5); assert.notEqual(s.photo.id, shown[4], 'a new round does not repeat yesterday');
  const today = s.photo.id; removePhoto(s, today, T + 5);
  assert.ok(s.photo && s.photo.id !== today && s.photos.length === 4);
  for (const id of [...s.photos]) removePhoto(s, id, T + 5);
  assert.equal(s.photo, null); assert.deepEqual(s.photoSeen, []);
});
test('the photo list has a ceiling', () => {
  const s = home();
  for (let i = 0; i < MAX_PHOTOS; i++) addPhoto(s, `p${i}`, T);
  assert.throws(() => addPhoto(s, 'one-more', T), /up to 31 photos/);
  assert.equal(pickPhoto(s, T), s.photo.id);
});
test('photo files are checked for format before saving', () => {
  assert.deepEqual(checkPhoto(jpeg(4032, 3024)), { width: 4032, height: 3024 });
  const box = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftyp' + brand), Buffer.alloc(24)]);
  assert.throws(() => checkPhoto(box('heic')), /HEIC/);
  assert.throws(() => checkPhoto(box('qt  ')), /video/);
  assert.throws(() => checkPhoto(Buffer.from('\x89PNG\r\n\x1a\n0000000000', 'latin1')), /JPEG/);
  assert.throws(() => checkPhoto(Buffer.from('hello, not a photo')), /isn't a photo/);
  assert.throws(() => checkPhoto(jpeg().subarray(0, 24)), /damaged or incomplete/);
  assert.throws(() => checkPhoto(Buffer.alloc(0)), /empty/);
});
test('photos upload to the data volume, show, survive a restart, and can be removed', async () => {
  let now = new Date('2026-12-21T20:00:00Z');
  const { srv, dataDir, url } = await boot({ passcode: 'test-code', clock: () => now });
  const h = { cookie: (await post(url + '/api/login', { code: 'test-code' })).headers.get('set-cookie').split(';')[0] };
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' }, h);
  const up = (b) => fetch(url + '/api/photos', { method: 'POST', headers: { ...h, 'Content-Type': 'image/jpeg' }, body: b });
  assert.equal((await fetch(url + '/api/photos', { method: 'POST', body: jpeg() })).status, 401);
  const files = Array.from({ length: 20 }, (_, i) => jpeg(i % 2 ? 1920 : 2560, i % 2 ? 2560 : 1920, 2000 + i));
  let last;
  for (const f of files) { const r = await up(f); assert.equal(r.status, 200); last = await r.json(); }
  assert.equal(last.photos.length, 20); assert.ok(last.photos.includes(last.photo.id));
  assert.deepEqual([last.result.width, last.result.height], [1920, 2560]);
  const onDisk = fs.readdirSync(path.join(dataDir, 'photos')).filter((n) => n.endsWith('.jpg'));
  assert.equal(onDisk.length, 20);
  const got = await fetch(`${url}/photos/${last.photos[3]}`, { headers: h });
  assert.equal(got.headers.get('content-type'), 'image/jpeg');
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(files[3]));
  assert.equal((await fetch(`${url}/photos/${last.photos[3]}`)).status, 401);
  // Failures leave nothing behind.
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(40)]);
  const bad = await up(heic); assert.equal(bad.status, 400); assert.match((await bad.json()).error, /HEIC/);
  const big = await up(Buffer.concat([jpeg(), Buffer.alloc(11 * 1048576)])); assert.equal(big.status, 413); assert.match((await big.json()).error, /too big/);
  assert.equal(fs.readdirSync(path.join(dataDir, 'photos')).length, 20);
  // A new day brings a different photo.
  const first = last.photo.id; now = new Date('2026-12-22T20:00:00Z');
  const next = await (await fetch(url + '/api/state', { headers: h })).json();
  assert.notEqual(next.photo.id, first);
  await new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
  const again = createApp({ dataDir, passcode: 'test-code', clock: () => now }); await new Promise((r) => again.listen(0, '127.0.0.1', r));
  const u2 = `http://127.0.0.1:${again.address().port}`;
  const kept = await (await fetch(u2 + '/api/state', { headers: h })).json();
  assert.equal(kept.photos.length, 20); assert.equal(kept.photo.id, next.photo.id);
  assert.equal((await fetch(`${u2}/photos/${kept.photo.id}`, { headers: h })).status, 200);
  const gone = await (await fetch(`${u2}/api/photos/${kept.photo.id}`, { method: 'DELETE', headers: h })).json();
  assert.equal(gone.photos.length, 19); assert.notEqual(gone.photo.id, kept.photo.id);
  assert.equal(fs.existsSync(path.join(dataDir, 'photos', kept.photo.id + '.jpg')), false);
  assert.equal((await fetch(`${u2}/photos/${kept.photo.id}`, { headers: h })).status, 404);
  again.closeAllConnections(); again.close();
});
test('photo storage has a total limit, and half-written photos are cleared on start', async () => {
  const { srv, dataDir, url } = await boot({ photoTotalBytes: 5000 });
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  const up = (b) => fetch(url + '/api/photos', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: b });
  assert.equal((await up(jpeg(2560, 1920, 3000))).status, 200);
  const full = await up(jpeg(2560, 1920, 3000)); assert.equal(full.status, 400); assert.match((await full.json()).error, /storage is full/);
  srv.closeAllConnections(); srv.close();
  fs.writeFileSync(path.join(dataDir, 'photos', 'abc.jpg.tmp'), 'half');
  const again = createApp({ dataDir }); assert.equal(fs.existsSync(path.join(dataDir, 'photos', 'abc.jpg.tmp')), false); again.close();
});

test('another setup cannot replace an existing home', () => {
  const s = home(), before = structuredClone(s);
  assert.throws(() => apply(s, { type: 'setup', rooms: ROOMS, max: 1, trash: 1 }, T), /already set up/);
  assert.deepEqual(s, before);
});

test('adding to a full week does not promise a card today', () => {
  const s = home(1);
  assert.ok(plan(s, T).every((day) => day.length === 1));
  const result = apply(s, { type: 'addTask', name: 'Extra', every: 7 }, T);
  assert.equal(result.firstUp, 7);
  assert.equal(s.tasks.at(-1).due, T + 7);
});

test('custom chore with a starter name survives a room change', () => {
  const s = kitchen(), room = s.rooms[0].id;
  apply(s, { type: 'addTask', name: s.tasks[0].name, room, every: 30 }, T);
  const id = s.tasks.at(-1).id;
  apply(s, { type: 'saveRoom', room: { id: room, name: 'Test', type: 'bedroom' } }, T);
  assert.ok(s.tasks.some((task) => task.id === id));
});

test('Railway ignores a local override without a volume', () => {
  const dir = path.join(os.tmpdir(), crypto.randomUUID());
  assert.equal(openStore({ RAILWAY_PROJECT_ID: 'test', DATA_DIR: dir }).store, null);
  assert.equal(fs.existsSync(dir), false);
});

test('unrecoverable damage cannot silently reopen setup on restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  fs.writeFileSync(path.join(dir, 'home.json'), '{');
  for (let i = 0; i < 2; i++) assert.throws(() => createStore(dir), /No readable home/);
});

test('JPEG cut off after its frame header is refused', () => {
  assert.throws(() => checkPhoto(jpeg().subarray(0, -2)), /incomplete/);
});

test('failed storage writes leave the home and photos intact and allow retry', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  const store = createStore(dir);
  store.save(home());
  const { srv, url } = await boot({ store, clock: () => new Date(T * 864e5 + 432e5) });
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const state = async () => (await fetch(url + '/api/state')).json();
  const before = await state(), id = before.day.slots[0].id;
  const save = store.save;
  store.save = () => { throw Object.assign(new Error(), { code: 'ENOSPC' }); };
  assert.equal((await post(url + '/api/action', { type: 'done', id })).status, 503);
  assert.equal((await fetch(url + '/api/photos', { method: 'POST', body: jpeg() })).status, 503);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'photos')), []);
  assert.deepEqual(await state(), before);
  store.save = save;
  const result = await (await post(url + '/api/action', { type: 'done', id })).json();
  assert.equal(result.day.slots[0].status, 'done');
  assert.equal((await post(url + '/api/action', { type: 'later', id })).status, 400);
  assert.equal((await state()).version, result.version);
  assert.equal(createStore(dir).getState().day.slots[0].status, 'done');
});

test('photo deletion preserves the file on save failure and reports failed cleanup separately', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  const store = createStore(dir);
  store.save(home());
  const { srv, url } = await boot({ store });
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const upload = await fetch(url + '/api/photos', { method: 'POST', body: jpeg() });
  const { result: { id } } = await upload.json();
  const file = path.join(dir, 'photos', id + '.jpg');
  const remove = () => fetch(url + '/api/photos/' + id, { method: 'DELETE' });
  const save = store.save;
  store.save = () => { throw Object.assign(new Error(), { code: 'EROFS' }); };
  assert.equal((await remove()).status, 503);
  assert.ok(fs.existsSync(file));
  assert.deepEqual(store.getState().photos, [id]);
  store.save = save;
  fs.renameSync(file, file + '.copy');
  fs.mkdirSync(file);
  const result = await (await remove()).json();
  assert.match(result.warning, /still on the storage volume/);
  assert.deepEqual(result.photos, []);
});

test('explicit hardwood and mixed floors keep legacy choices and schedules intact', () => {
  assert.equal(new Map(FLOORS).get('rug'), 'Rug');
  for (const type of ['bedroom', 'common', 'kitchen', 'bathroom']) {
    const list = floor => choresFor({ type, floor }).map(t => [t.name, t.every]);
    assert.deepEqual(list('hard'), list('hardwood'));
    assert.deepEqual(list('rug'), list('hardwood-rug'));
    assert.ok(list('hardwood-rug').some(([name, days]) => name === 'Vacuum the rug' && days === 7));
    assert.ok(list('hardwood-rug').some(([name]) => name.includes('floor')));
    assert.ok(!list('none').some(([name]) => /rug|floor|sweep|carpet/.test(name)));
  }
  const s = home(), room = s.rooms[1], before = structuredClone(s.tasks);
  assert.equal(room.floor, 'rug');
  apply(s, { type: 'saveRoom', room: { ...room, floor: 'hardwood-rug' } }, T);
  assert.deepEqual(s.tasks, before);
  assert.equal(room.floor, 'hardwood-rug');
});

test('card titles say which room, read naturally, and never rename the saved chore', () => {
  const s = emptyState();
  apply(s, { type: 'setup', rooms: ['Master Bedroom', 'Nursery'].map(name =>
    ({ name, type: 'bedroom', floor: 'hardwood-rug', basket: true })), max: 4, trash: 1 }, T);
  const laundry = s.tasks.filter(t => t.name === 'Do the laundry');
  assert.deepEqual(laundry.map(t => choreTitle(s, t)), ['Do the laundry in the master bedroom', 'Do the laundry in the nursery']);
  apply(s, { type: 'saveRoom', room: { ...s.rooms[1], name: 'Room B' } }, T);
  assert.equal(choreTitle(s, laundry[1]), 'Do the laundry in Room B');
  assert.equal(laundry[1].name, 'Do the laundry');
  assert.equal(choreTitle(s, { ...laundry[1], name: 'Wash towels' }), 'Wash towels in Room B');
  assert.equal(choreTitle(s, { ...laundry[1], room: 0 }), 'Do the laundry');
  assert.equal(choreTitle(s, s.tasks.find(t => t.name === 'Take out the trash')), 'Take out the trash');
  assert.equal(choreTitle(s, { ...laundry[1], name: 'Tidy room b toys' }), 'Tidy room b toys');
});

test('room names read naturally in titles', () => {
  const cases = [['Kitchen', 'in the kitchen'], ['Living room', 'in the living room'], ['Piano room', 'in the piano room'],
    ['Kids bedroom', 'in the kids bedroom'], ['TV room', 'in the TV room'], ['Primary Bedroom', 'in the primary bedroom'],
    ['Bedroom 2', 'in Bedroom 2'], ['Room B', 'in Room B'], ["Emma's room", "in Emma's room"], ['Emma', 'in Emma'],
    ['The den', 'in The den'], ['  Office  ', 'in the office']];
  for (const [name, phrase] of cases) assert.equal(inRoom(name), phrase, name);
});

test('new homes omit retired defaults while saved chores and custom frequencies survive', () => {
  const names = ['Test the smoke alarms', 'Clean the gutters', 'Clean the dryer vent', 'Degrease the range hood'];
  const s = kitchen();
  assert.ok(!s.tasks.some(t => names.includes(t.name)));
  for (const name of names) s.tasks.push({ ...s.tasks[0], id: s.nextId++, name, every: 91, room: name.includes('hood') ? s.rooms[0].id : 0 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  createStore(dir).save(s);
  const saved = createStore(dir).getState();
  assert.deepEqual(saved.tasks, s.tasks);
  apply(saved, { type: 'saveRoom', room: { ...saved.rooms[0], floor: 'hardwood-rug' } }, T);
  assert.deepEqual(saved.tasks.filter(t => names.includes(t.name)).map(t => t.every), [91, 91, 91, 91]);
});

test('finishing from tomorrow clears the pin, respects today, and supports Undo', () => {
  const s = home(), id = s.day.slots[0].id;
  apply(s, { type: 'later', id }, T);
  const postponed = structuredClone(s.tasks);
  const done = { type: 'done', fromLater: true, id, day: T };
  assert.throws(() => apply(s, { ...done, day: T - 1 }, T), /changed/);
  apply(s, done, T);
  const t = s.tasks.find(t => t.id === id);
  assert.equal(t.last, T);
  assert.equal(t.due, T + t.every);
  assert.equal(t.pin, null);
  assert.equal(t.pushed, 0);
  assert.ok(!plan(s, T)[1].includes(id));
  assert.throws(() => apply(s, done, T), /changed/);
  apply(s, { type: 'undo' }, T);
  assert.deepEqual(s.tasks, postponed);
  assert.equal(s.day.slots[0].status, 'later');
  startDay(s, T + 1);
  assert.equal(s.day.slots[0].status, 'open');
  assert.throws(() => apply(s, done, T + 1), /changed/);
});

test('31 photos shuffle through two complete rounds and hold the same pick after restarts', () => {
  assert.equal(MAX_PHOTOS, 31);
  let s = home();
  for (let i = 0; i < 31; i++) addPhoto(s, 'image-' + i, T);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  const seen = [];
  for (let d = T; d < T + 62; d++) {
    startDay(s, d);
    seen.push(s.photo.id);
    if (d % 7 === 0) {
      createStore(dir).save(s);
      s = createStore(dir).getState();
    }
    assert.equal(pickPhoto(s, d), seen.at(-1));
  }
  for (const round of [seen.slice(0, 31), seen.slice(31)]) {
    assert.deepEqual(new Set(round), new Set(s.photos));
    assert.notDeepEqual(round, s.photos);
  }
  assert.notEqual(seen[30], seen[31]);
});

for (const n of [31, 35]) test('safe swap with ' + n + ' photos, including rollback and stale retries', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  const store = createStore(dir), s = home(), original = jpeg(), replacement = jpeg(1234, 1024);
  const files = path.join(dir, 'photos');
  fs.mkdirSync(files);
  s.photos = Array.from({ length: n }, () => crypto.randomUUID());
  for (const id of s.photos) fs.writeFileSync(path.join(files, id + '.jpg'), original);
  const first = pickPhoto(s, T);
  store.save(s);
  const { srv, url } = await boot({ store, clock: () => new Date(T * 864e5 + 432e5), photoTotalBytes: n * original.length });
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const swap = body => fetch(url + '/api/photos/' + first, { method: 'PUT', body });
  const originalFile = path.join(files, first + '.jpg');
  assert.equal((await fetch(url + '/api/photos', { method: 'POST', body: original })).status, 400);
  assert.equal((await swap(Buffer.from('bad'))).status, 400);
  assert.equal((await swap(jpeg(200, 150, 2000))).status, 400);
  const save = store.save;
  store.save = () => { throw Object.assign(new Error(), { code: 'ENOSPC' }); };
  assert.equal((await swap(replacement)).status, 503);
  assert.deepEqual(fs.readFileSync(originalFile), original);
  assert.equal(fs.readdirSync(files).length, n);
  assert.deepEqual(createStore(dir).getState().photos, s.photos);
  store.save = next => { assert.ok(fs.existsSync(originalFile)); save(next); };
  const response = await swap(replacement);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.photos.length, n);
  assert.equal(result.photo.id, result.result.id);
  assert.ok(!result.photoSeen.includes(first));
  assert.ok(!fs.existsSync(originalFile));
  assert.equal((await swap(replacement)).status, 400);
  assert.equal(fs.readdirSync(files).length, n);
  assert.deepEqual(fs.readFileSync(path.join(files, result.result.id + '.jpg')), replacement);
  assert.deepEqual(createStore(dir).getState().photos, result.photos);
});

test('checklist items stay until checked off, and never touch chores or Undo', () => {
  const s = home();
  startDay(s, T);
  const slots = structuredClone(s.day.slots), tasks = structuredClone(s.tasks);
  const id = s.day.slots[0].id;
  apply(s, { type: 'done', id }, T);
  const { id: first } = apply(s, { type: 'addNote', text: '  Clear out   the dryer ' }, T);
  const { id: second } = apply(s, { type: 'addNote', text: 'x'.repeat(300) }, T);
  assert.deepEqual(s.notes.map((n) => n.text), ['Clear out the dryer', 'x'.repeat(100)]);
  assert.ok(s.undo, 'chore Undo survives adding a reminder');
  apply(s, { type: 'undo' }, T);
  assert.deepEqual(s.day.slots, slots); assert.deepEqual(s.tasks.map((t) => t.due), tasks.map((t) => t.due));
  assert.equal(s.notes.length, 2, 'chore Undo leaves the checklist alone');
  for (let d = T + 1; d < T + 4; d++) startDay(s, d);
  assert.deepEqual(s.notes.map((n) => n.id), [first, second], 'reminders carry past the end of the day');
  apply(s, { type: 'checkNote', id: first }, T + 3);
  apply(s, { type: 'checkNote', id: first }, T + 3);
  assert.deepEqual(s.notes.map((n) => n.id), [second]);
  for (const text of ['', '   ', null, 5]) assert.throws(() => apply(s, { type: 'addNote', text }, T + 3), /reminder/);
  while (s.notes.length < 50) apply(s, { type: 'addNote', text: 'more' }, T + 3);
  assert.throws(() => apply(s, { type: 'addNote', text: 'one too many' }, T + 3), /up to 50/);
});

test('the server keeps checklist items across restarts and serves older homes an empty list', async () => {
  const { srv, dataDir, url } = await boot({});
  const ready = await (await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' })).json();
  assert.deepEqual(ready.notes, []);
  const added = await (await post(url + '/api/action', { type: 'addNote', text: '<b>Dryer</b>' })).json();
  assert.deepEqual(added.notes, [{ id: added.result.id, text: '<b>Dryer</b>' }]);
  assert.equal((await post(url + '/api/action', { type: 'addNote', text: ' ' })).status, 400);
  await new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
  const file = path.join(dataDir, 'home.json');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).notes.length, 1);
  const again = createApp({ dataDir }); await new Promise((r) => again.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${again.address().port}`;
  const kept = await (await fetch(base + '/api/state')).json();
  assert.equal(kept.notes[0].text, '<b>Dryer</b>');
  const gone = await (await post(base + '/api/action', { type: 'checkNote', id: added.result.id })).json();
  assert.deepEqual(gone.notes, []);
  again.closeAllConnections(); again.close();
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete saved.notes;
  fs.writeFileSync(file, JSON.stringify(saved));
  const old = createApp({ dataDir }); await new Promise((r) => old.listen(0, '127.0.0.1', r));
  assert.deepEqual((await (await fetch(`http://127.0.0.1:${old.address().port}/api/state`)).json()).notes, []);
  assert.equal((await post(`http://127.0.0.1:${old.address().port}/api/action`, { type: 'addNote', text: 'Works on an old home' })).status, 200);
  old.closeAllConnections(); old.close();
});

test('a checklist change does not cancel chore Undo, but a chore change still does', async () => {
  const { srv, url } = await boot({});
  const ready = await (await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' })).json();
  const [a, b] = ready.day.slots.map((x) => x.id);
  const done = await (await post(url + '/api/action', { type: 'done', id: a })).json();
  const noted = await (await post(url + '/api/action', { type: 'addNote', text: 'Clear out the dryer' })).json();
  assert.ok(noted.version > done.version); assert.equal(noted.choreVersion, done.choreVersion);
  const undone = await (await post(url + '/api/action', { type: 'undo', version: done.choreVersion })).json();
  assert.equal(undone.day.slots.find((x) => x.id === a).status, 'open');
  assert.equal(undone.notes.length, 1);
  const again = await (await post(url + '/api/action', { type: 'done', id: a })).json();
  await post(url + '/api/action', { type: 'later', id: b });
  assert.equal((await post(url + '/api/action', { type: 'undo', version: again.choreVersion })).status, 400);
  srv.closeAllConnections(); srv.close();
});

test('sharing: chores can be assigned, and removing a person hands their chores back to the even split', () => {
  const s = home(4);
  apply(s, { type: 'settings', multi: true, people: ['A', 'B', 'C'] }, T);
  const [one, two] = s.tasks;
  apply(s, { type: 'editTask', id: one.id, name: one.name, room: one.room, who: 2, min: 25 }, T);
  apply(s, { type: 'editTask', id: two.id, name: two.name, room: two.room, who: 1, min: two.min }, T);
  assert.equal(s.tasks.find((t) => t.id === one.id).who, 2);
  assert.equal(s.tasks.find((t) => t.id === one.id).min, 25);
  const added = apply(s, { type: 'addTask', name: 'Water the plants', every: 7, who: 0, min: 5 }, T);
  const plants = s.tasks.find((t) => t.name === 'Water the plants');
  assert.equal(plants.who, 0); assert.equal(plants.min, 5); assert.ok(Number.isInteger(added.firstUp));
  assert.throws(() => apply(s, { type: 'addTask', name: 'X', every: 7, who: 3 }, T));
  // Remove B (position 1): B's chore goes back to the split, C moves up to position 1.
  apply(s, { type: 'settings', people: ['A', 'C'], removed: 1 }, T);
  assert.equal(s.tasks.find((t) => t.id === two.id).who, null);
  assert.equal(s.tasks.find((t) => t.id === one.id).who, 1);
  // Shrinking the list without saying who left still never leaves a chore with nobody.
  apply(s, { type: 'settings', people: ['A'] }, T);
  assert.equal(s.tasks.find((t) => t.id === one.id).who, null);
  assert.equal(plants.who, 0);
  assert.throws(() => apply(s, { type: 'settings', people: ['1', '2', '3', '4', '5', '6'] }, T));
  assert.throws(() => apply(s, { type: 'settings', people: [] }, T));
});

test('one-tap mode, time estimates and sharing start off and switch on and off', () => {
  const s = home(4);
  assert.equal(s.settings.multi, false); assert.equal(s.settings.time, false); assert.equal(s.settings.oneTap, false);
  apply(s, { type: 'settings', oneTap: true, time: true, multi: true }, T);
  assert.deepEqual([s.settings.oneTap, s.settings.time, s.settings.multi], [true, true, true]);
  apply(s, { type: 'settings', oneTap: false }, T);
  assert.equal(s.settings.oneTap, false); assert.equal(s.settings.time, true);
});

test('an older home with missing settings loads with the defaults filled in', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcd-'));
  const s = home(3); delete s.settings.people; delete s.settings.oneTap; delete s.settings.priority;
  fs.writeFileSync(path.join(dataDir, 'home.json'), JSON.stringify(s));
  const srv = createApp({ dataDir }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  const v = await (await fetch(url + '/api/state')).json();
  assert.deepEqual(v.settings.people, ['Person 1', 'Person 2']);
  assert.equal(v.settings.oneTap, false); assert.equal(v.settings.priority, true); assert.equal(v.settings.max, 3);
  const t = v.tasks[0];
  const edited = await (await post(url + '/api/action', { type: 'editTask', id: t.id, name: t.name, room: t.room, who: 1, min: t.min })).json();
  assert.equal(edited.tasks.find((x) => x.id === t.id).who, 1);
  srv.closeAllConnections(); srv.close();
});

test('backup downloads the home, with or without photos, and restore brings it back on a fresh server', async () => {
  const a = await boot({});
  await post(a.url + '/api/action', { type: 'setup', rooms: ROOMS, max: 5, trash: 4, tz: 'America/Los_Angeles' });
  await post(a.url + '/api/action', { type: 'addTask', name: 'Water the plants', every: 14 });
  await post(a.url + '/api/action', { type: 'addNote', text: 'Buy dish soap' });
  const photoId = (await (await fetch(a.url + '/api/photos', { method: 'POST', body: jpeg() })).json()).photos[0];
  const plain = await fetch(a.url + '/api/backup');
  assert.match(plain.headers.get('content-disposition'), /attachment; filename="chores-backup-\d{4}-\d{2}-\d{2}\.json"/);
  const small = await plain.json();
  assert.equal(small.kind, 'home-chore-dashboard-backup'); assert.equal(small.photos, undefined); assert.equal(small.state.undo, undefined);
  const full = await (await fetch(a.url + '/api/backup?photos=1')).json();
  assert.ok(full.photos[photoId].length > 100);
  await new Promise((r) => { a.srv.closeAllConnections(); a.srv.close(r); });

  // A brand-new server, not set up yet, takes the backup with its photos.
  const b = await boot({});
  const restored = await (await post(b.url + '/api/restore', full)).json();
  assert.equal(restored.ready, true); assert.equal(restored.settings.max, 5); assert.equal(restored.settings.trash, 4);
  assert.ok(restored.tasks.some((t) => t.name === 'Water the plants'));
  assert.deepEqual(restored.notes.map((n) => n.text), ['Buy dish soap']);
  assert.deepEqual(restored.photos, [photoId]); assert.equal(restored.result.photos, 1);
  assert.equal((await fetch(`${b.url}/photos/${photoId}`)).status, 200);
  // New items never reuse an id from the backup.
  const added = await (await post(b.url + '/api/action', { type: 'addNote', text: 'Second' })).json();
  assert.ok(added.result.id > Math.max(...restored.tasks.map((t) => t.id), ...restored.rooms.map((r) => r.id)));

  // A backup without photos keeps the frame's current photos.
  const kept = await (await post(b.url + '/api/restore', small)).json();
  assert.deepEqual(kept.photos, [photoId]);
  // Photos whose files are gone are dropped from the list.
  fs.rmSync(path.join(b.dataDir, 'photos', photoId + '.jpg'));
  const again = await (await post(b.url + '/api/restore', small)).json();
  assert.deepEqual(again.photos, []);
  const copies = fs.readdirSync(b.dataDir).filter((n) => n.startsWith('home.before-restore-'));
  assert.equal(copies.length, 3);
  assert.ok(copies.some((n) => JSON.parse(fs.readFileSync(path.join(b.dataDir, n), 'utf8')).notes.some((x) => x.text === 'Second')));
  b.srv.closeAllConnections(); b.srv.close();
});

test('restore refuses files that are not good backups and changes nothing', async () => {
  const { srv, url, dataDir } = await boot({});
  await post(url + '/api/action', { type: 'setup', rooms: ROOMS, max: 4, trash: 2, tz: 'America/Los_Angeles' });
  const before = fs.readFileSync(path.join(dataDir, 'home.json'), 'utf8');
  const good = await (await fetch(url + '/api/backup')).json();
  for (const bad of [{}, { kind: 'other', state: good.state }, { kind: good.kind, state: { tasks: 'no' } }, { kind: good.kind, state: { ...good.state, ready: false } },
    { ...good, photos: { '11111111-1111-1111-1111-111111111111': Buffer.from('not a jpeg').toString('base64') } }, { ...good, photos: { '../x': 'AA' } }]) {
    const r = await post(url + '/api/restore', bad);
    assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal((await fetch(url + '/api/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' })).status, 400);
  assert.equal(fs.readFileSync(path.join(dataDir, 'home.json'), 'utf8'), before);
  assert.equal(fs.readdirSync(dataDir).filter((n) => n.startsWith('home.before-restore-')).length, 0);
  srv.closeAllConnections(); srv.close();
});

test('backup and restore need the PIN like everything else', async () => {
  const { srv, url } = await boot({ passcode: 'test-code' });
  assert.equal((await fetch(url + '/api/backup')).status, 401);
  assert.equal((await post(url + '/api/restore', {})).status, 401);
  srv.closeAllConnections(); srv.close();
});

test('the home-screen icons, manifest and offline worker are served', async () => {
  const { srv, url } = await boot({});
  for (const [file, type] of [['/sw.js', 'text/javascript'], ['/offline.js', 'text/javascript'], ['/icon-180.png', 'image/png'], ['/icon-512.png', 'image/png'], ['/icon-maskable-512.png', 'image/png'], ['/manifest.webmanifest', 'application/manifest+json']]) {
    const r = await fetch(url + file);
    assert.equal(r.status, 200, file); assert.match(r.headers.get('content-type'), new RegExp(type.replace('+', '\\+')), file);
    assert.equal(r.headers.get('cache-control'), 'no-cache', file);
  }
  const manifest = await (await fetch(url + '/manifest.webmanifest')).json();
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  assert.match(await (await fetch(url + '/')).text(), /apple-touch-icon" href="\/icon-180\.png"/);
  srv.closeAllConnections(); srv.close();
});

test('wrong PINs lock out only the device that typed them, behind a proxy too', async () => {
  const { srv, url } = await boot({ passcode: 'test-code' });
  for (let i = 0; i < 10; i++) await post(url + '/api/login', { code: 'nope' }, { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' });
  assert.equal((await post(url + '/api/login', { code: 'test-code' }, { 'x-forwarded-for': '203.0.113.5' })).status, 429);
  assert.equal((await post(url + '/api/login', { code: 'test-code' }, { 'x-forwarded-for': '198.51.100.7' })).status, 200);
  srv.closeAllConnections(); srv.close();
});
