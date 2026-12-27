// Options that belong to this screen only, kept on the device rather than shared:
// keeping the screen awake, dimming at night, and a tiny shift that stops the same pixels lighting all day.

const KEY = 'hcd-device';
const START_HOURS = [20, 21, 22, 23];
const END_HOURS = [5, 6, 7, 8];
const WAKE_AFTER_TOUCH = 60000;

const defaults = { awake: false, dim: false, dimFrom: 22, dimTo: 6 };
let prefs = load();
let lock = null;
let lockNote = '';
let brightUntil = 0;
let shade = null;

function load() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...defaults }; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode: lasts until reload */ }
}

const hourName = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const appleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Night is from dimFrom until dimTo the next morning.
export function isNight(date = new Date(), from = prefs.dimFrom, to = prefs.dimTo) {
  const h = date.getHours();
  return from > to ? h >= from || h < to : h >= from && h < to;
}

async function holdAwake() {
  if (!prefs.awake || document.hidden) return;
  if (!('wakeLock' in navigator)) { lockNote = 'This browser can’t keep the screen on. On an iPad, set Settings › Display & Brightness › Auto-Lock to Never.'; return; }
  if (lock && !lock.released) return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lockNote = '';
    lock.addEventListener('release', () => { lock = null; });
  } catch {
    lockNote = 'The screen couldn’t be kept on just now. It tries again each time the app opens. On an iPad, Auto-Lock set to Never also works.';
  }
}
function letSleep() {
  try { lock?.release(); } catch { /* already released */ }
  lock = null;
}

function applyDim() {
  if (!shade) return;
  const dim = prefs.dim && isNight() && Date.now() > brightUntil;
  shade.classList.toggle('on', dim);
}

// Move the cards and header by up to 2 pixels every few minutes. Nobody notices; still pixels never sit in one place all day.
function shift() {
  const x = Math.round(Math.random() * 4 - 2), y = Math.round(Math.random() * 4 - 2);
  document.documentElement.style.setProperty('--shift', `${x}px ${y}px`);
}

export function startDevice() {
  shade = document.createElement('div');
  shade.className = 'night-shade';
  shade.setAttribute('aria-hidden', 'true');
  document.body.append(shade);
  document.addEventListener('pointerdown', () => {
    if (!shade.classList.contains('on')) return;
    brightUntil = Date.now() + WAKE_AFTER_TOUCH;
    applyDim();
    setTimeout(applyDim, WAKE_AFTER_TOUCH + 50);
  }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { holdAwake(); applyDim(); } });
  setInterval(applyDim, 60000);
  setInterval(shift, 5 * 60000);
  shift();
  applyDim();
  holdAwake();
}

export function deviceOptionsHtml(esc) {
  const row = (key, title, help, on) => `<div class="option-row">
    <div>
      <h3 id="dev-${key}-label">${esc(title)}</h3>
      <p id="dev-${key}-help">${esc(help)}</p>
    </div>
    <button class="switch" id="dev-${key}" type="button" role="switch" data-dev="${key}" aria-checked="${on}" aria-labelledby="dev-${key}-label" aria-describedby="dev-${key}-help">${on ? 'On' : 'Off'}</button>
  </div>`;
  const hours = (list, selected, key, label) => `<div class="room-picks hours" role="group" aria-label="${esc(label)}">
    ${list.map((h) => `<button class="pick${selected === h ? ' on' : ''}" type="button" data-dev="${key}" data-value="${h}" id="dev-${key}-${h}" aria-pressed="${selected === h}">${esc(hourName(h))}</button>`).join('')}
  </div>`;
  const install = standalone() ? '' : `<div class="option-block install-tip">
      <h3>Put it on the Home Screen</h3>
      <p>${appleTouch()
        ? 'In Safari, tap the Share button, then Add to Home Screen. The app then opens full screen with its own icon.'
        : 'In Chrome or Edge, open the browser menu and choose Install app or Add to Home screen. The app then opens in its own window.'}</p>
    </div>`;
  return `<h3 class="device-title">This screen only</h3>
    <p>These stay on this device, so the wall screen and a phone can differ.</p>
    ${row('awake', 'Keep the screen awake', 'For a wall screen. The screen stays on while the app is open.', prefs.awake)}
    <p class="hint" id="device-live" role="status" aria-live="polite">${lockNote && prefs.awake ? esc(lockNote) : ''}</p>
    ${row('dim', 'Dim at night', `Darkens the screen from ${hourName(prefs.dimFrom)} to ${hourName(prefs.dimTo)}. A touch brightens it for a minute.`, prefs.dim)}
    ${prefs.dim ? `<div class="option-block">
      <h3>Dim from</h3>${hours(START_HOURS, prefs.dimFrom, 'dimFrom', 'Dim from')}
      <h3 class="hours-to">Until</h3>${hours(END_HOURS, prefs.dimTo, 'dimTo', 'Dim until')}
    </div>` : ''}
    ${install}`;
}

export function bindDevice(app, { render, setFocus }) {
  if (app.dataset.deviceBound) return;
  app.dataset.deviceBound = '1';
  app.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-dev]');
    if (!button || !app.contains(button)) return;
    const key = button.dataset.dev;
    if (key === 'awake') {
      prefs.awake = !prefs.awake;
      save();
      if (prefs.awake) await holdAwake(); else letSleep();
    } else if (key === 'dim') {
      prefs.dim = !prefs.dim;
      save();
    } else if (key === 'dimFrom' || key === 'dimTo') {
      prefs[key] = Number(button.dataset.value);
      save();
    } else return;
    applyDim();
    setFocus(button.id);
    render();
  });
}
