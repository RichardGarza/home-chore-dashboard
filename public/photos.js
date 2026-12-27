import { MAX_PHOTOS } from '../shared/planner.js';
// Photos for the frame: added from a phone or iPad, shrunk on that device before upload,
// then shown one a day behind the chores and full screen once they are done.

// 2560 px on the long side stays sharp full screen on every current iPad (the 13-inch iPad Pro
// is 2752 px wide) while keeping each photo to roughly 0.3 to 1.5 MB.
export const PHOTO_EDGE = 2560;
export const PHOTO_QUALITY = 0.86;
const SMALL_EDGE = 1400;
const MAX_UPLOAD = 9.5 * 1048576;


const up = {
  busy: false,
  total: 0,
  index: 0,
  name: '',
  added: 0,
  notes: [],
  confirm: null,
  removing: null
};

const ext = (name) => (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1]?.toLowerCase() || '';
const isHeic = (file) => /image\/hei[cf]/i.test(file.type) || ['heic', 'heif'].includes(ext(file.name));
const isVideo = (file) => /^video\//i.test(file.type) || ['mov', 'mp4', 'm4v', 'avi', 'webm'].includes(ext(file.name));
const looksLikeImage = (file) => /^image\//i.test(file.type) || ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif', 'avif', 'tif', 'tiff', 'bmp'].includes(ext(file.name));
const label = (file) => file.name || 'That file';

class PhotoProblem extends Error {}

// Decode with the browser's own image support. <img> applies the camera's rotation in every
// current browser, and Safari can open HEIC this way, so it is tried first.
function decode(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = async () => {
      try { if (img.decode) await img.decode(); } catch { /* onload already fired; drawing still works */ }
      resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) });
    };
    img.onerror = async () => {
      URL.revokeObjectURL(url);
      if (!window.createImageBitmap) { reject(new Error('decode')); return; }
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        resolve({ source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() });
      } catch { reject(new Error('decode')); }
    };
    img.src = url;
  });
}

const toBlob = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

// Turn any photo the browser can open into a JPEG no bigger than PHOTO_EDGE on its long side.
// Re-drawing also drops the camera's hidden details, such as where the photo was taken.
export async function shrinkPhoto(file) {
  if (isVideo(file)) throw new PhotoProblem(`${label(file)} is a video. Choose photos only.`);
  if (!looksLikeImage(file)) throw new PhotoProblem(`${label(file)} isn’t a photo.`);
  if (!file.size) throw new PhotoProblem(`${label(file)} is empty.`);
  let image;
  try {
    image = await decode(file);
  } catch {
    if (isHeic(file)) throw new PhotoProblem(`${label(file)} is a HEIC photo this browser can’t open. Add it from an iPhone or iPad, or save it as JPEG first.`);
    throw new PhotoProblem(`${label(file)} couldn’t be opened as a photo. It may be damaged, or in a format this browser can’t read.`);
  }
  try {
    const { width, height } = image;
    if (!width || !height) throw new PhotoProblem(`${label(file)} couldn’t be opened as a photo.`);
    const scale = Math.min(1, PHOTO_EDGE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new PhotoProblem(`${label(file)} is too large for this device to shrink. Try a smaller copy.`);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(image.source, 0, 0, w, h);
    let blob = await toBlob(canvas, PHOTO_QUALITY);
    if (blob && blob.size > MAX_UPLOAD) blob = await toBlob(canvas, 0.7);
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new PhotoProblem(`${label(file)} is too large for this device to shrink. Try a smaller copy.`);
    if (blob.size > MAX_UPLOAD) throw new PhotoProblem(`${label(file)} is still too big after shrinking.`);
    return { blob, width: w, height: h, small: Math.max(w, h) < SMALL_EDGE };
  } finally {
    image.done();
  }
}

export function photosBusy() {
  return up.busy;
}

function statusText(state) {
  if (up.swap) return up.busy ? 'Swapping photo…' : up.added ? 'Photo swapped.' : 'Swap unsuccessful. Check your photos before retrying.';
  if (up.busy) return `Adding photo ${up.index} of ${up.total}…`;
  if (!up.total) return '';
  const failed = up.total - up.added;
  const added = up.added === 1 ? 'Added 1 photo.' : `Added ${up.added} photos.`;
  if (!failed) return added;
  if (!up.added) return up.total === 1 ? 'That photo wasn’t added.' : `None of the ${up.total} photos were added.`;
  return `${added} ${failed === 1 ? '1 wasn’t' : `${failed} weren’t`} added.`;
}

function countText(state) {
  const n = (state.photos || []).length;
  if (!n) return 'No photos yet.';
  return n === 1 ? '1 photo' : `${n} photos`;
}

export function photosSectionHtml(state, esc) {
  const photos = state.photos || [];
  const today = state.photo?.id;
  const full = photos.length >= MAX_PHOTOS;
  const status = statusText(state);
  return `<section class="settings-block" aria-labelledby="photos-heading">
    <h2 id="photos-heading">Photos</h2>
    <p>Keep up to ${MAX_PHOTOS} photos. The frame shuffles them daily without repeats until each has had a turn. Finished cards reveal it, and it fills the screen once today’s chores are done.</p>
    <p class="hint">Photos are shrunk on this device before they upload, so they stay sharp on the iPad without filling storage. Location details are removed. Keep your originals. The app’s daily copies cover chores and settings only. To save the photos too, use Download with photos in Backup.</p>
    <div class="photo-actions">
      <button class="solid" id="photo-add" type="button" data-photo="pick" ${up.busy || full ? 'disabled' : ''}>${up.busy ? 'Adding photos…' : 'Add photos'}</button>
      <label class="sr-only" for="photo-input">Choose photos</label>
      <input class="photo-input" id="photo-input" type="file" accept="image/*" multiple tabindex="-1">
      <p class="photo-count num">${esc(full ? `${photos.length} photos. Swap any photo or remove photos to get below ${MAX_PHOTOS} before adding more.` : countText(state))}</p>
    </div>
    <dialog id="photo-tip" aria-labelledby="tip-title">
      <h3 id="tip-title">Horizontal photos look best.</h3>
      <p>Portrait and square photos work too.</p>
      <p class="swap-warning" hidden>The old photo will be deleted after the new one saves.</p>
      <div class="sheet-actions">
        <button class="ghost" type="button" data-photo="cancel">Cancel</button>
        <button class="solid" type="button" data-photo="choose">Choose photos</button>
      </div>
    </dialog>
    <p class="photo-status${up.busy ? ' busy' : ''}" role="status" aria-live="polite">${esc(status)}</p>
    ${up.notes.length ? `<ul class="photo-notes">${up.notes.map((note) => `<li>${esc(note)}</li>`).join('')}</ul>` : ''}
    ${photos.length ? `<ul class="photo-grid">
      ${photos.map((id, index) => {
        const asking = up.confirm === id;
        return `<li class="photo-tile${today === id ? ' today' : ''}">
          <img src="/photos/${esc(id)}" alt="Photo ${index + 1}${today === id ? ', showing today' : ''}" loading="lazy" decoding="async">
          ${today === id ? '<span class="photo-today">Today</span>' : ''}
          ${asking
            ? `<div class="photo-confirm">
                <button class="ghost" type="button" data-photo="keep" data-id="${esc(id)}" id="photo-keep-${esc(id)}">Keep</button>
                <button class="solid" type="button" data-photo="remove" data-id="${esc(id)}" ${up.removing === id ? 'disabled' : ''}>Remove</button>
              </div>`
            : `<div class="photo-buttons">
                <button type="button" data-photo="swap" data-id="${esc(id)}" aria-label="Swap photo ${index + 1}" ${up.busy ? 'disabled' : ''}>Swap</button>
                <button class="photo-remove" type="button" data-photo="ask" data-id="${esc(id)}" id="photo-ask-${esc(id)}" aria-label="Remove photo ${index + 1}">Remove</button></div>`}
        </li>`;
      }).join('')}
    </ul>` : ''}
  </section>`;
}

let helpers = null;

async function addFiles(files, swap = null) {
  const { api, render, setState, onAuth, setFocus, setBusy, flushMissedRefresh, getState } = helpers;
  const list = [...files];
  if (!list.length) return;
  up.swap = swap;
  up.busy = true;
  up.total = list.length;
  up.index = 0;
  up.added = 0;
  up.notes = [];
  up.confirm = null;
  setFocus('photo-add');
  render();
  const status = () => {
    const el = document.querySelector('.photo-status');
    if (el) el.textContent = statusText(getState());
  };
  for (const file of list) {
    up.index += 1;
    status();
    const room = MAX_PHOTOS - (getState()?.photos || []).length;
    if (!swap && room <= 0) { up.notes.push(`${label(file)} wasn’t added. This app keeps up to ${MAX_PHOTOS} photos.`); continue; }
    let shrunk;
    try {
      shrunk = await shrinkPhoto(file);
    } catch (error) {
      up.notes.push(error instanceof PhotoProblem ? error.message : `${label(file)} couldn’t be opened as a photo.`);
      continue;
    }
    setBusy(true);
    try {
      const next = await api(swap ? `/api/photos/${encodeURIComponent(swap)}` : '/api/photos', { method: swap ? 'PUT' : 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: shrunk.blob });
      setState(next);
      if (next.warning) up.notes.push(next.warning);
      up.added += 1;
      if (shrunk.small) up.notes.push(`${label(file)} is small (${shrunk.width} × ${shrunk.height}), so it may look soft full screen.`);
    } catch (error) {
      if (error.status === 401) { setBusy(false); up.busy = false; onAuth(); return; }
      const why = error.message && error.message !== 'Failed to fetch' && error.message !== 'Load failed'
        ? error.message
        : 'The connection dropped. Try again when you’re back online.';
      up.notes.push(`${label(file)} wasn’t added. ${why}`);
    } finally {
      setBusy(false);
    }
    // Keep the screen current between photos without a full redraw.
    const count = document.querySelector('.photo-count');
    if (count) count.textContent = countText(getState());
  }
  up.busy = false;
  setFocus('photo-add');
  render();
  flushMissedRefresh();
}

async function removePhoto(id) {
  const { api, render, setState, onAuth, showToast, setFocus, setBusy, flushMissedRefresh, isBusy } = helpers;
  if (up.removing || isBusy()) return;
  up.removing = id;
  setBusy(true);
  render();
  try {
    const next = await api(`/api/photos/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setState(next);
    if (next.warning) up.notes.push(next.warning);
    up.confirm = null;
    setFocus('photo-add');
  } catch (error) {
    if (error.status === 401) onAuth();
    else showToast(error.message || 'That photo wasn’t removed. Try again.');
  } finally {
    up.removing = null;
    setBusy(false);
    render();
    flushMissedRefresh();
  }
}

export function resetPhotos() {
  if (up.busy) return;
  up.swap = null;
  up.total = 0;
  up.added = 0;
  up.notes = [];
  up.confirm = null;
}

export function bindPhotos(app, given) {
  helpers = given;
  if (app.dataset.photosBound) return;
  app.dataset.photosBound = '1';

  app.addEventListener('click', (event) => {
    const button = event.target.closest('[data-photo]');
    if (!button || !app.contains(button) || button.disabled) return;
    const action = button.dataset.photo;
    if (up.busy || up.removing) return;
    const tip = document.getElementById('photo-tip');
    if (action === 'swap' || action === 'pick') {
      const swap = action === 'swap';
      tip.dataset.replace = swap ? button.dataset.id : '';
      tip.querySelector('.swap-warning').hidden = !swap;
      tip.querySelector('[data-photo="choose"]').textContent = swap ? 'Choose replacement' : 'Choose photos';
      tip.showModal();
      return;
    }
    if (action === 'cancel') { tip.close(); return; }
    if (action === 'choose') {
      const input = document.getElementById('photo-input');
      input.dataset.replace = tip.dataset.replace;
      input.multiple = !input.dataset.replace;
      input.value = '';
      tip.close();
      input.click();
      return;
    }
    if (action === 'ask') { up.confirm = button.dataset.id; helpers.setFocus(`photo-keep-${button.dataset.id}`); helpers.render(); return; }
    if (action === 'keep') { const id = up.confirm; up.confirm = null; helpers.setFocus(`photo-ask-${id}`); helpers.render(); return; }
    if (action === 'remove') removePhoto(button.dataset.id);
  });

  app.addEventListener('change', (event) => {
    if (event.target.id !== 'photo-input') return;
    const files = event.target.files;
    if (!files?.length || up.busy || up.removing) return;
    const swap = event.target.dataset.replace;
    if (swap && !window.confirm('Swap this photo and delete the old copy after saving?')) return;
    addFiles(files, swap);
  });
}

// The day's photo, kept as one element across redraws so the iPad never flickers.
let sceneImg = null;

function fitPhoto() {
  if (!sceneImg || !sceneImg.naturalWidth) return;
  const box = sceneImg.parentElement?.getBoundingClientRect();
  if (!box || !box.width || !box.height) return;
  const photoWide = sceneImg.naturalWidth >= sceneImg.naturalHeight;
  const boxWide = box.width >= box.height;
  // Same shape as the screen: fill it. A tall photo on a wide screen: show it whole over a soft copy of itself.
  sceneImg.parentElement.classList.toggle('photo-contain', photoWide !== boxWide);
}

export function attachScenePhoto(app, state) {
  const scene = app.querySelector('.scene');
  if (!scene) return;
  const id = state?.photo?.id;
  if (!id || !(state.photos || []).includes(id)) { scene.classList.remove('has-photo'); return; }
  const src = `/photos/${id}`;
  if (!sceneImg || sceneImg.dataset.id !== id) {
    sceneImg = new Image();
    sceneImg.className = 'scene-photo';
    sceneImg.alt = '';
    sceneImg.decoding = 'async';
    sceneImg.dataset.id = id;
    sceneImg.addEventListener('load', fitPhoto);
    sceneImg.addEventListener('error', (event) => {
      const image = event.currentTarget;
      if (image !== sceneImg) return;
      const parent = image.parentElement;
      parent?.classList.remove('has-photo', 'photo-contain');
      parent?.style.removeProperty('--photo');
      image.remove();
      sceneImg = null;
    });
    sceneImg.src = src;
  }
  scene.classList.add('has-photo');
  scene.style.setProperty('--photo', `url("${src}")`);
  scene.prepend(sceneImg);
  fitPhoto();
}

export function refitPhoto() {
  fitPhoto();
}
