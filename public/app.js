import { choreTitle } from '../shared/templates.js';
import { bindSetup, showSetup } from './setup.js';
import {
  addSheetHtml, bindTasks, planSectionHtml, resetAdd, resetEdit, restoreEditorFocus,
  flushEditor, rememberEditorFocus, roomsSectionHtml, settingsEditing, stopVoice, tasksSectionHtml, trashSectionHtml
} from './tasks.js';
import { attachScenePhoto, bindPhotos, photosSectionHtml, refitPhoto, resetPhotos } from './photos.js';
import { mountChecklist, syncChecklist } from './checklist.js';
import { bindOptions, optionsSectionHtml, peopleSectionHtml } from './options.js';
import { backupSectionHtml, bindBackup, resetBackup } from './backup.js';
import { forgetDevice, lastState, outbox, queue, rememberState, unqueue } from './offline.js';
import { startDevice } from './device.js';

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
  openTap: null,
  choiceTimer: 0,
  undoUntil: 0,
  undoTimer: 0,
  undoVersion: 0,
  undoId: null,
  pending: null,
  fades: new Map(),
  saving: new Set(),
  localStatus: new Map(),
  toast: '',
  toastTimer: 0,
  sheet: null,
  settingsFocus: 'settings-close',
  events: null,
  busy: false,
  missedRefresh: false,
  quiet: false,
  loading: true,
  offline: false,     // the last request couldn't reach the server
  undoOffline: null,  // a chore finished offline that Undo can still take back on this screen
  syncing: false
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayName = (day) => WEEKDAYS[(((day + 4) % 7) + 7) % 7];
const priorityOn = (state) => state?.settings?.priority !== false;
const pushedCount = (task) => (Number.isInteger(task?.pushed) && task.pushed > 0 ? task.pushed : 0);
const pushLabel = (count) => {
  if (count < 1) return '';
  if (count === 1) return 'Pushed off once';
  if (count === 2) return 'Pushed off twice';
  return `Pushed off ${count} times · Highest priority`;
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
const savingNow = () => ui.busy || ui.saving.size > 0 || !!ui.pending || ui.syncing;
// Chore Undo stays valid while only the checklist changes.
const choreVersion = (state) => state?.choreVersion ?? state?.version;

// Online or not, as far as the last request could tell. Coming back online sends what was saved here.
let offlineFrame = 0;
function setOffline(next) {
  if (ui.offline === next) return;
  ui.offline = next;
  if (!next) setTimeout(flushOutbox, 0);
  cancelAnimationFrame(offlineFrame);
  offlineFrame = requestAnimationFrame(() => { if (!ui.loading && ui.state && !ui.sheet) render(); });
}

async function api(path, options = {}) {
  let res;
  try { res = await fetch(path, { credentials: 'same-origin', ...options }); }
  catch {
    setOffline(true);
    const error = new Error('No connection. Check the internet and try again.');
    error.offline = true;
    throw error;
  }
  setOffline(false);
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
  if (ui.undoVersion && choreVersion(next) !== ui.undoVersion) {
    ui.undoUntil = 0;
    ui.undoVersion = 0;
  }
}

function overlayLocal(state) {
  if (!state?.day?.slots) return state;
  for (const [id, status] of ui.localStatus) {
    const slot = state.day.slots.find((item) => item.id === id);
    if (slot) slot.status = status;
  }
  // Chores finished offline stay finished on this screen until they reach the server.
  for (const item of outbox()) {
    if (item.day !== state.today) continue;
    const slot = state.day.slots.find((entry) => entry.id === item.id);
    if (slot && slot.status === item.from) slot.status = item.type === 'later' ? 'later' : 'done';
  }
  return state;
}

// Send chores finished offline, oldest first. One already changed on another device is dropped,
// and so is anything from an earlier day, because the dashboard is about today only.
async function flushOutbox() {
  const items = outbox();
  if (!items.length || ui.syncing || !ui.state) return;
  if (savingNow()) { setTimeout(flushOutbox, 500); return; }
  if (ui.undoOffline != null && Date.now() < ui.undoUntil) { setTimeout(flushOutbox, ui.undoUntil - Date.now() + 100); return; }
  ui.syncing = true;
  let sent = 0, signedOff = false;
  try {
    const now = await api('/api/state');
    for (const item of items) {
      if (item.day === now.today) {
        const body = item.fromLater ? { type: item.type, id: item.id, fromLater: true, day: item.day } : { type: item.type, id: item.id };
        try {
          ui.state = await api('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          sent++;
        } catch (error) {
          if (error.offline || error.status === 401) throw error;
        }
      }
      unqueue(item.id);
    }
    if (!sent) ui.state = now;
  } catch (error) {
    signedOff = error.status === 401;
  } finally {
    ui.syncing = false;
  }
  if (signedOff) { signedOut(); return; }
  if (ui.undoOffline != null && !outbox().some((item) => item.id === ui.undoOffline)) { ui.undoOffline = null; ui.undoUntil = 0; }
  ui.state = overlayLocal(ui.state);
  if (sent) showToast(`Back online. ${sent} saved ${sent === 1 ? 'change' : 'changes'} sent.`);
  render();
  flushMissedRefresh();
}
setInterval(() => { if (outbox().length) flushOutbox(); }, 20000);

function flushMissedRefresh() {
  if (!ui.missedRefresh || savingNow()) return;
  ui.missedRefresh = false;
  refresh();
}

async function refresh() {
  if (savingNow()) {
    ui.missedRefresh = true;
    return;
  }
  try {
    const previous = ui.state;
    const next = await api('/api/state');
    if (savingNow() || previous !== ui.state) {
      if (savingNow()) ui.missedRefresh = true;
      else if (ui.state && next.version !== ui.state.version) refresh();
      return;
    }
    if (next.version === previous?.version) return;
    if (next.today !== previous?.today) ui.fades.clear();
    forgetStaleUndo(next);
    ui.state = overlayLocal(next);
    ui.loading = false;
    listen();
    render();
  } catch (error) {
    if (error.status === 401) signedOut();
  }
  if (!ui.offline && outbox().length) flushOutbox();
}

function listen() {
  if (ui.events) return;
  ui.events = new EventSource('/api/events');
  ui.events.onmessage = () => { refresh(); };
  ui.events.onerror = () => { refresh(); };
}

function signedOut() {
  forgetDevice();
  ui.state = null;
  ui.pin = '';
  ui.loading = false;
  if (ui.events) { ui.events.close(); ui.events = null; }
  render();
}

async function load() {
  try {
    ui.state = overlayLocal(await api('/api/state'));
    listen();
  } catch (error) {
    if (error.status === 401) signedOut();
    else if (error.offline && lastState()) {
      // Open with the last chores this screen saw. Live updates keep trying to reconnect.
      ui.state = overlayLocal(lastState());
      listen();
    } else {
      ui.loading = false;
      app.innerHTML = `<section class="screen wait"><main class="wait-card"><h1>Home Chore Dashboard</h1><p>${esc(error.message)}</p><button class="solid" data-act="retry">Try again</button></main></section>`;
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
  ui.localStatus.set(id, status);
}

let saveQueue = Promise.resolve();
function enqueueSave(work) {
  const run = saveQueue.then(work, work);
  saveQueue = run.catch(() => {});
  return run;
}

// A redraw (another tap, Undo becoming available, or a live update) must not restart a fade.
function startFade(id, type, small) {
  if (reduceMotion()) return;
  const duration = type === 'done' ? 2500 : 450;
  const fade = { start: performance.now(), duration, small };
  ui.fades.set(id, fade);
  setTimeout(() => {
    if (ui.fades.get(id) !== fade) return;
    ui.fades.delete(id);
    if (!ui.sheet) render();
  }, duration);
}

function fadeStyle(fade) {
  return fade ? `style="--duration:${fade.duration}ms;--delay:${fade.start - performance.now()}ms"` : '';
}

async function change(type, id, fromLater = false) {
  if (!ui.state) return;
  if (type === 'undo' && ui.undoOffline != null) {
    // Taken back before it ever reached the server: just forget it here.
    const id = ui.undoOffline, item = outbox().find((entry) => entry.id === id);
    unqueue(id);
    const slot = ui.state.day.slots.find((entry) => entry.id === id);
    if (slot && item) slot.status = item.from;
    ui.fades.delete(id);
    ui.undoOffline = null;
    ui.undoUntil = 0;
    closeChoices();
    render();
    return;
  }
  if (type === 'undo') {
    if (savingNow()) return;
    const before = structuredClone(ui.state);
    closeChoices();
    ui.busy = true;
    ui.pending = { type, id };
    ui.fades.delete(ui.undoId);
    ui.undoUntil = 0;
    render();
    try {
      ui.state = await api('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, version: ui.undoVersion })
      });
      ui.undoVersion = 0;
    } catch (error) {
      ui.state = before;
      ui.undoUntil = 0;
      ui.undoVersion = 0;
      showToast(error.status === 401 ? 'Sign in first.' : (error.message || 'That didn\'t save. The card is back.'));
      if (error.status === 401) signedOut();
      else refresh();
    } finally {
      ui.pending = null;
      ui.busy = false;
      render();
      flushMissedRefresh();
    }
    return;
  }

  if (type !== 'done' && type !== 'later') return;
  if (ui.busy || ui.saving.has(id) || ui.fades.has(id)) return;
  const beforeStatus = ui.state.day.slots.find((item) => item.id === id)?.status;
  if (beforeStatus !== (fromLater ? 'later' : 'open')) return;
  const action = fromLater ? { type, id, fromLater, day: ui.state.today } : { type, id };
  closeChoices();
  localFinish(id, type === 'later' ? 'later' : 'done');
  startFade(id, type, fromLater);
  ui.saving.add(id);
  ui.pending = { type, id };
  ui.undoUntil = 0;
  render();

  try {
    const next = await enqueueSave(() => api('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action)
    }));
    ui.localStatus.delete(id);
    ui.state = overlayLocal(next);
    ui.undoVersion = choreVersion(ui.state);
    ui.undoId = id;
    ui.undoOffline = null;
  } catch (error) {
    ui.localStatus.delete(id);
    if (error.offline && beforeStatus) {
      // No connection: keep the card finished on this screen and send it when the connection is back.
      queue({ type, id, fromLater, day: ui.state.today, from: beforeStatus });
      ui.undoVersion = 0;
      ui.undoOffline = id;
      showToast('No connection. Saved on this screen. It sends when the connection is back.');
      return;
    }
    ui.fades.delete(id);
    const slot = ui.state?.day?.slots?.find((item) => item.id === id);
    if (slot && beforeStatus) slot.status = beforeStatus;
    ui.undoUntil = 0;
    ui.undoVersion = 0;
    showToast(error.status === 401 ? 'Sign in first.' : (error.message || 'That didn\'t save. The card is back.'));
    if (error.status === 401) signedOut();
    else refresh();
  } finally {
    ui.saving.delete(id);
    if (!ui.saving.size) {
      ui.pending = null;
      if (ui.undoOffline === id || (ui.undoVersion && choreVersion(ui.state) === ui.undoVersion)) showUndo();
    }
    render();
    flushMissedRefresh();
  }
}

function cardHtml(state, slot) {
  const task = taskById(state, slot.id);
  if (!task) return '';
  const fade = ui.fades.get(slot.id);
  const fading = slot.status !== 'open' && fade && !fade.small;
  const gone = slot.status !== 'open' && !fading;
  const selected = ui.selected === slot.id && slot.status === 'open';
  const who = personName(state, task);
  const minutes = state.settings.time && task.min ? `About ${task.min} min` : '';
  const tone = Math.abs(task.room || task.id) % 4;
  const pushed = pushedCount(task);
  const showPriority = priorityOn(state) && slot.status === 'open' && pushed > 0;
  const level = showPriority ? Math.min(pushed, 3) : 0;
  const note = showPriority ? pushLabel(pushed) : '';
  const title = choreTitle(state, task);
  const aria = [title, title === task.name && roomName(state, task.room), who, minutes, note].filter(Boolean).join('. ');
  const hidden = slot.status !== 'open';
  return `<article class="card ${slot.status}${gone ? ' gone' : ''}${fading ? ' fading' : ''}${level ? ` priority-${level}` : ''}" data-id="${task.id}" data-tone="${tone}" data-priority="${level}" ${fading ? fadeStyle(fade) : ''}${hidden ? ' aria-hidden="true"' : ''}>
    <div class="meta">
      ${who ? `<div class="label-row"><span class="who">${esc(who)}</span></div>` : ''}
      <h2>${esc(title)}</h2>
      ${minutes ? `<p class="num">${esc(minutes)}</p>` : ''}
      ${note ? `<p class="push-note num">${esc(note)}</p>` : ''}
    </div>
    ${fading && slot.status === 'done' ? '<strong class="praise">Good job!</strong>' : ''}
    ${hidden ? '' : selected ? `<div class="choices">
      <button class="choice done" type="button" data-act="done" data-id="${task.id}">Done</button>
      <button class="choice later" type="button" data-act="later" data-id="${task.id}">Do tomorrow</button>
    </div>` : `<button class="card-hit" type="button" data-act="pick" data-id="${task.id}" aria-label="${esc(state.settings.oneTap ? `Done: ${aria}` : aria)}"></button>`}
  </article>`;
}

function renderLogin() {
  const dots = ui.pin ? '•'.repeat(ui.pin.length) : 'PIN';
  app.innerHTML = `<section class="screen login">
    <main class="login-card">
    <form id="login-form">
      <h1>Home chores</h1>
      <p>Enter the household PIN to open today’s cards.</p>
      <div class="pin-dots num" aria-live="polite">${esc(dots)}</div>
      <label class="sr-only" for="pin-input">Household PIN</label>
      <input class="pin-entry num" id="pin-input" type="text" inputmode="numeric" autocomplete="one-time-code" value="${esc(ui.pin)}" spellcheck="false">
      <div class="pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-digit="${n}">${n}</button>`).join('')}
        <button type="button" data-digit="clear">Clear</button>
        <button type="button" data-digit="0">0</button>
        <button type="button" data-digit="back">⌫</button>
        <button class="wide" type="submit">Unlock</button>
      </div>
      <p class="msg" aria-live="polite">${esc(ui.loginError)}</p>
    </form>
    </main>
  </section>`;
}

function renderWait(title, copy) {
  app.innerHTML = `<section class="screen wait"><main class="wait-card"><h1>${esc(title)}</h1><p>${esc(copy)}</p></main></section>`;
}

function applyChoiceSplits() {
  // On the fixed tablet grid, shrink only titles that would clip a name or priority note.
  // Reset on rotation so they can grow again. Phone cards grow with their content.
  const titles = [...app.querySelectorAll('.board .card .meta h2')];
  for (const title of titles) title.style.fontSize = '';
  if (matchMedia('(min-width: 600px) and (min-height: 501px)').matches) {
    for (let pass = 0; pass < 8; pass++) {
      const changes = [];
      for (const title of titles) {
        const card = title.closest('.card');
        if (card.scrollHeight <= card.clientHeight) continue;
        const size = parseFloat(getComputedStyle(title).fontSize);
        if (size > 16) changes.push([title, Math.max(16, Math.floor(size * 0.88))]);
      }
      if (!changes.length) break;
      for (const [title, size] of changes) title.style.fontSize = size + 'px';
    }
  }
  // Per card: left/right when square or wider; top/bottom only when clearly taller.
  // A 5% margin keeps nearly-square cards on the left/right split.
  app.querySelectorAll('.board .card').forEach((card) => {
    const box = card.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    card.classList.toggle('split-stack', box.height > box.width * 1.05);
  });
}

let splitFrame = 0;
function scheduleChoiceSplits() {
  if (splitFrame) return;
  splitFrame = requestAnimationFrame(() => {
    splitFrame = 0;
    applyChoiceSplits();
  });
}

function toastHtml() {
  return `<div class="toast" role="status" aria-live="polite" aria-atomic="true">${esc(ui.toast)}</div>`;
}

function postponedHtml(state, open) {
  const items = state.day.slots.filter(slot => slot.status === 'later' || ui.fades.get(slot.id)?.small);
  if (!items.length) return '';
  return `<details class="postponed" ${open ? 'open' : ''}>
    <summary id="postponed-toggle">Pushed to tomorrow <b class="num">${items.filter(slot => slot.status === 'later').length}</b></summary>
    <ul>${items.map(({ id }) => {
      const task = taskById(state, id);
      if (!task) return '';
      const fade = ui.fades.get(id);
      const title = esc(choreTitle(state, task));
      return fade?.small ? `<li class="fading" ${fadeStyle(fade)}>Good job!</li>` :
        `<li><span>${title}</span>
          <button type="button" class="solid" data-act="finish-later" data-id="${id}"
            aria-label="Done, ${title}" ${fade || ui.saving.has(id) ? 'disabled' : ''}>Done</button></li>`;
    }).join('')}</ul>
  </details>`;
}

function renderWeek() {
  const state = ui.state;
  const scroll = app.querySelector('.week')?.scrollTop || 0;
  const completed = new Set(state.day.slots.filter(s => s.status === 'done').map(s => s.id));
  const date = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  app.innerHTML = `<section class="screen settings week">
    <header class="top"><button type="button" class="tool" data-act="today">‹ Today</button><h1>My Week</h1></header>
    <main class="settings-list grid-24">${state.plan.map((ids, index) => {
      const tasks = ids.filter(id => index || !completed.has(id)).map(id => taskById(state, id)).filter(Boolean);
      return `<section class="settings-block">
        <h2 class="num">${planDayLabel(state, index)} · ${date.format((state.today + index) * 86400000)}</h2>
        ${tasks.length ? `<ul>${tasks.map(task => `<li><strong>${esc(choreTitle(state, task))}</strong>
          <span>${esc([roomName(state, task.room), personName(state, task)].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul>` : '<p>No chores left</p>'}
      </section>`;
    }).join('')}</main>
  </section>`;
  app.querySelector('.week').scrollTop = scroll;
  app.querySelector('[data-act=today]').focus({ preventScroll: true });
}

function renderDash() {
  const state = ui.state;
  // A refill after postponing can leave more placeholders than the grid supports.
  let slots = state.day.slots || [];
  if (slots.length > 12) slots = slots.filter((slot) => slot.status === 'open' || ui.fades.has(slot.id));
  const remaining = openSlots(state).length;
  const undo = Date.now() < ui.undoUntil && (ui.undoOffline != null || (ui.undoVersion && choreVersion(ui.state) === ui.undoVersion));
  const waiting = outbox().length;
  const photo = state.photo?.id && (state.photos || []).includes(state.photo.id);
  const framed = !!photo && !remaining && ![...ui.fades.values()].some(f => !f.small);
  const before = app.querySelector('.screen.dash');
  const menu = before?.querySelector('.postponed');
  const listScroll = menu?.querySelector('ul')?.scrollTop || 0;
  const opening = framed && !before?.classList.contains('framed');
  const from = opening ? app.querySelector('.board-wrap')?.getBoundingClientRect() : null;
  if (!framed) ui.quiet = false;
  const scrollTop = app.querySelector('.board-wrap')?.scrollTop || 0;
  app.innerHTML = `<section class="screen dash${framed ? ' framed' : ''}${framed && ui.quiet ? ' quiet' : ''}">
    ${state.volatile ? '<p class="banner" role="status">This copy has no permanent storage, so chores and photos will be lost on the next deploy.</p>' : ''}
    <header class="top">
      <button class="tool week-toggle" type="button" data-act="week">My Week</button>
      <div class="brand">Home chores</div>
      ${ui.offline ? `<span class="offline-pill" role="status">Offline${waiting ? ` · ${waiting} to send` : ''}</span>` : ''}
      <div class="tools">
        <button class="tool undo" type="button" data-act="undo" ${undo ? '' : 'hidden'}>Undo</button>
        <button class="tool" type="button" data-act="sheet" data-sheet="add">Add task</button>
        <button class="tool" type="button" data-act="sheet" data-sheet="settings">Settings</button>
      </div>
    </header>
    <main class="board-wrap">
      <div class="scene ${remaining ? '' : 'show'}" ${remaining ? '' : 'role="status"'}>
        <div>
          <h2>No more chores today.</h2>
          <p>You’re free.</p>
        </div>
      </div>
      <div class="board" data-n="${Math.max(slots.length, 1)}">
        ${slots.map((slot) => cardHtml(state, slot)).join('')}
      </div>
    </main>
    ${postponedHtml(state, menu?.open)}
    ${ui.sheet === 'add' ? addSheetHtml(state, esc) : ''}
    ${toastHtml()}
  </section>`;
  const list = app.querySelector('.postponed ul');
  if (list) list.scrollTop = listScroll;
  applyChoiceSplits();
  app.querySelector('.board-wrap').scrollTop = scrollTop;
  attachScenePhoto(app, state);
  if (opening && from && !reduceMotion()) {
    // The frame opens out from where the board was.
    const scene = app.querySelector('.scene');
    scene?.style.setProperty('--from', `inset(${Math.round(from.top)}px ${Math.round(innerWidth - from.right)}px ${Math.round(innerHeight - from.bottom)}px ${Math.round(from.left)}px round 34px)`);
    scene?.classList.add('opening');
  }
  frameTimer(framed);
}

// In frame mode the header fades after 8 seconds. A touch or a key brings it back.
let quietTimer = 0;
function frameTimer(framed) {
  if (!framed) { clearTimeout(quietTimer); quietTimer = 0; return; }
  if (ui.quiet || quietTimer) return;
  quietTimer = setTimeout(() => {
    quietTimer = 0;
    const dash = app.querySelector('.screen.dash.framed');
    if (!dash || ui.sheet) return;
    if (dash.querySelector('.postponed[open]')) { frameTimer(true); return; }
    ui.quiet = true;
    dash.classList.add('quiet');
  }, 8000);
}
function wakeFrame() {
  const dash = app.querySelector('.screen.dash.framed');
  if (!dash) return;
  ui.quiet = false;
  dash.classList.remove('quiet');
  clearTimeout(quietTimer);
  quietTimer = 0;
  frameTimer(true);
}

function planDayLabel(state, index) {
  if (index === 0) return 'Today';
  if (index === 1) return 'Tomorrow';
  return weekdayName((state.today || 0) + index);
}

function renderSettings() {
  const state = ui.state;
  app.innerHTML = `<section class="screen settings">
    <header class="top">
      <div class="brand">Settings</div>
      <div class="tools">
        <button class="tool" id="settings-close" type="button" data-act="sheet-close">Close</button>
      </div>
    </header>
    <div class="settings-shell grid-24">
      <p class="settings-note">Settings save as soon as you change them. Close just leaves this screen.</p>
      <nav class="settings-jumps" aria-label="Jump to settings">
        ${['Plan', 'Tasks', 'Rooms', 'Photos', 'People', 'Options', 'Backup'].map((name) =>
          `<button type="button" class="ghost" data-act="jump" data-section="${name.toLowerCase()}-heading">${name}</button>`).join('')}
      </nav>
      <main class="settings-list">
      ${planSectionHtml(state, esc, planDayLabel, taskById)}
      ${tasksSectionHtml(state, esc)}
      ${roomsSectionHtml(state, esc)}
      ${photosSectionHtml(state, esc)}
      ${peopleSectionHtml(state, esc)}
      ${optionsSectionHtml(state, esc, trashSectionHtml(state, esc))}
      ${backupSectionHtml(state, esc)}
      </main>
    </div>
    ${toastHtml()}
  </section>`;
}

function captureFocus() {
  const el = document.activeElement;
  if (!el || el === document.body || !app.contains(el)) return '';
  if (el.id) return `#${CSS.escape(el.id)}`;
  if (el.dataset?.act) {
    const id = el.dataset.id != null ? `[data-id="${el.dataset.id}"]` : '';
    const sheet = el.dataset.sheet ? `[data-sheet="${el.dataset.sheet}"]` : '';
    return `[data-act="${el.dataset.act}"]${id}${sheet}`;
  }
  if (el.dataset?.digit) return `[data-digit="${el.dataset.digit}"]`;
  if (el.dataset?.setup) {
    const value = el.dataset.value != null ? `[data-value="${el.dataset.value}"]` : '';
    return `[data-setup="${el.dataset.setup}"]${value}`;
  }
  if (el.dataset?.s3) {
    const id = el.dataset.id != null ? `[data-id="${el.dataset.id}"]` : '';
    const value = el.dataset.value != null ? `[data-value="${el.dataset.value}"]` : '';
    return `[data-s3="${el.dataset.s3}"]${id}${value}`;
  }
  return '';
}

function restoreFocus(selector) {
  if (!selector) return;
  const next = app.querySelector(selector);
  if (next && !next.disabled && next.getAttribute('tabindex') !== '-1' && !next.closest('[aria-hidden="true"]')) {
    next.focus();
  }
}

function render() {
  if (!ui.offline) rememberState(ui.state);
  rememberEditorFocus();
  const keep = captureFocus();
  // The checklist floats over the dashboard only. Add task covers it, so it can't be reached behind the sheet.
  const onDash = !ui.loading && !!ui.state?.ready && (!ui.sheet || ui.sheet === 'add');
  syncChecklist(ui.state, { visible: onDash, blocked: ui.sheet === 'add' });
  const pinTyping = document.activeElement?.id === 'pin-input';
  if (ui.loading) {
    renderWait('Home chores', 'Loading today’s cards.');
    return;
  }
  if (!ui.state) {
    renderLogin();
    if (pinTyping) restoreFocus('#pin-input');
    else if (keep && keep !== '#pin-input') restoreFocus(keep);
    return;
  }
  if (!ui.state.ready) {
    ui.sheet = null;
    showSetup(app, esc);
    return;
  }
  if (ui.sheet === 'week') { renderWeek(); return; }
  if (ui.sheet === 'settings') {
    const scroller = app.querySelector('.screen.settings');
    const scrollTop = scroller ? scroller.scrollTop : 0;
    renderSettings();
    const fresh = app.querySelector('.screen.settings');
    if (fresh && scrollTop) fresh.scrollTop = scrollTop;
    if (restoreEditorFocus()) {
      ui.settingsFocus = '';
      return;
    }
    restoreFocus(ui.settingsFocus ? `#${CSS.escape(ui.settingsFocus)}` : keep);
    ui.settingsFocus = '';
    return;
  }
  renderDash();
  if (ui.sheet === 'add') {
    if (restoreEditorFocus()) return;
    const added = document.getElementById('add-close');
    if (added) { added.focus(); return; }
    if (!keep) {
      const name = document.getElementById('add-task-name');
      if (name) { name.focus(); return; }
    }
  }
  if (ui.selected) {
    const done = app.querySelector(`.choice.done[data-id="${ui.selected}"]`);
    if (done && (!keep || keep.includes('data-act="pick"'))) {
      done.focus();
      return;
    }
  }
  restoreFocus(keep);
}

function addDigit(digit) {
  if (digit === 'clear') ui.pin = '';
  else if (digit === 'back') ui.pin = ui.pin.slice(0, -1);
  else if (ui.pin.length < 32) ui.pin += digit;
  render();
}

function accidentalChoiceTap(event) {
  if (!ui.openTap) return Date.now() < ui.ignoreUntil;
  const dt = Date.now() - ui.openTap.t;
  if (dt >= 250) return false;
  if (event.detail === 0) return dt < 80;
  const dist = Math.hypot(event.clientX - ui.openTap.x, event.clientY - ui.openTap.y);
  return dist < 28;
}

app.addEventListener('click', (event) => {
  const menu = app.querySelector('.postponed');
  if (menu && !menu.contains(event.target)) menu.open = false;
  if (event.target.closest('.postponed summary')) {
    if (ui.selected) { event.preventDefault(); menu.open = !menu.open; closeChoices(); render(); }
    return;
  }
  const target = event.target.closest('[data-act], [data-digit], .card.open');
  if (event.target.closest('.sheet') && event.target.classList.contains('sheet')) {
    stopVoice();
    ui.sheet = null;
    render();
    return;
  }
  if (event.target.closest('[data-s3]')) return;
  if (ui.sheet === 'add' && event.target.closest('.panel') && !event.target.closest('[data-act="sheet-close"]')) return;
  if (!target) {
    if (ui.selected) { closeChoices(); render(); }
    return;
  }
  if (target.dataset.digit) {
    addDigit(target.dataset.digit);
    return;
  }
  const act = target.dataset.act;
  if (act === 'week' || act === 'today') {
    closeChoices();
    ui.sheet = act === 'week' ? 'week' : null;
    render();
    return;
  }
  if (act === 'finish-later') { change('done', Number(target.dataset.id), true); return; }
  if (act === 'retry') { load(); return; }
  if (act === 'jump') {
    document.getElementById(target.dataset.section)?.scrollIntoView({ block: 'start' });
    return;
  }
  if (act === 'sheet') {
    if (!ui.state?.ready) return;
    ui.sheet = target.dataset.sheet;
    ui.settingsFocus = 'settings-close';
    closeChoices();
    if (ui.sheet === 'add') resetAdd();
    if (ui.sheet === 'settings') { resetEdit(); resetPhotos(); resetBackup(); }
    render();
    return;
  }
  if (act === 'sheet-close') {
    stopVoice();
    flushEditor().then((saved) => {
      if (saved === false) { render(); return; }
      ui.sheet = null;
      resetEdit();
      render();
    });
    return;
  }
  if (act === 'undo') { change('undo'); return; }
  if (act === 'done' || act === 'later') {
    if (accidentalChoiceTap(event)) return;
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
  ui.openTap = { x: event.clientX, y: event.clientY, t: Date.now() };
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
  const dots = app.querySelector('.pin-dots');
  if (dots) dots.textContent = ui.pin ? '•'.repeat(ui.pin.length) : 'PIN';
  if (event.target.value !== ui.pin) event.target.value = ui.pin;
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (app.querySelector('dialog[open]')) return;
    const menu = app.querySelector('.postponed[open]');
    if (menu) { menu.open = false; menu.querySelector('summary').focus(); return; }
    if (settingsEditing()) {
      flushEditor().then((saved) => {
        if (saved === false) { render(); return; }
        resetEdit();
        render();
      });
      return;
    }
    stopVoice();
    ui.sheet = null;
    closeChoices();
    render();
  }
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('pageshow', () => { refresh(); });
window.addEventListener('online', () => { refresh(); });
window.addEventListener('resize', scheduleChoiceSplits);
window.addEventListener('resize', refitPhoto);
document.addEventListener('pointerdown', wakeFrame, true);
document.addEventListener('keydown', wakeFrame, true);
window.addEventListener('orientationchange', scheduleChoiceSplits);
document.fonts?.addEventListener('loadingdone', scheduleChoiceSplits);

bindSetup(app, {
  esc,
  api,
  render,
  onReady(state) {
    ui.state = state;
    ui.loading = false;
    listen();
    render();
  },
  onAuth: signedOut
});

bindPhotos(app, {
  api,
  render,
  getState: () => ui.state,
  setState(state) { ui.state = overlayLocal(state); },
  onAuth: signedOut,
  showToast,
  setFocus(id) { ui.settingsFocus = id; },
  isBusy: savingNow,
  setBusy(value) { ui.busy = value; },
  flushMissedRefresh
});

bindTasks(app, {
  api,
  render,
  getState: () => ui.state,
  setState(state) { ui.state = state; },
  onAuth: signedOut,
  showToast,
  setFocus(id) { ui.settingsFocus = id; },
  isBusy: savingNow,
  setBusy(value) { ui.busy = value; },
  flushMissedRefresh
});

const settingsHelpers = {
  api,
  render,
  getState: () => ui.state,
  setState(state) { ui.state = overlayLocal(state); },
  onAuth: signedOut,
  showToast,
  setFocus(id) { ui.settingsFocus = id; },
  isBusy: savingNow,
  setBusy(value) { ui.busy = value; },
  flushMissedRefresh
};
bindBackup(app, settingsHelpers);

bindOptions(app, settingsHelpers);

mountChecklist({
  post: (action) => api('/api/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action)
  }),
  setState(next) {
    // A chore save in flight wins. Its own refresh brings the checklist change along.
    if (savingNow()) { ui.missedRefresh = true; return; }
    if (next.today !== ui.state?.today) ui.fades.clear();
    forgetStaleUndo(next);
    ui.state = overlayLocal(next);
    render();
  },
  onAuth: signedOut,
  showToast(message) { showToast(message); render(); },
  onLayout: scheduleChoiceSplits
});

startDevice();
render();
load();
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
