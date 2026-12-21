// Pure scheduling logic. Days are whole numbers (days since 1970-01-01).
import { choresFor, HOUSEHOLD, TRASH, FREQS, TYPES, FLOORS, PICS, perWeek } from './templates.js';

export const weekday = (day) => (((day + 4) % 7) + 7) % 7;
export const MAX_PEOPLE = 5, MAX_ROOMS = 20, MAX_PER_DAY = 12;

export function dayNumber(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(date).map((x) => [x.type, +x.value]));
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / 864e5);
}

export class BadInput extends Error {}
const need = (ok, message) => { if (!ok) throw new BadInput(message); };
const text = (v, what) => { need(typeof v === 'string' && v.trim(), `${what} needs a name.`); return v.trim().slice(0, 60); };
const oneOf = (v, list, what) => { need(list.includes(v), `That ${what} isn't an option.`); return v; };
const whole = (v, lo, hi, what) => { need(Number.isInteger(v) && v >= lo && v <= hi, `${what} must be between ${lo} and ${hi}.`); return v; };

export const emptyState = () => ({
  v: 1, ready: false, nextId: 1, rooms: [], tasks: [],
  settings: { max: 4, trash: 2, multi: false, people: ['Person 1', 'Person 2'], time: false, oneTap: false, tz: 'America/Los_Angeles' },
  day: { date: null, slots: [] }, photos: [], undo: null
});

const isDue = (t, day) => (t.pin != null ? t.pin <= day : t.fix != null ? weekday(day) === t.fix && t.due <= day : t.due <= day);
const rank = (t) => (t.pin != null ? 0 : t.fix != null ? 1 : 2);
const nextDue = (t, day) => (t.fix != null ? day + 1 : day + t.every);

// Postponed chores first, then fixed-day chores, then whatever is latest for how often it repeats.
export function pickDay(tasks, day, max, skip = []) {
  return tasks.filter((t) => !skip.includes(t.id) && isDue(t, day))
    .sort((a, b) => rank(a) - rank(b) || (day - b.due) / b.every - (day - a.due) / a.every || a.every - b.every || a.id - b.id)
    .slice(0, Math.max(0, max));
}

// Give new chores staggered start dates so a new home doesn't get everything at once.
export function spread(tasks, today) {
  const groups = Map.groupBy ? Map.groupBy(tasks, (t) => t.every) : tasks.reduce((m, t) => m.set(t.every, [...(m.get(t.every) || []), t]), new Map());
  for (const [every, list] of groups) list.forEach((t, i) => { t.due = today + Math.floor(((i + (every > 14 ? 0.5 : 0)) * every) / list.length); });
  return tasks;
}

const make = (s, c, room) => ({ id: s.nextId++, name: c.name, every: c.every, pic: c.pic, min: c.min, room, who: null, pin: null, fix: null, due: 0 });

function cleanRoom(r) {
  need(r && typeof r === 'object', 'That room is missing details.');
  const type = oneOf(r.type, TYPES.map((t) => t[0]), 'room type');
  const floors = type === 'bedroom' || type === 'common';
  return { name: text(r.name, 'Each room'), type, floor: floors ? oneOf(r.floor || 'hard', FLOORS.map((f) => f[0]), 'floor') : null, basket: type === 'bedroom' && !!r.basket };
}

export function refill(s, today) {
  const kept = s.day.slots.filter((x) => x.status !== 'open');
  const doneToday = kept.filter((x) => x.status === 'done').length;
  s.day.slots = [...kept, ...pickDay(s.tasks, today, s.settings.max - doneToday, kept.map((x) => x.id)).map((t) => ({ id: t.id, status: 'open' }))];
}

export function startDay(s, today) {
  if (!s.ready || s.day.date === today) return false;
  s.day = { date: today, slots: pickDay(s.tasks, today, s.settings.max).map((t) => ({ id: t.id, status: 'open' })) };
  s.undo = null;
  return true;
}

export function plan(s, today) {
  const sim = s.tasks.map((t) => ({ ...t }));
  const first = s.day.slots.filter((x) => x.status !== 'later').map((x) => sim.find((t) => t.id === x.id)).filter(Boolean);
  const out = [first.map((t) => t.id)];
  first.forEach((t) => { t.due = nextDue(t, today); t.pin = null; });
  for (let d = today + 1; d < today + 7; d++) {
    const list = pickDay(sim, d, s.settings.max);
    out.push(list.map((t) => t.id));
    list.forEach((t) => { t.due = nextDue(t, d); t.pin = null; });
  }
  return out;
}

export const weeklyLoad = (s) => perWeek(s.tasks);

const remember = (s) => { s.undo = structuredClone({ tasks: s.tasks, rooms: s.rooms, slots: s.day.slots }); };
const find = (s, id) => { const t = s.tasks.find((x) => x.id === id); need(t, 'That chore no longer exists.'); return t; };
const roomId = (s, id) => { need(id === 0 || s.rooms.some((r) => r.id === id), 'That room no longer exists.'); return id; };
const person = (s, who) => (who == null ? null : whole(who, 0, s.settings.people.length - 1, 'Person'));

const actions = {
  setup(s, a, today) {
    need(Array.isArray(a.rooms) && a.rooms.length && a.rooms.length <= MAX_ROOMS, `Add between 1 and ${MAX_ROOMS} rooms.`);
    s.rooms = a.rooms.map((r) => ({ id: s.nextId++, ...cleanRoom(r) }));
    s.settings.max = whole(a.max, 1, MAX_PER_DAY, 'Chores a day');
    s.settings.trash = whole(a.trash, 0, 6, 'Trash day');
    s.tasks = spread([...s.rooms.flatMap((r) => choresFor(r).map((c) => make(s, c, r.id))), ...HOUSEHOLD.map((c) => make(s, c, 0))], today);
    s.tasks.push({ ...make(s, TRASH, 0), fix: s.settings.trash, due: today });
    s.ready = true;
    s.day = { date: null, slots: [] };
    startDay(s, today);
  },
  done(s, a, today) {
    const slot = s.day.slots.find((x) => x.id === a.id);
    if (!slot || slot.status !== 'open') return;
    const t = find(s, a.id);
    remember(s);
    slot.status = 'done'; t.due = nextDue(t, today); t.pin = null; t.last = today;
  },
  later(s, a, today) {
    const slot = s.day.slots.find((x) => x.id === a.id);
    if (!slot || slot.status !== 'open') return;
    remember(s);
    slot.status = 'later'; find(s, a.id).pin = today + 1;
  },
  undo(s) {
    if (!s.undo) return;
    s.tasks = s.undo.tasks; s.rooms = s.undo.rooms; s.day.slots = s.undo.slots; s.undo = null;
  },
  addTask(s, a, today) {
    need(s.tasks.length < 500, 'That\'s the most chores this app can hold.');
    const days = plan(s, today), spot = days.findIndex((l) => l.length < s.settings.max);
    const at = spot < 0 ? 6 : spot;
    const t = make(s, { name: text(a.name, 'The task'), every: oneOf(a.every, FREQS.map((f) => f[0]), 'schedule'), pic: guessPic(a.name), min: whole(a.min ?? 10, 1, 600, 'Minutes') }, roomId(s, a.room ?? 0));
    t.who = person(s, a.who); t.due = today + at;
    remember(s);
    s.tasks.push(t);
    if (at === 0) s.day.slots.push({ id: t.id, status: 'open' });
    return { firstUp: at };
  },
  editTask(s, a, today) {
    const t = find(s, a.id);
    const name = text(a.name, 'The task'), room = roomId(s, a.room), who = person(s, a.who), min = whole(a.min ?? t.min, 1, 600, 'Minutes');
    const every = a.every == null ? null : oneOf(a.every, FREQS.map((f) => f[0]), 'schedule');
    remember(s);
    if (every && (every !== t.every || t.fix != null)) { t.every = every; t.fix = null; t.due = Math.min(Math.max(t.due, today), today + every); }
    if (name !== t.name) t.pic = guessPic(name, t.pic);
    Object.assign(t, { name, room, who, min });
  },
  removeTask(s, a) {
    find(s, a.id); remember(s);
    s.tasks = s.tasks.filter((t) => t.id !== a.id);
    s.day.slots = s.day.slots.filter((x) => x.id !== a.id);
  },
  saveRoom(s, a, today) {
    const next = cleanRoom(a.room), old = s.rooms.find((r) => r.id === a.room.id);
    need(old || !a.room.id, 'That room no longer exists.');
    need(old || s.rooms.length < MAX_ROOMS, `You can have up to ${MAX_ROOMS} rooms.`);
    remember(s);
    const id = old ? old.id : s.nextId++;
    const before = old ? choresFor(old).map((c) => c.name) : [], fresh = choresFor(next), after = fresh.map((c) => c.name);
    if (old) Object.assign(old, next); else s.rooms.push({ id, ...next });
    // Swap only template chores that no longer apply. Chores the person added or renamed stay.
    s.tasks = s.tasks.filter((t) => t.room !== id || !before.includes(t.name) || after.includes(t.name));
    s.tasks.push(...spread(fresh.filter((c) => !before.includes(c.name)).map((c) => make(s, c, id)), today));
    s.day.slots = s.day.slots.filter((x) => s.tasks.some((t) => t.id === x.id));
    refill(s, today);
  },
  removeRoom(s, a, today) {
    need(s.rooms.some((r) => r.id === a.id), 'That room no longer exists.');
    remember(s);
    s.rooms = s.rooms.filter((r) => r.id !== a.id);
    s.tasks = s.tasks.filter((t) => t.room !== a.id);
    s.day.slots = s.day.slots.filter((x) => s.tasks.some((t) => t.id === x.id));
    refill(s, today);
  },
  settings(s, a, today) {
    const g = s.settings;
    if (a.max != null) { g.max = whole(a.max, 1, MAX_PER_DAY, 'Chores a day'); refill(s, today); }
    if (a.trash != null) {
      g.trash = whole(a.trash, 0, 6, 'Trash day');
      s.tasks.forEach((t) => { if (t.fix != null) { t.fix = g.trash; t.pin = null; } });
      refill(s, today);
    }
    for (const k of ['multi', 'time', 'oneTap']) if (typeof a[k] === 'boolean') g[k] = a[k];
    if (a.people) {
      need(Array.isArray(a.people) && a.people.length >= 1 && a.people.length <= MAX_PEOPLE, `You can have up to ${MAX_PEOPLE} people.`);
      g.people = a.people.map((p) => text(p, 'Each person'));
      s.tasks.forEach((t) => { if (Number.isInteger(a.removed) && t.who != null) t.who = t.who === a.removed ? null : t.who > a.removed ? t.who - 1 : t.who; });
    }
    if (a.tz) { try { dayNumber(new Date(), a.tz); } catch { throw new BadInput('That time zone isn\'t valid.'); } g.tz = a.tz; }
    s.undo = null;
  }
};

export function apply(s, a, today) {
  need(a && Object.hasOwn(actions, a.type), 'Unknown action.');
  need(s.ready || a.type === 'setup', 'Set up your home first.');
  return actions[a.type](s, a, today) || {};
}

const GUESS = [[/trash|garbage|recycl|bins?\b/i, 'bin'], [/laundry|washer/i, 'wash'], [/sheet|fold|towel|clothes|iron/i, 'fold'], [/plant|garden|lawn|weed/i, 'plant'], [/vacuum|sweep|mop|floor|rug|carpet/i, 'vacuum'], [/tub|shower|bath/i, 'tub'], [/sink|dish/i, 'sink']];
export const guessPic = (name, fallback = 'spray') => (GUESS.find(([re]) => re.test(name)) || [0, PICS.includes(fallback) ? fallback : 'spray'])[1];
