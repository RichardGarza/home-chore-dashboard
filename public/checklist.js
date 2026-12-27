// The checklist: one-off reminders, kept apart from chores.
// It lives outside #app, so the dashboard's redraws never wipe what is being typed or said.
// Closed, it is a small button in the bottom-right corner. With items, it opens into a short list.
// Checking an item off fades it, then removes it for every device. A second tap during the fade keeps it.

const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
const CHECK_DELAY = 1200;
const MIN_KEY = 'checklist-minimized';

let hooks = null;
let root, list, form, input, voiceBtn, addBtn, fab, badge, title;
const local = {
  notes: [],
  seen: -1,          // the newest state version the list came from
  adding: [],        // {key, text} waiting for the server
  removing: new Set(),
  checking: new Map(), // id -> timer
  composing: false,  // opened from the button with nothing on the list yet
  minimized: false,
  visible: false,
  listening: false
};
let recognition = null;
let tempKey = 0;

const readMin = () => { try { return localStorage.getItem(MIN_KEY) === '1'; } catch { return false; } };
const saveMin = (on) => { try { localStorage.setItem(MIN_KEY, on ? '1' : '0'); } catch { /* private mode */ } };

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids);
  return node;
}

export function mountChecklist(options) {
  hooks = options;
  local.minimized = readMin();
  fab = el('button', { class: 'cl-fab', type: 'button', 'aria-label': 'Checklist', 'aria-expanded': 'false', 'aria-controls': 'cl-panel' },
    el('span', { class: 'cl-emoji', 'aria-hidden': 'true', text: '📝' }),
    badge = el('span', { class: 'cl-badge', hidden: true }));
  title = el('h2', { id: 'cl-title', text: 'To-do' });
  const hide = el('button', { class: 'cl-hide', type: 'button', 'aria-label': 'Hide checklist', text: 'Hide' });
  list = el('ul', { class: 'cl-list', 'aria-labelledby': 'cl-title' });
  input = el('input', {
    id: 'cl-input', type: 'text', maxLength: 100, autocomplete: 'off', enterKeyHint: 'done',
    placeholder: 'Add a reminder'
  });
  const inputLabel = el('label', { class: 'sr-only', for: 'cl-input', text: 'New reminder' });
  voiceBtn = Speech ? el('button', { class: 'cl-voice', type: 'button', 'aria-pressed': 'false', 'aria-label': 'Say a reminder', text: '🎤' }) : null;
  addBtn = el('button', { class: 'cl-add', type: 'submit', text: 'Add', disabled: true });
  form = el('form', { class: 'cl-form', autocomplete: 'off' }, inputLabel, input, ...(voiceBtn ? [voiceBtn] : []), addBtn);
  const live = el('p', { class: 'cl-live', id: 'cl-live', 'aria-live': 'polite' });
  const panel = el('section', { class: 'cl-panel', id: 'cl-panel', 'aria-labelledby': 'cl-title' },
    el('div', { class: 'cl-head' }, el('span', { class: 'cl-emoji', 'aria-hidden': 'true', text: '📝' }), title, hide),
    list, form, live);
  root = el('div', { id: 'checklist', class: 'checklist', hidden: true }, panel, fab);
  document.body.append(root);

  fab.addEventListener('click', () => {
    local.minimized = false; saveMin(false);
    if (!shown().length) local.composing = true;
    draw();
    input.focus();
  });
  hide.addEventListener('click', () => {
    stopListening();
    if (shown().length) { local.minimized = true; saveMin(true); }
    local.composing = false;
    draw();
    fab.focus();
  });
  input.addEventListener('input', () => { addBtn.disabled = !input.value.trim(); });
  form.addEventListener('submit', (event) => { event.preventDefault(); add(); });
  voiceBtn?.addEventListener('click', toggleListening);
  list.addEventListener('change', (event) => {
    const box = event.target.closest('input[type=checkbox]');
    if (box) toggleCheck(Number(box.dataset.id), box.checked);
  });
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    hide.click();
  });
  // Opened by accident with nothing typed: a tap anywhere else puts the button back.
  document.addEventListener('pointerdown', (event) => {
    if (!local.composing || root.contains(event.target) || input.value.trim() || shown().length) return;
    local.composing = false;
    stopListening();
    draw();
  }, true);
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--note-h', `${Math.ceil(panel.getBoundingClientRect().height)}px`);
    hooks.onLayout?.();
  }).observe(panel);
}

// Called on every dashboard redraw with the newest state the screen has.
export function syncChecklist(state, { visible, blocked }) {
  if (!root) return;
  if (state && Number(state.version) >= local.seen) {
    local.seen = Number(state.version);
    setNotes(state.notes);
  }
  local.visible = !!visible;
  root.inert = !!blocked;
  if (!visible || blocked) stopListening();
  draw();
}

function setNotes(notes) {
  local.notes = Array.isArray(notes) ? notes : [];
  for (const id of local.removing) if (!local.notes.some((n) => n.id === id)) local.removing.delete(id);
}

function fromServer(next) {
  local.seen = Number(next.version);
  setNotes(next.notes);
  hooks.setState(next);
}

const shown = () => [
  ...local.notes.filter((n) => !local.removing.has(n.id)),
  ...local.adding.map((a) => ({ id: a.key, text: a.text, temp: true }))
];

function draw() {
  const items = shown();
  const open = local.visible && (items.length ? !local.minimized : local.composing);
  root.hidden = !local.visible;
  root.classList.toggle('open', open);
  document.body.classList.toggle('checklist-on', local.visible);
  document.body.classList.toggle('checklist-open', open);
  fab.hidden = open;
  fab.setAttribute('aria-expanded', String(open));
  fab.setAttribute('aria-label', items.length ? `Checklist, ${items.length} item${items.length === 1 ? '' : 's'}` : 'Checklist. Add a reminder');
  badge.hidden = !items.length;
  badge.textContent = items.length ? String(items.length) : '';
  if (voiceBtn) {
    voiceBtn.classList.toggle('on', local.listening);
    voiceBtn.setAttribute('aria-pressed', String(local.listening));
    voiceBtn.setAttribute('aria-label', local.listening ? 'Stop listening' : 'Say a reminder');
  }
  input.placeholder = local.listening ? 'Listening…' : 'Add a reminder';
  addBtn.disabled = !input.value.trim();
  drawList(items);
  if (!open && root.contains(document.activeElement) && document.activeElement !== fab) fab.focus({ preventScroll: true });
}

function drawList(items) {
  const focused = document.activeElement?.closest?.('.cl-list input')?.dataset.id;
  const scroll = list.scrollTop;
  list.replaceChildren(...items.map((note) => {
    const checking = local.checking.has(note.id);
    const box = el('input', { type: 'checkbox', checked: checking, disabled: !!note.temp });
    box.dataset.id = String(note.id);
    return el('li', { class: `cl-item${checking ? ' checking' : ''}${note.temp ? ' saving' : ''}` },
      el('label', {}, box, el('span', { class: 'cl-box', 'aria-hidden': 'true' }), el('span', { class: 'cl-text', text: note.text })));
  }));
  list.hidden = !items.length;
  list.scrollTop = scroll;
  if (focused) list.querySelector(`input[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

async function add() {
  const text = input.value.trim();
  if (!text) return;
  stopListening();
  const key = `new-${++tempKey}`;
  local.adding.push({ key, text });
  input.value = '';
  draw();
  list.lastElementChild?.scrollIntoView({ block: 'nearest' });
  try {
    fromServer(await hooks.post({ type: 'addNote', text }));
    const live = document.getElementById('cl-live');
    if (live) live.textContent = 'Reminder added.';
  } catch (error) {
    if (!input.value.trim()) input.value = text;
    fail(error, 'That reminder didn’t save. Try again.');
  } finally {
    local.adding = local.adding.filter((a) => a.key !== key);
    draw();
  }
}

function toggleCheck(id, on) {
  const timer = local.checking.get(id);
  if (!on) {
    // Tapped again before it went away: keep it.
    clearTimeout(timer);
    local.checking.delete(id);
    draw();
    return;
  }
  if (timer) return;
  local.checking.set(id, setTimeout(() => finish(id), CHECK_DELAY));
  draw();
}

async function finish(id) {
  local.checking.delete(id);
  local.removing.add(id);
  if (!shown().length && !input.value.trim() && !root.contains(document.activeElement)) local.composing = false;
  draw();
  try {
    fromServer(await hooks.post({ type: 'checkNote', id }));
    const live = document.getElementById('cl-live');
    if (live) live.textContent = 'Reminder checked off.';
  } catch (error) {
    local.removing.delete(id);
    fail(error, 'That didn’t save. The item is back.');
  }
  if (!shown().length && document.activeElement !== input) local.composing = false;
  draw();
}

function fail(error, message) {
  if (error.status === 401) { hooks.onAuth(); return; }
  hooks.showToast(error.message || message);
}

function toggleListening() {
  if (local.listening) { stopListening(); draw(); return; }
  if (!Speech) return;
  const before = input.value.trim();
  try {
    recognition = new Speech();
    recognition.lang = navigator.language || 'en-US';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (result) => {
      const said = [...result.results].map((item) => item[0]?.transcript || '').join(' ').trim();
      input.value = [before, said].filter(Boolean).join(' ').slice(0, 100);
      addBtn.disabled = !input.value.trim();
    };
    recognition.onerror = (event) => {
      if (event.error !== 'aborted' && event.error !== 'no-speech') hooks.showToast('Voice didn’t work. Type it, or use the keyboard microphone.');
      stopListening();
      draw();
    };
    recognition.onend = () => { recognition = null; local.listening = false; draw(); if (input.value.trim()) addBtn.focus(); };
    recognition.start();
    local.listening = true;
  } catch {
    recognition = null;
    local.listening = false;
    hooks.showToast('Voice didn’t start. Type the reminder instead.');
  }
  draw();
}

export function stopListening() {
  local.listening = false;
  if (!recognition) return;
  const r = recognition;
  recognition = null;
  try { r.onresult = null; r.onerror = null; r.onend = null; r.stop(); } catch { /* already stopped */ }
}
