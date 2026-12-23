// Settings: People (sharing) and Options (switches that change how the dashboard behaves).
// Every change saves right away. A typed name saves when you leave the box.
import { MAX_PEOPLE } from '/shared/planner.js';
import { deviceOptionsHtml, bindDevice } from './device.js';

// Names being typed, by position, so a live update from another device can't wipe them.
const drafts = new Map();

const SWITCHES = [
  ['priority', 'Postpone priority colors', 'When this is on, a chore that was pushed off leans orange. A third push-off is the highest mark and may blink. The card also says how many times it was pushed off.'],
  ['oneTap', 'One-tap mode', 'One touch finishes a chore, with no Done or Do tomorrow choice. Undo still shows for 6 seconds. Pushed-off chores can still be finished from Pushed to tomorrow.'],
  ['time', 'Time estimates', 'Show rough minutes on each card. You can change a chore’s minutes in Tasks. The starter minutes are guesses.']
];

const isOn = (state, key) => (key === 'priority' ? state.settings.priority !== false : !!state.settings[key]);

function switchRow(state, esc, [key, title, help]) {
  const on = isOn(state, key);
  return `<div class="option-row">
    <div>
      <h3 id="opt-${key}-label">${esc(title)}</h3>
      <p id="opt-${key}-help">${esc(help)}</p>
    </div>
    <button class="switch" id="opt-${key}" type="button" role="switch" data-opt="toggle" data-key="${key}" aria-checked="${on}" aria-labelledby="opt-${key}-label" aria-describedby="opt-${key}-help">${on ? 'On' : 'Off'}</button>
  </div>`;
}

export function peopleSectionHtml(state, esc) {
  const multi = !!state.settings.multi;
  const people = state.settings.people || [];
  for (const index of [...drafts.keys()]) if (index >= people.length) drafts.delete(index);
  const assigned = (index) => state.tasks.filter((task) => task.who === index).length;
  return `<section class="settings-block" aria-labelledby="people-heading">
    <h2 id="people-heading">People</h2>
    <p>Share the chores between up to ${MAX_PEOPLE} people. Each card then shows whose turn it is. Every device still shows everyone’s chores.</p>
    ${switchRow(state, esc, ['multi', 'Share chores', 'Off means one list for the whole home, with no names on cards.'])}
    ${multi ? `<ul class="people-list">
      ${people.map((name, index) => `<li>
        <label class="field">
          <span>Person ${index + 1}${assigned(index) ? ` · ${assigned(index)} assigned` : ''}</span>
          <input id="person-${index}" data-person="${index}" maxlength="60" autocomplete="off" value="${esc(drafts.get(index) ?? name)}" aria-label="Person ${index + 1} name">
        </label>
        ${people.length > 1 ? `<button class="ghost person-remove" type="button" data-opt="person-remove" data-index="${index}" aria-label="Remove ${esc(name)}">Remove</button>` : ''}
      </li>`).join('')}
    </ul>
    <button class="solid add-room" id="person-add" type="button" data-opt="person-add" ${people.length >= MAX_PEOPLE ? 'disabled' : ''}>Add person</button>
    <p class="hint people-hint">Chores split evenly until you pick someone for a chore in Tasks. Removing a person hands their chores back to the even split.</p>` : ''}
  </section>`;
}

export function optionsSectionHtml(state, esc, trashHtml) {
  return `<section class="settings-block" aria-labelledby="options-heading">
    <h2 id="options-heading">Options</h2>
    ${trashHtml}
    ${SWITCHES.map((row) => switchRow(state, esc, row)).join('')}
    ${deviceOptionsHtml(esc)}
  </section>`;
}

export function bindOptions(app, helpers) {
  const { api, render, getState, setState, onAuth, showToast, setFocus, isBusy, setBusy, flushMissedRefresh } = helpers;
  bindDevice(app, helpers);
  if (app.dataset.optionsBound) return;
  app.dataset.optionsBound = '1';

  const save = async (body, focus, fallback) => {
    setFocus(focus);
    setBusy(true);
    try {
      setState(await api('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'settings', ...body }) }));
      return true;
    } catch (error) {
      showToast(error.status === 401 ? 'Sign in first.' : (error.message || fallback));
      if (error.status === 401) onAuth();
      return false;
    } finally {
      setBusy(false);
      render();
      flushMissedRefresh();
    }
  };

  const savePeople = (people, extra, focus) => save({ people, ...extra }, focus, 'That name didn’t save.');

  app.addEventListener('click', (event) => {
    const button = event.target.closest('[data-opt]');
    if (!button || !app.contains(button) || button.disabled) return;
    const state = getState();
    if (!state?.ready || isBusy()) return;
    const action = button.dataset.opt;
    if (action === 'toggle') {
      const key = button.dataset.key;
      save({ [key]: !isOn(state, key) }, `opt-${key}`, 'That setting didn’t save.');
      return;
    }
    const people = [...(state.settings.people || [])];
    if (action === 'person-add') {
      if (people.length >= MAX_PEOPLE) return;
      // Keep names typed into other boxes.
      drafts.forEach((value, index) => { if (value.trim()) people[index] = value.trim(); });
      drafts.clear();
      people.push(`Person ${people.length + 1}`);
      savePeople(people, {}, `person-${people.length - 1}`).then((ok) => {
        if (ok) document.getElementById(`person-${people.length - 1}`)?.select();
      });
      return;
    }
    if (action === 'person-remove') {
      const index = Number(button.dataset.index);
      if (people.length <= 1 || !(index in people)) return;
      people.splice(index, 1);
      drafts.clear();
      savePeople(people, { removed: index }, 'person-add');
    }
  });

  app.addEventListener('input', (event) => {
    const index = event.target.dataset?.person;
    if (index != null) drafts.set(Number(index), event.target.value.slice(0, 60));
  });

  app.addEventListener('focusout', (event) => {
    const raw = event.target.dataset?.person;
    if (raw == null) return;
    const index = Number(raw), state = getState();
    // Only a name that was typed saves. A box taken away by a redraw (after a removal) saves nothing.
    if (!drafts.has(index) || !event.target.isConnected) return;
    const people = [...(state?.settings.people || [])];
    if (!(index in people)) { drafts.delete(index); return; }
    const typed = drafts.get(index).trim();
    if (!typed) { drafts.delete(index); showToast('Each person needs a name.'); render(); return; }
    if (typed === people[index]) { drafts.delete(index); return; }
    people[index] = typed;
    // Wait for any save in flight, then save the name. The draft stays until it lands.
    const attempt = () => {
      if (isBusy()) { setTimeout(attempt, 150); return; }
      const next = event.relatedTarget?.id || '';
      savePeople(people, {}, next).then((ok) => { if (ok) drafts.delete(index); });
    };
    attempt();
  });
}
