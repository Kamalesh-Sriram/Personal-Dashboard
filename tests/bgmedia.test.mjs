import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bgKind, checkBgFile, videoShouldPlay, keepOriginal, BG_KEYS } from '../app/js/bgmedia.js';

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
test('keepOriginal keeps sharp files and re-encodes only the oversized', () => {
  assert.equal(keepOriginal(f('image/jpeg', 40), { width: 7680, height: 4320 }), true);
  assert.equal(keepOriginal(f('image/avif', 5), { width: 3000, height: 2000 }), true);
  assert.equal(keepOriginal(f('image/jpeg', 41), { width: 4000, height: 3000 }), false);
  assert.equal(keepOriginal(f('image/png', 5), { width: 7681, height: 100 }), false);
  assert.equal(keepOriginal(f('image/gif', 1), { width: 100, height: 100 }), false);
});
