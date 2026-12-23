// What this screen remembers so it keeps working through a short internet outage:
// the last chores it saw, and chores finished or pushed off while offline, sent once the connection is back.
const STATE_KEY = 'hcd-last-state';
const OUTBOX_KEY = 'hcd-outbox';

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode or full */ } };

let savedVersion = null;
export function rememberState(state) {
  if (!state?.ready || state.version === savedVersion) return;
  savedVersion = state.version;
  write(STATE_KEY, state);
}
export const lastState = () => read(STATE_KEY, null);

export const outbox = () => read(OUTBOX_KEY, []);
export function queue(item) { write(OUTBOX_KEY, [...outbox().filter((x) => x.id !== item.id), item]); }
export function unqueue(id) { write(OUTBOX_KEY, outbox().filter((x) => x.id !== id)); }

export function forgetDevice() {
  try { localStorage.removeItem(STATE_KEY); localStorage.removeItem(OUTBOX_KEY); } catch { /* nothing saved */ }
  savedVersion = null;
}
