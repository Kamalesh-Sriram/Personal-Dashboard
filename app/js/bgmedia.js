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
  if (!kind) throw new Error('Choose a JPG, PNG or WebP image, or an MP4 or WebM video.');
  const max = kind === 'video' ? BG_VIDEO_MAX : BG_IMAGE_MAX;
  if (file.size > max) throw new Error(`That file is over ${max / 1024 / 1024} MB. Export a smaller copy and try again.`);
  return kind;
}
/** A video plays only while the page is visible and motion is allowed; otherwise it rests on its first frame. */
export const videoShouldPlay = ({ hidden, motionOff }) => !hidden && !motionOff;
/** A JPEG, PNG, WebP or AVIF of at most 40 MB and 7680 px a side is stored untouched; anything else is re-encoded smaller. */
export const keepOriginal = (file, { width, height }) =>
  /^image\/(jpeg|png|webp|avif)$/.test(file.type) && file.size <= 40 * 1024 * 1024 && Math.max(width, height) <= 7680;
