// JSON storage for the chore home. Same Railway volume pattern as a flushed
// atomic replace, daily snapshots and recovery, with this app's own files.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { emptyState } from './shared/planner.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOTS_KEPT = 30;
const SNAPSHOT_NAME = /^\d{4}-\d{2}-\d{2}\.json$/;
const STATE_NAME = 'home.json';

export function writeJsonAtomic(file, value) {
  const dir = path.dirname(file);
  const temp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(temp, 'w');
  try {
    fs.writeFileSync(fd, JSON.stringify(value));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temp, file);
  try {
    const dirFd = fs.openSync(dir, 'r');
    try {
      fs.fsyncSync(dirFd);
    } finally {
      fs.closeSync(dirFd);
    }
  } catch {
    // Not every filesystem can sync a directory; the rename has still happened.
  }
}

export function parseState(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
    || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.rooms)
    || !parsed.settings || typeof parsed.settings !== 'object' || Array.isArray(parsed.settings)) {
    throw new Error('not a state file');
  }
  const blank = emptyState();
  // Older homes may lack newer settings, such as people or the priority switch. Fill those in.
  return { ...blank, ...parsed, settings: { ...blank.settings, ...parsed.settings } };
}

export function createStore(dir, { now = Date.now, volume = false } = {}) {
  const stateFile = path.join(dir, STATE_NAME);
  const volumeFile = path.join(dir, 'volume.json');
  const snapshotDir = path.join(dir, 'snapshots');
  fs.mkdirSync(snapshotDir, { recursive: true });

  function removeTempFiles(folder) {
    for (const name of fs.readdirSync(folder)) {
      if (name.endsWith('.tmp')) fs.rmSync(path.join(folder, name), { force: true });
    }
  }

  function snapshotNames() {
    return fs.readdirSync(snapshotDir).filter((name) => SNAPSHOT_NAME.test(name)).sort();
  }

  function loadNewestSnapshot() {
    const names = snapshotNames().reverse();
    for (const name of names) {
      try {
        const state = parseState(fs.readFileSync(path.join(snapshotDir, name), 'utf8'));
        console.error(`Restored the home from snapshot ${name}`);
        return state;
      } catch {
        console.error(`Skipping unreadable snapshot ${name}`);
      }
    }
    if (names.length || fs.readdirSync(dir).some((name) => /^home\.corrupt-.*\.json$/.test(name))) {
      throw new Error('No readable home or snapshot. Restore a good copy before restarting.');
    }
    return emptyState();
  }

  function loadState() {
    let text;
    try {
      text = fs.readFileSync(stateFile, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      return loadNewestSnapshot();
    }
    try {
      return parseState(text);
    } catch {
      const kept = path.join(dir, `home.corrupt-${now()}.json`);
      fs.renameSync(stateFile, kept);
      console.error(`home.json was unreadable; kept it as ${path.basename(kept)}`);
      return loadNewestSnapshot();
    }
  }

  function writeSnapshot(state) {
    try {
      const day = new Date(now()).toISOString().slice(0, 10);
      writeJsonAtomic(path.join(snapshotDir, `${day}.json`), state);
      for (const name of snapshotNames().slice(0, -SNAPSHOTS_KEPT)) {
        fs.rmSync(path.join(snapshotDir, name), { force: true });
      }
    } catch (err) {
      console.error('Snapshot failed:', err.message);
    }
  }

  function markVolume() {
    let marker = null;
    try {
      marker = JSON.parse(fs.readFileSync(volumeFile, 'utf8'));
    } catch {
      // First start on this volume.
    }
    const next = {
      id: (marker && marker.id) || crypto.randomBytes(4).toString('hex'),
      boots: ((marker && marker.boots) || 0) + 1,
    };
    writeJsonAtomic(volumeFile, next);
    return next;
  }

  removeTempFiles(dir);
  removeTempFiles(snapshotDir);
  const marker = markVolume();
  let state = loadState();

  return {
    getState: () => state,
    save(next) {
      writeJsonAtomic(stateFile, next);
      state = next;
      writeSnapshot(state);
    },
    // Before a restore replaces the home, keep the current one beside it. These are never removed automatically.
    keepCopy(label) {
      const file = path.join(dir, `home.${label}-${new Date(now()).toISOString().replace(/[:.]/g, '-')}.json`);
      writeJsonAtomic(file, state);
      return path.basename(file);
    },
    info: () => ({ ok: true, path: dir, volume, volumeId: marker.id, boots: marker.boots }),
  };
}

// On Railway, refuse to run without a volume. Anything saved elsewhere would
// vanish on the next deploy. Locally, keep using data/ with no volume.
export function openStore(env = process.env, root = ROOT) {
  const onRailway = !!(env.RAILWAY_PROJECT_ID || env.RAILWAY_ENVIRONMENT || env.RAILWAY_ENVIRONMENT_NAME);
  const volumePath = env.RAILWAY_VOLUME_MOUNT_PATH;
  const dir = onRailway ? volumePath : env.DATA_DIR || volumePath || path.join(root, 'data');
  if (!dir) return { store: null, error: 'No Railway volume is attached' };
  try {
    return { store: createStore(dir, { volume: !!volumePath }), error: null };
  } catch (err) {
    return { store: null, error: `Can't use ${dir}: ${err.message}` };
  }
}
