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
  settings: { max: 4, trash: 2, multi: false, people: ['Person 1', 'Person 2'], time: false, oneTap: false, priority: true, tz: 'America/Los_Angeles' },
  day: { date: null, slots: [] }, photos: [], photo: null, photoSeen: [], notes: [], undo: null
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

function projectWeek(tasks, today, max) {
  const sim = tasks.map((t) => ({ ...t }));
  const out = [];
  for (let d = today; d < today + 7; d++) {
    const list = pickDay(sim, d, max);
    out.push(list);
    list.forEach((t) => { t.due = nextDue(t, d); t.pin = null; });
  }
  return out;
}

const weekLoads = (s, today) => plan(s, today).map((d) => d.length);
const fairShare = (loads, extra, max) => Math.min(max, Math.max(1, Math.ceil((loads.reduce((n, x) => n + x, 0) + extra) / 7)));

// New chores have no due date yet, so they go on the lightest day under the limit.
function lightestDay(loads, max) {
  const open = loads.map((n, i) => i).filter((i) => loads[i] < max);
  if (!open.length) return 7;
  return open.sort((a, b) => loads[a] - loads[b] || a - b)[0];
}

// Existing chores stay on or after their due date, moving only as far as needed.
function nearestDay(loads, max, ideal, target) {
  const start = Math.max(0, Math.min(6, ideal));
  let nearestOpen = -1, nearestBalanced = -1;
  for (let i = start; i < 7; i++) {
    if (loads[i] >= max) continue;
    if (nearestOpen < 0) nearestOpen = i;
    if (nearestBalanced < 0 && loads[i] <= target) nearestBalanced = i;
  }
  if (nearestOpen < 0) return start;
  if (loads[nearestOpen] <= target || nearestBalanced < 0) return nearestOpen;
  return nearestBalanced - nearestOpen <= 1 ? nearestBalanced : nearestOpen;
}

// After nearest-due placement, slide flexible chores forward only while the week is still lopsided.
function evenWeek(s, today, originals) {
  const max = s.settings.max;
  for (let n = 0; n < 30; n++) {
    const lists = projectWeek(s.tasks, today, max);
    const loads = lists.map((d) => d.length);
    const hi = Math.max(...loads), lo = Math.min(...loads);
    if (hi - lo <= 2) return;
    let moved = false;
    for (let from = 6; from >= 0 && !moved; from--) {
      if (loads[from] !== hi) continue;
      const movable = lists[from].map((t) => s.tasks.find((x) => x.id === t.id))
        .filter((t) => t && originals.has(t.id) && t.pin == null && t.fix == null)
        .sort((a, b) => originals.get(b.id) - originals.get(a.id) || b.id - a.id);
      for (let to = from + 1; to < 7 && !moved; to++) {
        if (loads[to] >= max || loads[to] >= hi) continue;
        const chore = movable.find((t) => originals.get(t.id) <= today + to);
        if (!chore) continue;
        chore.due = today + to;
        moved = true;
      }
    }
    if (!moved) return;
  }
}

// Split this week's flexible chores across days, keeping each close to its due date.
export function balanceWeek(s, today) {
  const max = s.settings.max;
  const movers = s.tasks.filter((t) => t.pin == null && t.fix == null && t.due >= today && t.due < today + 7)
    .sort((a, b) => a.due - b.due || a.every - b.every || a.id - b.id);
  if (!movers.length) return s;
  const originals = movers.map((t) => t.due);
  const originalById = new Map(movers.map((t, i) => [t.id, originals[i]]));
  movers.forEach((t) => { t.due = today + 7; });
  const loads = projectWeek(s.tasks, today, max).map((d) => d.length);
  const target = fairShare(loads, movers.length, max);
  movers.forEach((t, i) => {
    const at = nearestDay(loads, max, originals[i] - today, target);
    t.due = today + at;
    loads[at]++;
  });
  evenWeek(s, today, originalById);
  return s;
}

function placeNew(s, today) {
  return lightestDay(weekLoads(s, today), s.settings.max);
}

function placeNear(s, today, due, skipId) {
  const hidden = skipId == null ? null : s.tasks.find((t) => t.id === skipId);
  const was = hidden ? hidden.due : null;
  if (hidden) hidden.due = today + 7;
  const loads = weekLoads(s, today);
  if (hidden) hidden.due = was;
  const target = fairShare(loads, 1, s.settings.max);
  return nearestDay(loads, s.settings.max, due - today, target);
}

const make = (s, c, room) => ({ id: s.nextId++, name: c.name, every: c.every, pic: c.pic, min: c.min, room, who: null, pin: null, fix: null, due: 0, pushed: 0 });
const pushedCount = (t) => (Number.isInteger(t.pushed) && t.pushed > 0 ? t.pushed : 0);

function cleanRoom(r) {
  need(r && typeof r === 'object', 'That room is missing details.');
  const type = oneOf(r.type, TYPES.map((t) => t[0]), 'room type');
  const floor = oneOf(r.floor || 'hard', FLOORS.map(([key]) => key), 'floor');
  const standard = type === 'kitchen' || type === 'bathroom';
  return { name: text(r.name, 'Each room'), type, floor: standard && floor === 'hard' ? null : floor, basket: !!r.basket };
}

export function refill(s, today) {
  const kept = s.day.slots.filter((x) => x.status !== 'open');
  const doneToday = kept.filter((x) => x.status === 'done').length;
  s.day.slots = [...kept, ...pickDay(s.tasks, today, s.settings.max - doneToday, kept.map((x) => x.id)).map((t) => ({ id: t.id, status: 'open' }))];
}

export function startDay(s, today) {
  if (!s.ready || s.day.date === today) return false;
  balanceWeek(s, today);
  s.day = { date: today, slots: pickDay(s.tasks, today, s.settings.max).map((t) => ({ id: t.id, status: 'open' })) };
  s.undo = null;
  pickPhoto(s, today);
  return true;
}

// Photo frame: one photo a day. No photo repeats until every photo has had a turn.
// s.photo is today's pick, {date, id}. s.photoSeen lists the photos shown in this round.
export const MAX_PHOTOS = 31;
const spin = (day) => Math.floor(Math.abs(Math.sin(day * 12.9898) * 43758.5453) * 1e6);
export const needsPhoto = (s, today) => {
  const photos = s.photos || [];
  if (!photos.length) return s.photo != null;
  return !s.photo || s.photo.date !== today || !photos.includes(s.photo.id);
};
export function pickPhoto(s, today) {
  const photos = s.photos || [];
  s.photoSeen = (s.photoSeen || []).filter((id) => photos.includes(id));
  if (!photos.length) { s.photo = null; s.photoSeen = []; return null; }
  if (!needsPhoto(s, today)) return s.photo.id;
  let fresh = photos.filter((id) => !s.photoSeen.includes(id));
  if (!fresh.length) {
    // A new round. Avoid showing yesterday's photo two days running.
    s.photoSeen = [];
    fresh = photos.length > 1 ? photos.filter((id) => id !== s.photo?.id) : photos;
  }
  const id = fresh[spin(today) % fresh.length];
  s.photo = { date: today, id };
  s.photoSeen.push(id);
  return id;
}
export function addPhoto(s, id, today) {
  need(typeof id === 'string' && id, 'That photo is missing.');
  need((s.photos || []).length < MAX_PHOTOS, `You can keep up to ${MAX_PHOTOS} photos. Remove some to add more.`);
  s.photos = [...(s.photos || []), id];
  pickPhoto(s, today);
}
export function swapPhoto(s, oldId, id, today) {
  const index = s.photos.indexOf(oldId);
  need(index >= 0, 'That photo has already changed. Choose another photo.');
  s.photos[index] = id;
  // Today's replacement stays on screen. Any other replacement joins the unseen pool.
  s.photoSeen = (s.photoSeen || []).filter(seen => seen !== oldId);
  if (s.photo?.id === oldId && s.photo.date === today) {
    s.photo.id = id;
    s.photoSeen.push(id);
  }
  pickPhoto(s, today);
}

export function removePhoto(s, id, today) {
  s.photos = (s.photos || []).filter((x) => x !== id);
  if (s.photo?.id === id) s.photo = null;
  pickPhoto(s, today);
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

// The checklist: one-off reminders, kept apart from chores. They never expire and aren't
// scheduled, counted or undone with chores. Checking one off removes it.
export const MAX_NOTES = 50, NOTE_LENGTH = 100;

const actions = {
  setup(s, a, today) {
    need(!s.ready, 'This home is already set up. Reload to see it.');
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
    if (a.fromLater) {
      need(a.day === today && slot?.status === 'later', 'That postponed chore has changed. Check today’s cards.');
    } else if (!slot || slot.status !== 'open') return;
    const t = find(s, a.id);
    remember(s);
    slot.status = 'done'; t.due = nextDue(t, today); t.pin = null; t.last = today; t.pushed = 0;
  },
  later(s, a, today) {
    const slot = s.day.slots.find((x) => x.id === a.id);
    if (!slot || slot.status !== 'open') return;
    remember(s);
    const t = find(s, a.id);
    slot.status = 'later'; t.pin = today + 1; t.pushed = pushedCount(t) + 1;
  },
  undo(s) {
    if (!s.undo) return;
    s.tasks = s.undo.tasks; s.rooms = s.undo.rooms; s.day.slots = s.undo.slots; s.undo = null;
  },
  addTask(s, a, today) {
    need(s.tasks.length < 500, 'That\'s the most chores this app can hold.');
    const at = placeNew(s, today);
    const t = make(s, { name: text(a.name, 'The task'), every: oneOf(a.every, FREQS.map((f) => f[0]), 'schedule'), pic: guessPic(a.name), min: whole(a.min ?? 10, 1, 600, 'Minutes') }, roomId(s, a.room ?? 0));
    t.custom = true; t.who = person(s, a.who); t.due = today + at;
    remember(s);
    s.tasks.push(t);
    if (at === 0 && s.day.slots.filter((x) => x.status !== 'later').length < s.settings.max) s.day.slots.push({ id: t.id, status: 'open' });
    return { firstUp: at };
  },
  editTask(s, a, today) {
    const t = find(s, a.id);
    const name = text(a.name, 'The task'), room = roomId(s, a.room), who = person(s, a.who), min = whole(a.min ?? t.min, 1, 600, 'Minutes');
    const every = a.every == null ? null : oneOf(a.every, FREQS.map((f) => f[0]), 'schedule');
    remember(s);
    if (every && (every !== t.every || t.fix != null)) {
      t.every = every; t.fix = null;
      const clamped = Math.min(Math.max(t.due, today), today + every);
      t.due = clamped <= today + 6 ? today + placeNear(s, today, clamped, t.id) : clamped;
    }
    if (name !== t.name || room !== t.room) t.custom = true;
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
    // A label change with the same starter list must not reschedule existing chores.
    if (before.length === after.length && before.every(name => after.includes(name))) return;
    // Swap only template chores that no longer apply. Chores the person added or renamed stay.
    s.tasks = s.tasks.filter((t) => t.custom || t.room !== id || !before.includes(t.name) || after.includes(t.name));
    s.tasks.push(...spread(fresh.filter((c) => !before.includes(c.name)).map((c) => make(s, c, id)), today));
    s.day.slots = s.day.slots.filter((x) => s.tasks.some((t) => t.id === x.id));
    balanceWeek(s, today);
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
  addNote(s, a) {
    need(typeof a.text === 'string' && a.text.trim(), 'Type or say a reminder first.');
    s.notes = Array.isArray(s.notes) ? s.notes : [];
    need(s.notes.length < MAX_NOTES, `The checklist holds up to ${MAX_NOTES} items. Check some off to add more.`);
    const note = { id: s.nextId++, text: a.text.trim().replace(/\s+/g, ' ').slice(0, NOTE_LENGTH) };
    s.notes.push(note);
    return { id: note.id };
  },
  checkNote(s, a) {
    // Already checked off on another device is fine: the item is gone either way.
    s.notes = (s.notes || []).filter((n) => n.id !== a.id);
  },
  settings(s, a, today) {
    const g = s.settings;
    if (a.max != null) { g.max = whole(a.max, 1, MAX_PER_DAY, 'Chores a day'); balanceWeek(s, today); refill(s, today); }
    if (a.trash != null) {
      g.trash = whole(a.trash, 0, 6, 'Trash day');
      s.tasks.forEach((t) => { if (t.fix != null) { t.fix = g.trash; t.pin = null; } });
      refill(s, today);
    }
    for (const k of ['multi', 'time', 'oneTap', 'priority']) if (typeof a[k] === 'boolean') g[k] = a[k];
    if (a.people) {
      need(Array.isArray(a.people) && a.people.length >= 1 && a.people.length <= MAX_PEOPLE, `You can have up to ${MAX_PEOPLE} people.`);
      g.people = a.people.map((p) => text(p, 'Each person'));
      s.tasks.forEach((t) => {
        if (t.who == null) return;
        if (Number.isInteger(a.removed)) t.who = t.who === a.removed ? null : t.who > a.removed ? t.who - 1 : t.who;
        // A chore can't stay with someone who is no longer on the list. It goes back to the even split.
        if (t.who != null && t.who >= g.people.length) t.who = null;
      });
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
