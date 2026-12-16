/* ══════════════════════════════════════════════════════════════════════
   THEME: turns settings into attributes and CSS variables on <html>.

   The background image is stored in IndexedDB on this device only (it is
   far too large for the synced document, and it never leaves the browser).
   Photos are re-drawn through a canvas at full size (down to 7680 px a side
   at most) and saved as WebP, or JPEG where WebP cannot be encoded. That
   strips any EXIF/location metadata; the camera's orientation is applied first.
   ══════════════════════════════════════════════════════════════════════ */
import * as E from './engine.js';
import { S } from './store.js';
import { onColor, safeColor, clamp, hexToRgb } from './util.js';
import { BG_KEYS, checkBgFile, videoShouldPlay, bgSize } from './bgmedia.js';

export const ACCENTS = [
  ['Cyan', '#2BD4F0'], ['Gold', '#E0B25A'], ['Ember', '#F2793A'], ['Vision blue', '#2F7BFF'],
  ['Violet', '#8B7CF6'], ['Mint', '#2BF0A0'], ['Rose', '#EE5D8C'], ['Slate', '#C5C9D0']
];

const LOOK_KEY = 'hq.v5.look';
const CLASSIC_FONTS = 'https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;700&display=swap';
let bgUrl = null, bgIsVideo = false;
/** Ring colours used until the owner picks one (Settings > Home dial): the third and second swatches. */
export const DIAL_DEFAULTS = { day: '#2BF0A0', rival: '#8AB4F8' };
/** The dark backdrop is #07090C with 3% of the accent mixed in (see tokens.css). */
function tintedBg(accent) {
  const rgb = hexToRgb(accent), base = [7, 9, 12];
  return '#' + rgb.map((v, i) => Math.round(base[i] + (v - base[i]) * 0.03).toString(16).padStart(2, '0')).join('');
}

/** Dark only for now. Light mode is parked for a later release: its tokens stay in tokens.css,
 *  and settings.theme is still stored, so bringing it back is a matter of reading it here again. */
export function resolvedTheme() { return 'dark'; }

export function applyTheme() {
  const st = S(), s = st.settings, root = document.documentElement;
  const campaign = E.campaignRed();
  root.dataset.theme = resolvedTheme();
  root.dataset.campaign = campaign ? 'on' : 'off';
  root.dataset.font = s.font;
  // The classic faces are the only thing fetched from a third party, and
  // only while that typeface is selected.
  const link = document.getElementById('hq-fonts');
  if (s.font === 'classic' && !link) {
    const l = document.createElement('link');
    l.id = 'hq-fonts'; l.rel = 'stylesheet'; l.href = CLASSIC_FONTS;
    document.head.appendChild(l);
  } else if (s.font !== 'classic' && link) link.remove();
  root.dataset.corners = s.corners;
  root.dataset.density = s.density;
  root.dataset.sidebar = s.sidebar;
  root.dataset.motion = s.reduceMotion ? 'off' : (s.motion || 'full');

  const accent = safeColor(s.accent, '#E0B25A');
  if (campaign) {                       // the stylesheet's campaign red must win
    root.style.removeProperty('--accent');
    root.style.removeProperty('--on-accent');
  } else {
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--on-accent', onColor(accent));
  }

  // The Home dial's two rings can each have their own colour, and keep it in a campaign.
  const dial = s.dial || {};
  [['--dial-day', dial.day ?? DIAL_DEFAULTS.day], ['--dial-rival', dial.rival ?? DIAL_DEFAULTS.rival]].forEach(([k, v]) => {
    if (/^#[0-9a-fA-F]{6}$/.test(v || '')) root.style.setProperty(k, v); else root.style.removeProperty(k);
  });

  // Background image. Floors on dim and glass are what guarantee legibility.
  const on = !!(s.bg.on && bgUrl);
  root.dataset.bg = on ? 'on' : 'off';
  root.style.setProperty('--bg-dim', String(clamp(s.bg.dim, 35, 95) / 100));
  root.style.setProperty('--bg-blur', clamp(s.bg.blur, 0, 30) + 'px');
  root.dataset.bgblur = clamp(s.bg.blur, 0, 30) > 0 ? 'on' : '0';
  root.style.setProperty('--glass', clamp(s.bg.glass, 55, 100) + '%');
  const bg = document.getElementById('bg');
  if (bg) {
    bg.style.backgroundImage = on && !bgIsVideo ? `url("${bgUrl}")` : '';
    let v = bg.querySelector('video');
    if (on && bgIsVideo) {
      if (!v) {
        v = document.createElement('video');
        v.muted = v.loop = v.playsInline = v.autoplay = true;
        v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
        ['loadeddata', 'pause', 'stalled', 'ended'].forEach(e => v.addEventListener(e, syncBgVideo));   // the browser can pause or stall it on its own (power saving, a hidden window): start it again while it should play
        bg.appendChild(v);
      }
      if (v.getAttribute('src') !== bgUrl) v.src = bgUrl;
    } else if (v) v.remove();
    syncBgVideo();
  }

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = campaign ? '#0A0707' : root.dataset.theme === 'light' ? '#EEEDE8' : tintedBg(accent);
  document.title = st.profile.name || 'Dashboard';

  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify({
      theme: s.theme, campaign, font: s.font, corners: s.corners, density: s.density,
      sidebar: s.sidebar, accent, onAccent: onColor(accent)
    }));
  } catch { /* storage blocked: the only cost is a flash on next load */ }
}

/** Plays while the page is visible and motion is allowed; otherwise rests on the first frame. */
export function syncBgVideo() {
  const v = document.querySelector('#bg video'); if (!v) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (videoShouldPlay({ hidden: document.hidden, motionOff: reduced || document.documentElement.dataset.motion === 'off' })) { if (v.paused || v.ended) v.play().catch(() => {}); }
  else { v.pause(); if (document.hidden === false) v.currentTime = 0; }
}
document.addEventListener('visibilitychange', syncBgVideo);
addEventListener('pageshow', syncBgVideo);
addEventListener('focus', syncBgVideo);
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', syncBgVideo);
addEventListener('hashchange', syncBgVideo);
// A pause the browser causes with no event we hear (an occluded window, a throttled background tab, a stalled decoder) is caught within 3 s; a frame that stopped advancing is nudged.
let lastCt = -1;
setInterval(() => {
  const v = document.querySelector('#bg video');
  syncBgVideo();
  if (v && !v.paused && !document.hidden && v.currentTime === lastCt && v.readyState < 4) v.currentTime = v.currentTime;
  lastCt = v ? v.currentTime : -1;
}, 3000);

/* ── IndexedDB: one tiny key/value store for device-local assets ── */
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('hq-assets', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function kv(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadBgImage() {
  try {
    const video = await kv('readonly', s => s.get(BG_KEYS.video));
    const blob = video || await kv('readonly', s => s.get(BG_KEYS.image));
    if (bgUrl) URL.revokeObjectURL(bgUrl);
    bgUrl = blob ? URL.createObjectURL(blob) : null;
    bgIsVideo = !!(video && blob);
  } catch { bgUrl = null; bgIsVideo = false; }
  applyTheme();
  return !!bgUrl;
}
export const hasBgImage = () => !!bgUrl;

/** Image or video. A video is stored as it is (no re-encode); an image is re-saved below. */
export async function setBgMedia(file) {
  if (checkBgFile(file) === 'video') {
    await kv('readwrite', s => s.put(file, BG_KEYS.video));
    await kv('readwrite', s => s.delete(BG_KEYS.image));
    return loadBgImage();
  }
  await setBgImage(file);
}
export async function setBgImage(file) {
  if (checkBgFile(file) !== 'image') throw new Error('Choose a JPG, PNG, WebP or AVIF image.');
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('This device could not open that image. It may be too large for its memory. Try a smaller copy.'); }
  const canvasAt = ({ width, height }) => { const c = document.createElement('canvas'); c.width = width; c.height = height; return c; };
  let canvas = canvasAt(bgSize(bmp.width, bmp.height)), ctx = canvas.getContext('2d');
  if (!ctx) { canvas = canvasAt(bgSize(bmp.width, bmp.height, true)); ctx = canvas.getContext('2d'); }   // full size first; a phone that refuses it gets the capped size
  if (!ctx) { if (bmp.close) bmp.close(); throw new Error('This browser could not process that image. Try a smaller copy.'); }   // a canvas over the browser's limit has no context
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  const enc = type => new Promise(r => canvas.toBlob(r, type, 0.95));
  let blob = await enc('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await enc('image/jpeg');   // a browser that cannot encode WebP hands back a PNG
  if (!blob) throw new Error('This browser could not process that image.');
  await kv('readwrite', s => s.put(blob, BG_KEYS.image));
  await kv('readwrite', s => s.delete(BG_KEYS.video));
  await loadBgImage();
}
/** A profile picture: centre-cropped to a square, 192 px, as a small JPEG data URL (it syncs with the profile). */
export async function avatarFromFile(file) {
  if (!file || !/^image\/(jpeg|png|webp|avif|gif)$/.test(file.type)) throw new Error('Choose a JPG, PNG or WebP image.');
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { throw new Error('This device could not open that image. Try a smaller copy.'); }
  const side = Math.min(bmp.width, bmp.height), out = 192;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = out;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  if (bmp.close) bmp.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}
export async function clearBgImage() {
  try { await kv('readwrite', s => { s.delete(BG_KEYS.video); return s.delete(BG_KEYS.image); }); } catch { /* nothing stored */ }
  await loadBgImage();
}
