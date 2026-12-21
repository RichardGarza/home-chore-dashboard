import { choresFor, HOUSEHOLD, TRASH, DAYS, TYPES, FLOORS, freqName, perWeek } from '/shared/templates.js';

const MAX_ROOMS = 20;
const MAX_PER_DAY = 12;

const blankRoom = (index) => ({
  name: `Room ${index + 1}`,
  type: 'common',
  floor: 'hard',
  basket: false
});

const draft = {
  step: 'count',
  roomCount: 4,
  roomIndex: 0,
  rooms: [],
  trash: 2,
  max: 4,
  error: '',
  busy: false,
  started: false
};

const needsFloor = (room) => room.type === 'bedroom' || room.type === 'common';

function ensureRooms() {
  const next = [];
  for (let i = 0; i < draft.roomCount; i++) next.push(draft.rooms[i] ? { ...draft.rooms[i] } : blankRoom(i));
  draft.rooms = next;
}

function roomPayload(room) {
  const payload = { name: room.name.trim(), type: room.type };
  if (needsFloor(room)) payload.floor = room.floor || 'hard';
  if (room.type === 'bedroom') payload.basket = !!room.basket;
  return payload;
}

function previewChores(room) {
  return choresFor(roomPayload(room));
}

function allPreviewChores() {
  return [
    ...draft.rooms.flatMap((room) => previewChores(room).map((chore) => ({ ...chore, room: room.name }))),
    ...HOUSEHOLD.map((chore) => ({ ...chore, room: 'Whole home' })),
    { ...TRASH, room: 'Whole home', fix: draft.trash }
  ];
}

function weeklyLoad() {
  return perWeek(allPreviewChores());
}

function suggestedMax() {
  return Math.min(MAX_PER_DAY, Math.max(1, Math.ceil(weeklyLoad() / 7)));
}

function choreLine(esc, chore) {
  const when = chore.fix != null ? `Every ${DAYS[chore.fix]}` : freqName(chore.every);
  return `<li><span>${esc(chore.name)}</span><small>${esc(when)}</small></li>`;
}

function previewList(esc, chores, empty) {
  if (!chores.length) return `<p class="setup-empty">${esc(empty)}</p>`;
  return `<ul class="setup-chores">${chores.map((chore) => choreLine(esc, chore)).join('')}</ul>`;
}

function typeLabel(type) {
  return (TYPES.find((item) => item[0] === type) || [type, type])[1];
}

function floorLabel(floor) {
  return (FLOORS.find((item) => item[0] === floor) || [floor, floor])[1];
}

function progressLabel() {
  if (draft.step === 'count') return 'Rooms';
  if (draft.step === 'room') return `Room ${draft.roomIndex + 1} of ${draft.roomCount}`;
  if (draft.step === 'trash') return 'Trash day';
  return 'Daily limit';
}

function countHtml(esc) {
  return `<div class="setup-copy">
      <p class="setup-kicker">First-time setup</p>
      <h1>How many rooms?</h1>
      <p>Connected rooms count separately. If the living room opens into a smaller front piano room, that’s two rooms.</p>
    </div>
    <div class="setup-stepper" role="group" aria-label="Room count">
      <button class="setup-step" type="button" data-setup="count-down" aria-label="Fewer rooms">−</button>
      <div class="setup-count" aria-live="polite">${draft.roomCount}</div>
      <button class="setup-step" type="button" data-setup="count-up" aria-label="More rooms">+</button>
    </div>
    <p class="setup-hint">You can add or change rooms later. This home can have up to ${MAX_ROOMS} rooms.</p>`;
}

function roomHtml(esc) {
  const room = draft.rooms[draft.roomIndex];
  return `<div class="setup-copy">
      <p class="setup-kicker">${esc(progressLabel())}</p>
      <h1>Name this room</h1>
      <p>Pick a type and the starter chores appear beside it. Bedrooms and common areas also ask about the floor.</p>
    </div>
    <label class="setup-field">
      <span>Room name</span>
      <input id="setup-room-name" maxlength="60" autocomplete="off" value="${esc(room.name)}" aria-label="Room name">
    </label>
    <fieldset class="setup-choices">
      <legend>Room type</legend>
      <div class="setup-grid">
        ${TYPES.map(([value, label]) => `<button class="setup-choice${room.type === value ? ' on' : ''}" type="button" data-setup="type" data-value="${esc(value)}" aria-pressed="${room.type === value}">${esc(label)}</button>`).join('')}
      </div>
    </fieldset>
    ${needsFloor(room) ? `<fieldset class="setup-choices">
      <legend>Rug or carpet?</legend>
      <div class="setup-grid">
        ${FLOORS.map(([value, label]) => `<button class="setup-choice${room.floor === value ? ' on' : ''}" type="button" data-setup="floor" data-value="${esc(value)}" aria-pressed="${room.floor === value}">${esc(label)}</button>`).join('')}
      </div>
    </fieldset>` : ''}
    ${room.type === 'bedroom' ? `<fieldset class="setup-choices">
      <legend>Laundry basket?</legend>
      <div class="setup-grid two">
        <button class="setup-choice${room.basket ? ' on' : ''}" type="button" data-setup="basket" data-value="yes" aria-pressed="${room.basket}">Yes, add laundry</button>
        <button class="setup-choice${!room.basket ? ' on' : ''}" type="button" data-setup="basket" data-value="no" aria-pressed="${!room.basket}">No basket</button>
      </div>
    </fieldset>` : ''}`;
}

function trashHtml(esc) {
  return `<div class="setup-copy">
      <p class="setup-kicker">Trash day</p>
      <h1>What day does the trash go out?</h1>
      <p>This becomes a weekly chore fixed to that day. Whole-home chores such as smoke alarms are added with every home.</p>
    </div>
    <div class="setup-grid days" role="group" aria-label="Trash day">
      ${DAYS.map((day, index) => `<button class="setup-choice${draft.trash === index ? ' on' : ''}" type="button" data-setup="trash" data-value="${index}" aria-pressed="${draft.trash === index}">${esc(day)}</button>`).join('')}
    </div>`;
}

function limitHtml(esc) {
  const load = weeklyLoad();
  const enough = draft.max * 7 >= load;
  const suggest = suggestedMax();
  const week = Math.round(load * 10) / 10;
  return `<div class="setup-copy">
      <p class="setup-kicker">Daily limit</p>
      <h1>How many chores a day at most?</h1>
      <p>The app spreads the rest over the week so no day goes over this number. Sharing and time estimates stay off until you turn them on later.</p>
    </div>
    <div class="setup-stepper" role="group" aria-label="Chores a day">
      <button class="setup-step" type="button" data-setup="max-down" aria-label="Fewer chores a day">−</button>
      <div class="setup-count" aria-live="polite">${draft.max}</div>
      <button class="setup-step" type="button" data-setup="max-up" aria-label="More chores a day">+</button>
    </div>
    <p class="setup-note${enough ? '' : ' warn'}" role="status">${enough
      ? `That’s enough for this home. The starter list is about ${week} chores a week.`
      : `This home needs about ${week} chores a week. Try ${suggest} a day.`}</p>
    ${enough ? '' : `<button class="setup-choice on" type="button" data-setup="use-suggest">Use ${suggest} a day</button>`}`;
}

function previewHtml(esc) {
  if (draft.step === 'room') {
    const room = draft.rooms[draft.roomIndex];
    const chores = previewChores(room);
    return `<aside class="setup-preview">
      <p class="setup-kicker">This room adds</p>
      <h2>${esc(room.name || 'This room')}</h2>
      <p class="setup-preview-meta">${esc(typeLabel(room.type))}${needsFloor(room) ? ` · ${esc(floorLabel(room.floor))}` : ''}${room.type === 'bedroom' && room.basket ? ' · Laundry basket' : ''}</p>
      ${previewList(esc, chores, 'Choose a room type to see its chores.')}
    </aside>`;
  }
  if (draft.step === 'trash' || draft.step === 'limit') {
    const chores = allPreviewChores();
    return `<aside class="setup-preview">
      <p class="setup-kicker">This home adds</p>
      <h2>${chores.length} starter chores</h2>
      <p class="setup-preview-meta">About ${Math.round(weeklyLoad() * 10) / 10} chores a week, including trash on ${esc(DAYS[draft.trash])}.</p>
      ${previewList(esc, chores, 'Add rooms to see the starter list.')}
    </aside>`;
  }
  return `<aside class="setup-preview">
    <p class="setup-kicker">What happens next</p>
    <h2>Each room gets a starter list</h2>
    <p class="setup-preview-meta">Kitchen, bathroom, bedroom and common-area chores fill in as you choose. You can rename or change them later.</p>
    <ul class="setup-chores">
      <li><span>Kitchen</span><small>Counters, stove, sink and more</small></li>
      <li><span>Bathroom</span><small>Toilet, sink, tub and floor</small></li>
      <li><span>Bedroom</span><small>Sheets, dust, floor and laundry</small></li>
      <li><span>Common area</span><small>Dust, floor and seating</small></li>
    </ul>
  </aside>`;
}

function bodyHtml(esc) {
  if (draft.step === 'count') return countHtml(esc);
  if (draft.step === 'room') return roomHtml(esc);
  if (draft.step === 'trash') return trashHtml(esc);
  return limitHtml(esc);
}

function nextLabel() {
  if (draft.step === 'limit') return draft.busy ? 'Saving…' : 'Start today’s chores';
  if (draft.step === 'room' && draft.roomIndex === draft.roomCount - 1) return 'Trash day';
  return 'Next';
}

function canGoBack() {
  return draft.step !== 'count';
}

export function setupHtml(esc) {
  ensureRooms();
  return `<section class="screen setup">
    <header class="setup-top">
      <div class="brand">Home chores</div>
      <p class="setup-progress">${esc(progressLabel())}</p>
    </header>
    <form class="setup-layout" id="setup-form">
      <div class="setup-main">
        ${bodyHtml(esc)}
        <p class="setup-error" role="alert">${esc(draft.error)}</p>
        <div class="setup-actions">
          <button class="ghost" type="button" data-setup="back" ${canGoBack() ? '' : 'disabled'}>Back</button>
          <button class="solid" type="submit" ${draft.busy ? 'disabled' : ''}>${esc(nextLabel())}</button>
        </div>
      </div>
      ${previewHtml(esc)}
    </form>
  </section>`;
}

function currentRoom() {
  return draft.rooms[draft.roomIndex];
}

function validateRoom() {
  const room = currentRoom();
  if (!room?.name.trim()) return 'Each room needs a name.';
  return '';
}

function goNext() {
  draft.error = '';
  if (draft.step === 'count') {
    ensureRooms();
    draft.step = 'room';
    draft.roomIndex = 0;
    return;
  }
  if (draft.step === 'room') {
    const problem = validateRoom();
    if (problem) { draft.error = problem; return; }
    currentRoom().name = currentRoom().name.trim();
    if (draft.roomIndex < draft.roomCount - 1) draft.roomIndex += 1;
    else draft.step = 'trash';
    return;
  }
  if (draft.step === 'trash') draft.step = 'limit';
}

function goBack() {
  draft.error = '';
  if (draft.step === 'limit') { draft.step = 'trash'; return; }
  if (draft.step === 'trash') { draft.step = 'room'; draft.roomIndex = draft.roomCount - 1; return; }
  if (draft.step === 'room' && draft.roomIndex > 0) { draft.roomIndex -= 1; return; }
  if (draft.step === 'room') draft.step = 'count';
}

async function submitSetup(api) {
  draft.error = '';
  draft.busy = true;
  try {
    const state = await api('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'setup',
        rooms: draft.rooms.map(roomPayload),
        max: draft.max,
        trash: draft.trash,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone
      })
    });
    draft.started = false;
    return state;
  } catch (error) {
    draft.error = error.message || 'Setup didn’t save. Try again.';
    throw error;
  } finally {
    draft.busy = false;
  }
}

export function bindSetup(app, { esc, api, render, onReady, onAuth }) {
  if (app.dataset.setupBound) return;
  app.dataset.setupBound = '1';

  app.addEventListener('click', (event) => {
    const button = event.target.closest('[data-setup]');
    if (!button || !app.contains(button)) return;
    const action = button.dataset.setup;
    if (action === 'count-down') draft.roomCount = Math.max(1, draft.roomCount - 1);
    else if (action === 'count-up') draft.roomCount = Math.min(MAX_ROOMS, draft.roomCount + 1);
    else if (action === 'type') currentRoom().type = button.dataset.value;
    else if (action === 'floor') currentRoom().floor = button.dataset.value;
    else if (action === 'basket') currentRoom().basket = button.dataset.value === 'yes';
    else if (action === 'trash') draft.trash = Number(button.dataset.value);
    else if (action === 'max-down') draft.max = Math.max(1, draft.max - 1);
    else if (action === 'max-up') draft.max = Math.min(MAX_PER_DAY, draft.max + 1);
    else if (action === 'use-suggest') draft.max = suggestedMax();
    else if (action === 'back') goBack();
    else return;
    if (action === 'type' && currentRoom().type !== 'bedroom') currentRoom().basket = false;
    if (action === 'type' && !needsFloor(currentRoom())) currentRoom().floor = 'hard';
    render();
  });

  app.addEventListener('input', (event) => {
    if (event.target.id !== 'setup-room-name') return;
    currentRoom().name = event.target.value.slice(0, 60);
    const heading = app.querySelector('.setup-preview h2');
    if (heading) heading.textContent = currentRoom().name || 'This room';
  });

  app.addEventListener('submit', async (event) => {
    if (event.target.id !== 'setup-form') return;
    event.preventDefault();
    if (draft.busy) return;
    if (draft.step !== 'limit') {
      goNext();
      render();
      return;
    }
    const missing = draft.rooms.find((room) => !room.name.trim());
    if (missing) {
      draft.error = 'Each room needs a name.';
      render();
      return;
    }
    render();
    try {
      const state = await submitSetup(api);
      onReady(state);
    } catch (error) {
      if (error.status === 401) onAuth();
      else render();
    }
  });
}

function focusKey(el) {
  if (!el || el === document.body) return '';
  if (el.id) return `#${el.id}`;
  if (el.dataset?.setup) {
    const value = el.dataset.value != null ? `[data-value="${el.dataset.value}"]` : '';
    return `[data-setup="${el.dataset.setup}"]${value}`;
  }
  if (el.matches?.('.setup-actions .solid')) return '.setup-actions .solid';
  if (el.matches?.('.setup-actions .ghost')) return '.setup-actions .ghost';
  return '';
}

export function showSetup(app, esc) {
  const active = document.activeElement;
  const keepName = active?.id === 'setup-room-name';
  const start = keepName ? active.selectionStart : 0;
  const end = keepName ? active.selectionEnd : 0;
  const restore = keepName ? '' : focusKey(active);
  draft.started = true;
  app.innerHTML = setupHtml(esc);
  if (keepName) {
    const input = document.getElementById('setup-room-name');
    if (input) {
      input.focus();
      input.setSelectionRange(start, end);
    }
    return;
  }
  if (restore) {
    const next = app.querySelector(restore);
    if (next && !next.disabled) {
      next.focus();
      return;
    }
  }
  if (draft.step === 'room') document.getElementById('setup-room-name')?.focus();
  else app.querySelector('.setup-actions .solid')?.focus();
}
