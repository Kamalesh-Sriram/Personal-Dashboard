/* Background media rules: pure, so they are tested in Node (tests/bgmedia.test.mjs). */
export const BG_IMAGE_MAX = 150 * 1024 * 1024;
export const BG_VIDEO_MAX = 200 * 1024 * 1024;
/** The IndexedDB key records the kind. Images kept their old key, so stored images still load. */
export const BG_KEYS = { image: 'bg', video: 'bg-video' };

/** 'image', 'video', or null for anything else. */
export function bgKind(file) {
  const t = file && file.type;
  if (/^image\/(jpeg|png|webp|avif|gif)$/.test(t)) return 'image';
  if (/^video\/(mp4|webm)$/.test(t)) return 'video';
  return null;
}
/** The kind, or an Error whose message is shown to the owner. */
export function checkBgFile(file) {
  const kind = bgKind(file);
  if (!kind) throw new Error('Choose a JPG, PNG, WebP or AVIF image, or an MP4 or WebM video.');
  const max = kind === 'video' ? BG_VIDEO_MAX : BG_IMAGE_MAX;
  if (file.size > max) throw new Error(`That file is over ${max / 1024 / 1024} MB. Export a smaller copy and try again.`);
  return kind;
}
/** A video plays only while the page is visible and motion is allowed; otherwise it rests on its first frame. */
export const videoShouldPlay = ({ hidden, motionOff }) => !hidden && !motionOff;
/** The size a photo is saved at: its own, unless the longer side is over 7680 px. `small` also caps the area at 4096 x 4096, the fallback when a phone browser refuses the full-size canvas. Every photo is re-drawn, which drops its EXIF and GPS data. */
export function bgSize(width, height, small = false) {
  const k = Math.min(1, 7680 / Math.max(width, height, 1), small ? 4096 / Math.sqrt(Math.max(width * height, 1)) : 1);
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
