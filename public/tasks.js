import { FREQS, TYPES, FLOORS, DAYS, freqName } from '/shared/templates.js';

export const MAX_ROOMS = 20;
export const MAX_PER_DAY = 12;

const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;

const add = {
  name: '',
  room: 0,
  every: null,
  error: '',
  busy: false,
  firstUp: null,
  listening: false,
  voiceNote: ''
};

const edit = {
  kind: null,
  id: null,
  name: '',
  room: 0,
  every: null,
  type: 'common',
  floor: 'hard',
  basket: false,
  error: '',
  busy: false,
  confirm: false
};

let recognition = null;

const needsFloor = (room) => room.type === 'bedroom' || room.type === 'common';
const weekdayName = (day) => DAYS[(((day + 4) % 7) + 7) % 7];

function whenLabel(state, task) {
  if (task.fix != null) return `Every ${DAYS[state.settings.trash] || DAYS[task.fix]}`;
  return freqName(task.every);
}

function firstUpText(state, firstUp) {
  if (firstUp >= 7) return 'This week is full. The chore will be due next week.';
  if (firstUp === 0) return 'This first comes up today.';
  if (firstUp === 1) return 'This first comes up tomorrow.';
  return `This first comes up on ${weekdayName((state.today || 0) + firstUp)}.`;
}

function freqButtons(esc, selected, action) {
  return `<div class="freq-grid" role="group" aria-label="How often">
    ${FREQS.map(([value, label]) => `<button class="pick${selected === value ? ' on' : ''}" type="button" data-s3="${action}" data-value="${value}" aria-pressed="${selected === value}">${esc(label)}</button>`).join('')}
  </div>`;
}

function roomButtons(state, esc, selected, action) {
  const rooms = [{ id: 0, name: 'Whole home' }, ...state.rooms];
  return `<div class="room-picks" role="group" aria-label="Room">
    ${rooms.map((room) => `<button class="pick${selected === room.id ? ' on' : ''}" type="button" data-s3="${action}" data-value="${room.id}" aria-pressed="${selected === room.id}">${esc(room.name)}</button>`).join('')}
  </div>`;
}

export function speechSupported() {
  return !!Speech;
}

export function resetAdd() {
  stopVoice();
  add.name = '';
  add.room = 0;
  add.every = null;
  add.error = '';
  add.busy = false;
  add.firstUp = null;
  add.listening = false;
  add.voiceNote = speechSupported() ? '' : 'This browser has no speech button. Type the name, or use the keyboard microphone.';
}

export function resetEdit() {
  edit.kind = null;
  edit.id = null;
  edit.name = '';
  edit.room = 0;
  edit.every = null;
  edit.type = 'common';
  edit.floor = 'hard';
  edit.basket = false;
  edit.error = '';
  edit.busy = false;
  edit.confirm = false;
}

export function settingsEditing() {
  return !!edit.kind;
}

export function stopVoice() {
  add.listening = false;
  if (!recognition) return;
  try { recognition.onresult = null; recognition.onerror = null; recognition.onend = null; recognition.stop(); } catch { /* already stopped */ }
  recognition = null;
}

export function addSheetHtml(state, esc) {
  if (add.firstUp != null) {
    return `<div class="sheet">
      <div class="panel add-panel" role="dialog" aria-modal="true" aria-labelledby="add-title">
        <h2 id="add-title">Task added</h2>
        <p class="add-result" role="status">${esc(firstUpText(state, add.firstUp))}</p>
        <div class="sheet-actions">
          <button class="ghost" type="button" data-s3="add-another">Add another</button>
          <button class="solid" id="add-close" type="button" data-act="sheet-close">Close</button>
        </div>
      </div>
    </div>`;
  }
  const voice = speechSupported()
    ? `<button class="voice${add.listening ? ' on' : ''}" id="add-voice" type="button" data-s3="add-voice" aria-pressed="${add.listening}">${add.listening ? 'Listening…' : 'Say the name'}</button>`
    : '';
  return `<div class="sheet">
    <form class="panel add-panel" id="add-task-form" role="dialog" aria-modal="true" aria-labelledby="add-title">
      <h2 id="add-title">Add task</h2>
      <p>Say or type the name, then tap how often. Room is optional.</p>
      <label class="field">
        <span>Task name</span>
        <input id="add-task-name" maxlength="60" autocomplete="off" value="${esc(add.name)}" aria-label="Task name">
      </label>
      ${voice}
      ${add.voiceNote ? `<p class="hint">${esc(add.voiceNote)}</p>` : ''}
      <fieldset class="choice-set">
        <legend>Room</legend>
        ${roomButtons(state, esc, add.room, 'add-room')}
      </fieldset>
      <fieldset class="choice-set">
        <legend>How often</legend>
        ${freqButtons(esc, add.every, 'add-freq')}
      </fieldset>
      <p class="form-error" role="alert">${esc(add.error)}</p>
      <div class="sheet-actions">
        <button class="ghost" type="button" data-act="sheet-close">Close</button>
        <button class="solid" type="submit" ${add.busy || !add.name.trim() || add.every == null ? 'disabled' : ''}>${add.busy ? 'Saving…' : 'Add task'}</button>
      </div>
    </form>
  </div>`;
}

function limitNote(state) {
  const load = Number(state.load) || 0;
  const week = Math.round(load * 10) / 10;
  const enough = state.settings.max * 7 >= load;
  const suggest = Math.min(MAX_PER_DAY, Math.max(1, Math.ceil(load / 7)));
  if (enough) return `That’s enough for this home. The list is about ${week} chores a week.`;
  return `This home needs about ${week} chores a week. Try ${suggest} a day.`;
}

export function planSectionHtml(state, esc, planDayLabel, taskById) {
  const days = state.plan || [];
  const load = Number(state.load) || 0;
  const enough = state.settings.max * 7 >= load;
  return `<section class="settings-block" aria-labelledby="plan-heading">
    <h2 id="plan-heading">7-day plan</h2>
    <p>Today and the next six days, up to ${esc(state.settings.max)} chores a day. Changing the limit saves right away.</p>
    <div class="limit-row">
      <div>
        <h3 id="limit-label">Chores a day at most</h3>
        <p id="limit-help">The app spreads the rest over the week so no day goes over this number. The highest limit is ${MAX_PER_DAY}.</p>
      </div>
      <div class="stepper" role="group" aria-labelledby="limit-label" aria-describedby="limit-help">
        <button class="step" id="limit-down" type="button" data-s3="max-down" aria-label="Fewer chores a day" ${state.settings.max <= 1 ? 'disabled' : ''}>−</button>
        <div class="step-count" aria-live="polite">${esc(state.settings.max)}</div>
        <button class="step" id="limit-up" type="button" data-s3="max-up" aria-label="More chores a day" ${state.settings.max >= MAX_PER_DAY ? 'disabled' : ''}>+</button>
      </div>
    </div>
    <p class="limit-note${enough ? '' : ' warn'}" role="status">${esc(limitNote(state))}</p>
    <ol class="plan-days">
      ${days.map((ids, index) => `<li>
        <strong>${esc(planDayLabel(state, index))}</strong>
        <span>${ids.length ? ids.map((id) => esc(taskById(state, id)?.name || 'Chore')).join(', ') : 'No chores'}</span>
      </li>`).join('')}
    </ol>
  </section>`;
}

function taskEditorHtml(state, esc) {
  const task = state.tasks.find((item) => item.id === edit.id);
  if (!task) return '';
  if (edit.confirm) {
    return `<div class="editor">
      <h3>Remove ${esc(task.name)}?</h3>
      <p>This chore leaves the list. Today’s remaining cards stay in place.</p>
      <p class="form-error" role="alert">${esc(edit.error)}</p>
      <div class="sheet-actions">
        <button class="ghost" type="button" data-s3="edit-cancel">Keep</button>
        <button class="solid" type="button" data-s3="task-remove" ${edit.busy ? 'disabled' : ''}>Remove</button>
      </div>
    </div>`;
  }
  const trash = task.fix != null;
  return `<form class="editor" id="task-edit-form">
    <h3>Edit chore</h3>
    <p class="hint">Changes save as soon as you make them. A typed name saves when you leave the box.</p>
    <label class="field">
      <span>Name</span>
      <input id="edit-task-name" maxlength="60" autocomplete="off" value="${esc(edit.name)}" aria-label="Chore name">
    </label>
    <fieldset class="choice-set">
      <legend>Room</legend>
      ${roomButtons(state, esc, edit.room, 'task-room')}
    </fieldset>
    <fieldset class="choice-set">
      <legend>How often</legend>
      ${trash && edit.every == null ? `<p class="hint">Trash stays on ${esc(DAYS[state.settings.trash])}. Pick a schedule to change that.</p>` : ''}
      ${freqButtons(esc, edit.every, 'task-freq')}
    </fieldset>
    <p class="form-error" role="alert">${esc(edit.error)}</p>
    ${edit.error ? '<button class="ghost" type="button" data-s3="discard-edit">Discard unsaved changes</button>' : ''}
    <div class="sheet-actions">
      <button class="ghost" type="button" data-s3="edit-cancel">Done</button>
      <button class="ghost" type="button" data-s3="task-ask-remove">Remove</button>
    </div>
  </form>`;
}

export function tasksSectionHtml(state, esc) {
  const groups = [{ id: 0, name: 'Whole home' }, ...state.rooms];
  const extra = state.tasks.filter((task) => task.room !== 0 && !state.rooms.some((room) => room.id === task.room));
  return `<section class="settings-block" aria-labelledby="tasks-heading">
    <h2 id="tasks-heading">Tasks</h2>
    <p>Every chore by room. Tap one to rename, reschedule or remove it. Those changes save as you make them.</p>
    ${edit.kind === 'task' ? taskEditorHtml(state, esc) : ''}
    <div class="task-groups">
      ${groups.map((group) => {
        const chores = state.tasks.filter((task) => task.room === group.id);
        if (!chores.length) return '';
        return `<div class="task-group">
          <h3>${esc(group.name)}</h3>
          <ul class="task-list">
            ${chores.map((task) => `<li>
              <button class="task-row" type="button" data-s3="edit-task" data-id="${task.id}" id="task-${task.id}">
                <span>${esc(task.name)}</span>
                <small>${esc(whenLabel(state, task))}</small>
              </button>
            </li>`).join('')}
          </ul>
        </div>`;
      }).join('')}
      ${extra.length ? `<div class="task-group">
        <h3>Other</h3>
        <ul class="task-list">
          ${extra.map((task) => `<li>
            <button class="task-row" type="button" data-s3="edit-task" data-id="${task.id}" id="task-${task.id}">
              <span>${esc(task.name)}</span>
              <small>${esc(whenLabel(state, task))}</small>
            </button>
          </li>`).join('')}
        </ul>
      </div>` : ''}
    </div>
  </section>`;
}

function roomEditorHtml(esc) {
  const title = edit.kind === 'new-room' ? 'Add a room' : 'Edit room';
  if (edit.confirm) {
    return `<div class="editor">
      <h3>Remove ${esc(edit.name)}?</h3>
      <p>This removes the room and its chores. Whole-home chores stay.</p>
      <p class="form-error" role="alert">${esc(edit.error)}</p>
      <div class="sheet-actions">
        <button class="ghost" type="button" data-s3="edit-cancel">Keep</button>
        <button class="solid" type="button" data-s3="room-remove" ${edit.busy ? 'disabled' : ''}>Remove</button>
      </div>
    </div>`;
  }
  const creating = edit.kind === 'new-room';
  return `<form class="editor" id="room-edit-form">
    <h3>${title}</h3>
    <p class="hint">${creating ? 'Name the room, then tap Add room. Type, floor and basket stay with that new room.' : 'Changes save as soon as you make them. A typed name saves when you leave the box.'}</p>
    <label class="field">
      <span>Room name</span>
      <input id="edit-room-name" maxlength="60" autocomplete="off" value="${esc(edit.name)}" aria-label="Room name">
    </label>
    <fieldset class="choice-set">
      <legend>Room type</legend>
      <div class="room-picks">
        ${TYPES.map(([value, label]) => `<button class="pick${edit.type === value ? ' on' : ''}" type="button" data-s3="room-type" data-value="${esc(value)}" aria-pressed="${edit.type === value}">${esc(label)}</button>`).join('')}
      </div>
    </fieldset>
    ${needsFloor(edit) ? `<fieldset class="choice-set">
      <legend>Rug or carpet?</legend>
      <div class="room-picks">
        ${FLOORS.map(([value, label]) => `<button class="pick${edit.floor === value ? ' on' : ''}" type="button" data-s3="room-floor" data-value="${esc(value)}" aria-pressed="${edit.floor === value}">${esc(label)}</button>`).join('')}
      </div>
    </fieldset>` : ''}
    ${edit.type === 'bedroom' ? `<fieldset class="choice-set">
      <legend>Laundry basket?</legend>
      <div class="room-picks two">
        <button class="pick${edit.basket ? ' on' : ''}" type="button" data-s3="room-basket" data-value="yes" aria-pressed="${edit.basket}">Yes, add laundry</button>
        <button class="pick${!edit.basket ? ' on' : ''}" type="button" data-s3="room-basket" data-value="no" aria-pressed="${!edit.basket}">No basket</button>
      </div>
    </fieldset>` : ''}
    <p class="form-error" role="alert">${esc(edit.error)}</p>
    ${edit.error && !creating ? '<button class="ghost" type="button" data-s3="discard-edit">Discard unsaved changes</button>' : ''}
    <div class="sheet-actions">
      <button class="ghost" type="button" data-s3="edit-cancel">${creating ? 'Cancel' : 'Done'}</button>
      ${edit.kind === 'room' ? `<button class="ghost" type="button" data-s3="room-ask-remove">Remove</button>` : ''}
      ${creating ? `<button class="solid" type="submit" ${edit.busy ? 'disabled' : ''}>${edit.busy ? 'Adding…' : 'Add room'}</button>` : ''}
    </div>
  </form>`;
}

function typeLabel(type) {
  return (TYPES.find((item) => item[0] === type) || [type, type])[1];
}

function floorLabel(floor) {
  return (FLOORS.find((item) => item[0] === floor) || [floor, floor])[1];
}

export function roomsSectionHtml(state, esc) {
  return `<section class="settings-block" aria-labelledby="rooms-heading">
    <h2 id="rooms-heading">Rooms</h2>
    <p>Add, rename or remove rooms. Changing a room’s type or floor swaps only its starter chores. Room edits save as you make them.</p>
    ${edit.kind === 'room' || edit.kind === 'new-room' ? roomEditorHtml(esc) : ''}
    <ul class="task-list">
      ${state.rooms.map((room) => `<li>
        <button class="task-row" type="button" data-s3="edit-room" data-id="${room.id}" id="room-${room.id}">
          <span>${esc(room.name)}</span>
          <small>${esc(typeLabel(room.type))}${needsFloor(room) ? ` · ${esc(floorLabel(room.floor))}` : ''}${room.type === 'bedroom' && room.basket ? ' · Laundry' : ''}</small>
        </button>
      </li>`).join('')}
    </ul>
    <button class="solid add-room" id="add-room" type="button" data-s3="new-room" ${state.rooms.length >= MAX_ROOMS ? 'disabled' : ''}>Add room</button>
  </section>`;
}

export function trashSectionHtml(state, esc) {
  return `<div class="option-block">
    <h3 id="trash-label">Trash day</h3>
    <p id="trash-help">Trash stays a weekly chore on this day. Changing the day saves right away.</p>
    <div class="room-picks days" role="group" aria-labelledby="trash-label" aria-describedby="trash-help">
      ${DAYS.map((day, index) => `<button class="pick${state.settings.trash === index ? ' on' : ''}" type="button" data-s3="trash" data-value="${index}" id="trash-${index}" aria-pressed="${state.settings.trash === index}">${esc(day)}</button>`).join('')}
    </div>
  </div>`;
}

function startEditTask(state, id) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;
  resetEdit();
  edit.kind = 'task';
  edit.id = task.id;
  edit.name = task.name;
  edit.room = task.room;
  edit.every = task.fix != null ? null : task.every;
}

function startEditRoom(state, id) {
  const room = state.rooms.find((item) => item.id === id);
  if (!room) return;
  resetEdit();
  edit.kind = 'room';
  edit.id = room.id;
  edit.name = room.name;
  edit.type = room.type;
  edit.floor = room.floor || 'hard';
  edit.basket = !!room.basket;
}

function startNewRoom() {
  resetEdit();
  edit.kind = 'new-room';
  edit.name = '';
  edit.type = 'common';
  edit.floor = 'hard';
  edit.basket = false;
}

function roomPayload() {
  const payload = { name: edit.name.trim(), type: edit.type };
  if (edit.kind === 'room') payload.id = edit.id;
  if (needsFloor(edit)) payload.floor = edit.floor || 'hard';
  if (edit.type === 'bedroom') payload.basket = !!edit.basket;
  return payload;
}

async function postAction(api, body) {
  return api('/api/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

let editorApi = null;
let saveChain = Promise.resolve();

function queueSave(work) {
  saveChain = saveChain.then(work, work);
  return saveChain;
}

function readEditName() {
  const taskName = document.getElementById('edit-task-name');
  const roomName = document.getElementById('edit-room-name');
  if (taskName) edit.name = taskName.value.slice(0, 60);
  if (roomName) edit.name = roomName.value.slice(0, 60);
}

function taskChanged(task) {
  if (!task) return false;
  if (edit.name.trim() !== task.name) return true;
  if (edit.room !== task.room) return true;
  if (edit.every != null && (task.fix != null || edit.every !== task.every)) return true;
  return false;
}

function roomChanged(room) {
  if (!room) return false;
  if (edit.name.trim() !== room.name) return true;
  if (edit.type !== room.type) return true;
  if (needsFloor(edit) && (edit.floor || 'hard') !== (room.floor || 'hard')) return true;
  if (edit.type === 'bedroom' && !!edit.basket !== !!room.basket) return true;
  return false;
}

async function saveOpenTask() {
  if (!editorApi || edit.kind !== 'task' || edit.confirm) return true;
  const { api, getState, setState, onAuth, render, setBusy, flushMissedRefresh } = editorApi;
  readEditName();
  const state = getState();
  const task = state?.tasks.find((item) => item.id === edit.id);
  if (!task) { resetEdit(); editorApi.showToast('That chore no longer exists.'); render(); return true; }
  edit.name = edit.name.trim();
  if (!edit.name) { edit.error = 'The task needs a name.'; render(); return false; }
  if (!taskChanged(task)) { edit.error = ''; return true; }
  edit.busy = true;
  edit.error = '';
  setBusy(true);
  const body = { type: 'editTask', id: task.id, name: edit.name, room: edit.room, who: task.who, min: task.min };
  if (edit.every != null) body.every = edit.every;
  try {
    setState(await postAction(api, body));
    edit.busy = false;
    return true;
  } catch (error) {
    edit.busy = false;
    edit.error = error.status === 401 ? 'Sign in first.' : (error.message || 'That chore didn’t save.');
    if (error.status === 401) onAuth();
    return false;
  } finally {
    setBusy(false);
    render();
    flushMissedRefresh();
  }
}

async function saveOpenRoom() {
  if (!editorApi || edit.kind !== 'room' || edit.confirm) return true;
  const { api, getState, setState, onAuth, render, setBusy, flushMissedRefresh } = editorApi;
  readEditName();
  const state = getState();
  const room = state?.rooms.find((item) => item.id === edit.id);
  if (!room) { resetEdit(); editorApi.showToast('That room no longer exists.'); render(); return true; }
  edit.name = edit.name.trim();
  if (!edit.name) { edit.error = 'Each room needs a name.'; render(); return false; }
  if (!roomChanged(room)) { edit.error = ''; return true; }
  edit.busy = true;
  edit.error = '';
  setBusy(true);
  try {
    setState(await postAction(api, { type: 'saveRoom', room: roomPayload() }));
    edit.busy = false;
    return true;
  } catch (error) {
    edit.busy = false;
    edit.error = error.status === 401 ? 'Sign in first.' : (error.message || 'That room didn’t save.');
    if (error.status === 401) onAuth();
    return false;
  } finally {
    setBusy(false);
    render();
    flushMissedRefresh();
  }
}

export function flushEditor() {
  return queueSave(async () => {
    if (edit.kind === 'task') return saveOpenTask();
    if (edit.kind === 'room') return saveOpenRoom();
    return true;
  });
}

export function bindTasks(app, helpers) {
  const { api, render, getState, setState, onAuth, showToast, setFocus, isBusy, setBusy, flushMissedRefresh } = helpers;
  editorApi = helpers;
  if (app.dataset.tasksBound) return;
  app.dataset.tasksBound = '1';

  const fail = (error, fallback) => {
    const message = error.status === 401 ? 'Sign in first.' : (error.message || fallback);
    if (error.status === 401) onAuth();
    return message;
  };

  app.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-s3]');
    if (!button || !app.contains(button) || button.disabled) return;
    const action = button.dataset.s3;
    const state = getState();
    if (!state?.ready) return;

    if (action === 'add-room') { add.room = Number(button.dataset.value); render(); return; }
    if (action === 'add-freq') { add.every = Number(button.dataset.value); add.error = ''; render(); return; }
    if (action === 'add-another') { resetAdd(); render(); document.getElementById('add-task-name')?.focus(); return; }
    if (action === 'add-voice') {
      if (!Speech) return;
      if (add.listening) { stopVoice(); render(); return; }
      add.voiceNote = '';
      add.listening = true;
      recognition = new Speech();
      recognition.lang = 'en-US';
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.onresult = (result) => {
        const said = [...result.results].map((item) => item[0]?.transcript || '').join(' ').trim();
        if (said) add.name = said.slice(0, 60);
        const input = document.getElementById('add-task-name');
        if (input) input.value = add.name;
        const submit = app.querySelector('#add-task-form .solid');
        if (submit) submit.disabled = add.busy || !add.name.trim() || add.every == null;
      };
      recognition.onerror = () => {
        add.listening = false;
        add.voiceNote = 'Voice didn’t work. Type the name, or use the keyboard microphone.';
        recognition = null;
        render();
      };
      recognition.onend = () => {
        add.listening = false;
        recognition = null;
        render();
      };
      try { recognition.start(); render(); }
      catch {
        add.listening = false;
        add.voiceNote = 'Voice didn’t start. Type the name instead.';
        recognition = null;
        render();
      }
      return;
    }

    if (action === 'max-down' || action === 'max-up') {
      if (isBusy()) return;
      const next = Math.min(MAX_PER_DAY, Math.max(1, state.settings.max + (action === 'max-up' ? 1 : -1)));
      if (next === state.settings.max) return;
      setFocus(action === 'max-up' ? 'limit-up' : 'limit-down');
      setBusy(true);
      try { setState(await postAction(api, { type: 'settings', max: next })); }
      catch (error) { showToast(fail(error, 'That limit didn’t save.')); }
      finally { setBusy(false); render(); flushMissedRefresh(); }
      return;
    }
    if (action === 'trash') {
      if (isBusy()) return;
      const trash = Number(button.dataset.value);
      setFocus(`trash-${trash}`);
      setBusy(true);
      try { setState(await postAction(api, { type: 'settings', trash })); }
      catch (error) { showToast(fail(error, 'Trash day didn’t save.')); }
      finally { setBusy(false); render(); flushMissedRefresh(); }
      return;
    }

    if (action === 'edit-task') { startEditTask(state, Number(button.dataset.id)); render(); document.getElementById('edit-task-name')?.focus(); return; }
    if (action === 'task-room') {
      edit.room = Number(button.dataset.value);
      render();
      queueSave(saveOpenTask);
      return;
    }
    if (action === 'task-freq') {
      edit.every = Number(button.dataset.value);
      render();
      queueSave(saveOpenTask);
      return;
    }
    if (action === 'task-ask-remove') {
      queueSave(async () => {
        const saved = await saveOpenTask();
        if (!saved) return;
        edit.confirm = true;
        edit.error = '';
        render();
      });
      return;
    }
    if (action === 'discard-edit' && !edit.busy) { resetEdit(); render(); return; }
    if (action === 'edit-cancel') {
      const focus = edit.kind === 'task' && edit.id ? `task-${edit.id}` : edit.kind === 'room' && edit.id ? `room-${edit.id}` : 'add-room';
      queueSave(async () => {
        if (edit.kind === 'task') {
          const saved = await saveOpenTask();
          if (!saved) return;
        }
        if (edit.kind === 'room') {
          const saved = await saveOpenRoom();
          if (!saved) return;
        }
        resetEdit();
        setFocus(focus);
        render();
      });
      return;
    }
    if (action === 'task-remove') {
      if (edit.busy) return;
      edit.busy = true;
      setBusy(true);
      render();
      try {
        setState(await postAction(api, { type: 'removeTask', id: edit.id }));
        resetEdit();
        setFocus('settings-close');
      } catch (error) {
        edit.busy = false;
        edit.error = fail(error, 'That chore didn’t remove.');
      } finally {
        setBusy(false);
      }
      render();
      flushMissedRefresh();
      return;
    }

    if (action === 'edit-room') { startEditRoom(state, Number(button.dataset.id)); render(); document.getElementById('edit-room-name')?.focus(); return; }
    if (action === 'new-room') { startNewRoom(); render(); document.getElementById('edit-room-name')?.focus(); return; }
    if (action === 'room-type') {
      edit.type = button.dataset.value;
      if (edit.type !== 'bedroom') edit.basket = false;
      if (!needsFloor(edit)) edit.floor = 'hard';
      render();
      if (edit.kind === 'room') queueSave(saveOpenRoom);
      return;
    }
    if (action === 'room-floor') {
      edit.floor = button.dataset.value;
      render();
      if (edit.kind === 'room') queueSave(saveOpenRoom);
      return;
    }
    if (action === 'room-basket') {
      edit.basket = button.dataset.value === 'yes';
      render();
      if (edit.kind === 'room') queueSave(saveOpenRoom);
      return;
    }
    if (action === 'room-ask-remove') {
      queueSave(async () => {
        const saved = await saveOpenRoom();
        if (!saved) return;
        edit.confirm = true;
        edit.error = '';
        render();
      });
      return;
    }
    if (action === 'room-remove') {
      if (edit.busy) return;
      edit.busy = true;
      setBusy(true);
      render();
      try {
        setState(await postAction(api, { type: 'removeRoom', id: edit.id }));
        resetEdit();
        setFocus('add-room');
      } catch (error) {
        edit.busy = false;
        edit.error = fail(error, 'That room didn’t remove.');
      } finally {
        setBusy(false);
      }
      render();
      flushMissedRefresh();
    }
  });

  app.addEventListener('input', (event) => {
    if (event.target.id === 'add-task-name') {
      add.name = event.target.value.slice(0, 60);
      const submit = app.querySelector('#add-task-form .solid');
      if (submit) submit.disabled = add.busy || !add.name.trim() || add.every == null;
      return;
    }
    if (event.target.id === 'edit-task-name') edit.name = event.target.value.slice(0, 60);
    if (event.target.id === 'edit-room-name') edit.name = event.target.value.slice(0, 60);
  });

  app.addEventListener('focusout', (event) => {
    if (event.target.id === 'edit-task-name') queueSave(saveOpenTask);
    if (event.target.id === 'edit-room-name' && edit.kind === 'room') queueSave(saveOpenRoom);
  });

  app.addEventListener('submit', async (event) => {
    if (event.target.id === 'add-task-form') {
      event.preventDefault();
      if (add.busy) return;
      add.name = (document.getElementById('add-task-name')?.value || add.name).trim();
      if (!add.name) { add.error = 'The task needs a name.'; render(); return; }
      if (add.every == null) { add.error = 'Pick how often.'; render(); return; }
      add.busy = true;
      add.error = '';
      stopVoice();
      setBusy(true);
      render();
      try {
        const state = await postAction(api, { type: 'addTask', name: add.name, every: add.every, room: add.room });
        setState(state);
        add.firstUp = state.result?.firstUp ?? 0;
        add.busy = false;
        setFocus('');
      } catch (error) {
        add.busy = false;
        add.error = fail(error, 'That task didn’t save.');
      } finally {
        setBusy(false);
      }
      render();
      flushMissedRefresh();
      return;
    }
    if (event.target.id === 'task-edit-form') {
      event.preventDefault();
      queueSave(saveOpenTask);
      return;
    }
    if (event.target.id === 'room-edit-form') {
      event.preventDefault();
      if (edit.kind === 'room') {
        queueSave(saveOpenRoom);
        return;
      }
      if (edit.busy) return;
      edit.name = (document.getElementById('edit-room-name')?.value || edit.name).trim();
      if (!edit.name) { edit.error = 'Each room needs a name.'; render(); return; }
      edit.busy = true;
      edit.error = '';
      setBusy(true);
      render();
      try {
        const state = await postAction(api, { type: 'saveRoom', room: roomPayload() });
        setState(state);
        const id = state.rooms.at(-1)?.id;
        resetEdit();
        setFocus(id ? `room-${id}` : 'add-room');
      } catch (error) {
        edit.busy = false;
        edit.error = fail(error, 'That room didn’t save.');
      } finally {
        setBusy(false);
      }
      render();
      flushMissedRefresh();
    }
  });
}

let keepField = null;

export function rememberEditorFocus() {
  const active = document.activeElement;
  if (active?.id === 'add-task-name' || active?.id === 'edit-task-name' || active?.id === 'edit-room-name') {
    keepField = { id: active.id, start: active.selectionStart, end: active.selectionEnd };
    return;
  }
  keepField = null;
}

export function restoreEditorFocus() {
  if (!keepField) return false;
  const next = document.getElementById(keepField.id);
  const saved = keepField;
  keepField = null;
  if (!next) return false;
  next.focus();
  next.setSelectionRange(saved.start, saved.end);
  return true;
}
