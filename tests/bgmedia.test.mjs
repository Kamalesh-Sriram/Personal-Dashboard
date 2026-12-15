import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bgKind, checkBgFile, videoShouldPlay, bgSize, BG_KEYS } from '../app/js/bgmedia.js';

const f = (type, mb = 1) => ({ type, size: mb * 1024 * 1024 });
test('bgKind tells images, videos and the rest apart', () => {
  assert.equal(bgKind(f('image/png')), 'image');
  assert.equal(bgKind(f('video/mp4')), 'video');
  assert.equal(bgKind(f('video/webm')), 'video');
  assert.equal(bgKind(f('video/quicktime')), null);
  assert.equal(bgKind(null), null);
});
test('checkBgFile applies 150 MB to images and 200 MB to videos', () => {
  assert.equal(checkBgFile(f('video/mp4', 200)), 'video');
  assert.throws(() => checkBgFile(f('video/mp4', 201)), /200 MB/);
  assert.throws(() => checkBgFile(f('image/jpeg', 151)), /150 MB/);
  assert.throws(() => checkBgFile(f('text/plain')), /video/);
});
test('stored images keep their old key', () => assert.equal(BG_KEYS.image, 'bg'));
test('videoShouldPlay needs a visible page and motion allowed', () => {
  assert.equal(videoShouldPlay({ hidden: false, motionOff: false }), true);
  assert.equal(videoShouldPlay({ hidden: true, motionOff: false }), false);
  assert.equal(videoShouldPlay({ hidden: false, motionOff: true }), false);
});
test('bgSize keeps a photo at full size up to 7680 px; the small fallback also caps the area at 4096 x 4096', () => {
  assert.deepEqual(bgSize(4000, 3000), { width: 4000, height: 3000 });
  assert.deepEqual(bgSize(3840, 2160), { width: 3840, height: 2160 });
  assert.deepEqual(bgSize(7680, 4320), { width: 7680, height: 4320 });
  assert.deepEqual(bgSize(15360, 8640), { width: 7680, height: 4320 });
  assert.deepEqual(bgSize(7680, 4320, true), { width: 5461, height: 3072 });
  assert.deepEqual(bgSize(3000, 12000), { width: 1920, height: 7680 });
  assert.deepEqual(bgSize(1, 1), { width: 1, height: 1 });
});
