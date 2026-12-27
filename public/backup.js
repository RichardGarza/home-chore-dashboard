// Backup and restore in Settings. A backup is one JSON file: the whole home, and optionally every photo.
// Restoring keeps a copy of the current home on the server first, and never deletes photo files.

const restore = {
  file: null,     // { name, text, summary }
  busy: false,
  error: '',
  done: ''
};

const MB = 1048576;

export function resetBackup() {
  restore.file = null;
  restore.busy = false;
  restore.error = '';
  restore.done = '';
}

function describe(backup) {
  const s = backup.state || {};
  const when = backup.savedAt ? new Date(backup.savedAt) : null;
  const date = when && !Number.isNaN(+when) ? when.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : 'an unknown date';
  const photos = backup.photos ? Object.keys(backup.photos).length : 0;
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return {
    date,
    lines: [count((s.tasks || []).length, 'chore', 'chores'), count((s.rooms || []).length, 'room', 'rooms'),
      backup.photos ? count(photos, 'photo', 'photos') : 'no photos, so the photos you have now stay']
  };
}

export function backupSectionHtml(state, esc) {
  const photos = (state.photos || []).length;
  const file = restore.file;
  return `<section class="settings-block" aria-labelledby="backup-heading">
    <h2 id="backup-heading">Backup</h2>
    <p>Download a copy of every chore, room, person, setting and checklist item. Keep it somewhere safe, such as iCloud Drive. The app also keeps 30 daily copies of the home on its own storage.</p>
    <div class="backup-actions">
      <a class="solid link-button" id="backup-download" href="/api/backup" download>Download backup</a>
      ${photos ? `<a class="ghost link-button" id="backup-photos" href="/api/backup?photos=1" download>Download with ${photos} photo${photos === 1 ? '' : 's'}</a>` : ''}
    </div>
    ${photos ? '<p class="hint">The copy with photos is bigger, about 1 to 2 MB a photo.</p>' : ''}
    <h3 class="restore-title">Restore</h3>
    <p>Replace this home with a backup file. Every device switches to it. The home you have now is kept on the server first, so nothing is lost.</p>
    ${file ? `<div class="editor" role="group" aria-labelledby="restore-confirm">
      <h3 id="restore-confirm">Restore the backup from ${esc(file.summary.date)}?</h3>
      <p>${esc(file.name)}: ${esc(file.summary.lines.join(', '))}.</p>
      <p>This replaces today’s cards, every chore, room and setting on all devices.</p>
      <p class="form-error" role="alert">${esc(restore.error)}</p>
      <div class="sheet-actions">
        <button class="ghost" id="restore-keep" type="button" data-backup="keep">Keep current</button>
        <button class="solid" id="restore-go" type="button" data-backup="restore" ${restore.busy ? 'disabled' : ''}>${restore.busy ? 'Restoring…' : 'Restore'}</button>
      </div>
    </div>` : `<button class="ghost add-room" id="restore-pick" type="button" data-backup="pick">Choose a backup file</button>
    <p class="form-error" role="alert">${esc(restore.error)}</p>`}
    <p class="limit-note" id="backup-live" role="status" aria-live="polite">${esc(restore.done)}</p>
    <label class="sr-only" for="restore-input">Choose a backup file</label>
    <input class="photo-input" id="restore-input" type="file" accept=".json,application/json" tabindex="-1">
  </section>`;
}

export function bindBackup(app, helpers) {
  const { api, render, setState, onAuth, setFocus, isBusy, setBusy, flushMissedRefresh } = helpers;
  if (app.dataset.backupBound) return;
  app.dataset.backupBound = '1';

  app.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-backup]');
    if (!button || !app.contains(button) || button.disabled) return;
    const action = button.dataset.backup;
    if (action === 'pick') {
      const input = document.getElementById('restore-input');
      input.value = '';
      input.click();
      return;
    }
    if (action === 'keep') { resetBackup(); setFocus('restore-pick'); render(); return; }
    if (action === 'restore') {
      if (restore.busy || isBusy() || !restore.file) return;
      restore.busy = true;
      restore.error = '';
      setBusy(true);
      render();
      try {
        const next = await api('/api/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: restore.file.text });
        const r = next.result || {};
        resetBackup();
        restore.done = `Restored ${r.tasks} chores and ${r.rooms} rooms${r.photos ? `, with ${r.photos} photos` : ''}. The previous home was kept on the server.`;
        setState(next);
        setFocus('restore-pick');
      } catch (error) {
        restore.busy = false;
        restore.error = error.status === 401 ? 'Sign in first.' : (error.message || 'That backup didn’t restore. Nothing was changed.');
        if (error.status === 401) onAuth();
      } finally {
        setBusy(false);
        render();
        flushMissedRefresh();
      }
    }
  });

  app.addEventListener('change', async (event) => {
    if (event.target.id !== 'restore-input') return;
    const file = event.target.files?.[0];
    if (!file) return;
    restore.error = '';
    restore.done = '';
    if (file.size > 450 * MB) { restore.error = 'That file is too big to be a backup from this app.'; render(); return; }
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      if (backup?.kind !== 'home-chore-dashboard-backup' || !backup.state) throw new Error('kind');
      restore.file = { name: file.name, text, summary: describe(backup) };
      setFocus('restore-keep');
    } catch {
      restore.file = null;
      restore.error = 'That file isn’t a backup from this app.';
      setFocus('restore-pick');
    }
    render();
  });
}
