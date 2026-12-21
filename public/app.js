const app = document.getElementById('app');
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]));

const ui = {
  state: null,
  pin: '',
  loginError: '',
  selected: null,
  ignoreUntil: 0,
  choiceTimer: 0,
  undoUntil: 0,
  undoTimer: 0,
  undoVersion: 0,
  pending: null,
  animating: new Set(),
  fading: new Set(),
  toast: '',
  toastTimer: 0,
  sheet: null,
  events: null,
  busy: false,
  loading: true
};

const roomName = (state, id) => (id === 0 ? 'Whole home' : (state.rooms.find((room) => room.id === id)?.name || 'Home'));
const personName = (state, task) => {
  if (!state.settings.multi) return '';
  const people = state.settings.people || [];
  if (!people.length) return '';
  const index = task.who == null ? task.id % people.length : task.who;
  return people[index] || '';
};
const openSlots = (state) => (state?.day?.slots || []).filter((slot) => slot.status === 'open');
const taskById = (state, id) => state.tasks.find((task) => task.id === id);

async function api(path, options = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...options });
  const type = res.headers.get('content-type') || '';
  const body = type.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const error = new Error(body?.error || 'Something went wrong. Try again.');
    error.status = res.status;
    throw error;
  }
  return body;
}

function showToast(message) {
  ui.toast = message;
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => { ui.toast = ''; render(); }, 3200);
}

function closeChoices() {
  ui.selected = null;
  clearTimeout(ui.choiceTimer);
}

function armChoices() {
  clearTimeout(ui.choiceTimer);
  ui.choiceTimer = setTimeout(() => { closeChoices(); render(); }, 6000);
}

function showUndo() {
  ui.undoUntil = Date.now() + 6000;
  clearTimeout(ui.undoTimer);
  ui.undoTimer = setTimeout(() => { ui.undoUntil = 0; render(); }, 6000);
}

function forgetStaleUndo(next) {
  if (ui.undoVersion && next.version !== ui.undoVersion) {
    ui.undoUntil = 0;
    ui.undoVersion = 0;
  }
}

async function refresh() {
  if (ui.pending || ui.busy) return;
  try {
    const next = await api('/api/state');
    forgetStaleUndo(next);
    ui.state = next;
    ui.loading = false;
    listen();
    render();
  } catch (error) {
    if (error.status === 401) signedOut();
  }
}

function listen() {
  if (ui.events) return;
  ui.events = new EventSource('/api/events');
  ui.events.onmessage = () => { refresh(); };
  ui.events.onerror = () => { refresh(); };
}

function signedOut() {
  ui.state = null;
  ui.pin = '';
  ui.loading = false;
  if (ui.events) { ui.events.close(); ui.events = null; }
  render();
}

async function load() {
  try {
    ui.state = await api('/api/state');
    listen();
  } catch (error) {
    if (error.status === 401) signedOut();
    else {
      ui.loading = false;
      app.innerHTML = `<section class="screen wait"><div class="wait-card"><h1>Home Chore Dashboard</h1><p>${esc(error.message)}</p></div></section>`;
      return;
    }
  }
  ui.loading = false;
  render();
}

async function login() {
  ui.loginError = '';
  try {
    await api('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: ui.pin })
    });
    ui.pin = '';
    await load();
  } catch (error) {
    ui.loginError = error.message;
    ui.pin = '';
    render();
  }
}

function localFinish(id, status) {
  const slot = ui.state.day.slots.find((item) => item.id === id);
  if (slot) slot.status = status;
}

async function change(type, id) {
  if (ui.busy || !ui.state) return;
  const before = structuredClone(ui.state);
  closeChoices();
  ui.busy = true;
  ui.pending = { type, id };
  if (type === 'done' || type === 'later') {
    localFinish(id, type === 'later' ? 'later' : 'done');
    ui.animating.add(id);
  }
  if (type === 'undo') { ui.animating.clear(); ui.fading.clear(); ui.undoUntil = 0; }
  if (type === 'done' || type === 'later') showUndo();
  render();
  try {
    const save = api('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(type === 'undo' ? { type, version: ui.undoVersion } : { type, id })
    });
    if ((type === 'done' || type === 'later') && !reduceMotion()) {
      if (type === 'done') await new Promise((resolve) => setTimeout(resolve, 250));
      ui.fading.add(id);
      render();
      await new Promise((resolve) => setTimeout(resolve, 450));
    }
    ui.state = await save;
    if (type === 'done' || type === 'later') ui.undoVersion = ui.state.version;
    if (type === 'undo') ui.undoVersion = 0;
  } catch (error) {
    ui.state = before;
    ui.undoUntil = 0;
    ui.undoVersion = 0;
    showToast(error.status === 401 ? 'Sign in first.' : (error.message || 'That didn\'t save. The card is back.'));
    if (error.status === 401) signedOut();
    else if (type === 'undo') refresh();
  } finally {
    if (id != null) { ui.animating.delete(id); ui.fading.delete(id); }
    ui.pending = null;
    ui.busy = false;
    render();
  }
}

function cardHtml(state, slot) {
  const task = taskById(state, slot.id);
  if (!task) return '';
  const gone = slot.status !== 'open' && !ui.animating.has(slot.id);
  const fading = ui.fading.has(slot.id);
  const selected = ui.selected === slot.id && slot.status === 'open';
  const who = personName(state, task);
  const minutes = state.settings.time && task.min ? `${task.min} min` : '';
  const extra = [who, minutes].filter(Boolean).join(' · ');
  const tone = Math.abs(task.room || task.id) % 4;
  return `<article class="card ${slot.status}${gone ? ' gone' : ''}${fading ? ' fading' : ''}${slot.status === 'open' ? ' open' : ''}" data-id="${task.id}" data-tone="${tone}">
    <div class="meta">
      <div class="label">${esc(roomName(state, task.room))}</div>
      <h2>${esc(task.name)}</h2>
      ${extra ? `<p>${esc(extra)}</p>` : ''}
    </div>
    ${selected ? `<div class="choices">
      <button class="choice done" type="button" data-act="done" data-id="${task.id}">Done</button>
      <button class="choice later" type="button" data-act="later" data-id="${task.id}">Due tomorrow</button>
    </div>` : `<button class="card-hit" type="button" data-act="pick" data-id="${task.id}" aria-label="${esc(task.name)}" ${gone ? 'tabindex="-1"' : ''}></button>`}
  </article>`;
}

function renderLogin() {
  const dots = ui.pin ? '•'.repeat(ui.pin.length) : 'PIN';
  app.innerHTML = `<section class="screen login">
    <form class="login-card" id="login-form">
      <h1>Home chores</h1>
      <p>Enter the household PIN to open today’s cards.</p>
      <div class="pin-dots" aria-live="polite">${esc(dots)}</div>
      <input class="pin-entry" id="pin-input" inputmode="numeric" autocomplete="one-time-code" aria-label="Household PIN" value="${esc(ui.pin)}">
      <div class="pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-digit="${n}">${n}</button>`).join('')}
        <button type="button" data-digit="clear">Clear</button>
        <button type="button" data-digit="0">0</button>
        <button type="button" data-digit="back">⌫</button>
        <button class="wide" type="submit">Unlock</button>
      </div>
      <p class="msg">${esc(ui.loginError)}</p>
    </form>
  </section>`;
  const input = document.getElementById('pin-input');
  input?.focus();
}

function renderWait(title, copy) {
  app.innerHTML = `<section class="screen wait"><div class="wait-card"><h1>${esc(title)}</h1><p>${esc(copy)}</p></div></section>`;
}

function renderDash() {
  const state = ui.state;
  const slots = state.day.slots || [];
  const remaining = openSlots(state).length;
  const undo = Date.now() < ui.undoUntil && ui.undoVersion && ui.state.version === ui.undoVersion;
  app.innerHTML = `<section class="screen dash">
    ${state.volatile ? '<p class="banner" role="status">This copy has no permanent storage, so chores and photos will be lost on the next deploy.</p>' : ''}
    <header class="top">
      <div class="brand">Home chores</div>
      <div class="tools">
        <button class="tool undo" type="button" data-act="undo" ${undo ? '' : 'hidden'}>Undo</button>
        <button class="tool" type="button" data-act="sheet" data-sheet="add">Add task</button>
        <button class="tool" type="button" data-act="sheet" data-sheet="settings">Settings</button>
      </div>
    </header>
    <div class="board-wrap">
      <div class="scene ${remaining ? '' : 'show'}">
        <div>
          <h2>No more chores today.</h2>
          <p>You’re free.</p>
        </div>
      </div>
      <div class="board" data-n="${Math.max(slots.length, 1)}">
        ${slots.map((slot) => cardHtml(state, slot)).join('')}
      </div>
    </div>
    ${ui.sheet ? `<div class="sheet" data-act="sheet-close">
      <div class="panel" role="dialog" aria-modal="true">
        <h2>${ui.sheet === 'add' ? 'Add task' : 'Settings'}</h2>
        <p>${ui.sheet === 'add' ? 'Adding a task comes in a later sprint. Today’s cards already follow the saved chore list.' : 'Setup, rooms, people and options come in later sprints. Sharing and time estimates stay off until then.'}</p>
        <button class="solid" type="button" data-act="sheet-close">Close</button>
      </div>
    </div>` : ''}
    <div class="toast" ${ui.toast ? '' : 'hidden'}>${esc(ui.toast)}</div>
  </section>`;
}

function render() {
  if (ui.loading) return renderWait('Home chores', 'Loading today’s cards.');
  if (!ui.state) return renderLogin();
  if (!ui.state.ready) return renderWait('Almost ready', 'This home still needs setup before today’s chores can show.');
  renderDash();
}

function addDigit(digit) {
  if (digit === 'clear') ui.pin = '';
  else if (digit === 'back') ui.pin = ui.pin.slice(0, -1);
  else if (ui.pin.length < 32) ui.pin += digit;
  render();
}

app.addEventListener('click', (event) => {
  const target = event.target.closest('[data-act], [data-digit], .card.open');
  if (event.target.closest('.sheet') && event.target.classList.contains('sheet')) {
    ui.sheet = null;
    render();
    return;
  }
  if (!target) {
    if (ui.selected) { closeChoices(); render(); }
    return;
  }
  if (target.dataset.digit) {
    addDigit(target.dataset.digit);
    return;
  }
  const act = target.dataset.act;
  if (act === 'sheet') { ui.sheet = target.dataset.sheet; closeChoices(); render(); return; }
  if (act === 'sheet-close') { ui.sheet = null; render(); return; }
  if (act === 'undo') { change('undo'); return; }
  if (act === 'done' || act === 'later') {
    if (Date.now() < ui.ignoreUntil) return;
    change(act, Number(target.dataset.id));
    return;
  }
  const card = event.target.closest('.card.open');
  if (!card) return;
  const id = Number(card.dataset.id);
  if (ui.state.settings.oneTap) { change('done', id); return; }
  if (ui.selected === id) return;
  ui.selected = id;
  ui.ignoreUntil = Date.now() + 250;
  armChoices();
  render();
});

app.addEventListener('submit', (event) => {
  if (event.target.id !== 'login-form') return;
  event.preventDefault();
  login();
});

app.addEventListener('input', (event) => {
  if (event.target.id !== 'pin-input') return;
  ui.pin = event.target.value.replace(/\D/g, '').slice(0, 32);
  render();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    ui.sheet = null;
    closeChoices();
    render();
  }
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('pageshow', () => { refresh(); });
window.addEventListener('online', () => { refresh(); });

render();
load();
