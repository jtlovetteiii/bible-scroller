'use strict';

const { FIXTURE_DATA } = require('./fixture-data');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { resolveRoom, screenAngleDeg, photoAngleDeg, arcminPerPx, loadRoom, sizeBudget } = require('../scripts/room');

const ROOT = path.resolve(__dirname, '..');
const close = (a, b, eps = 0.05) => assert.ok(Math.abs(a - b) < eps, `${a} is not within ${eps} of ${b}`);

test('angle given directly', () => {
  assert.equal(screenAngleDeg({ angle_deg: 9 }), 9);
});

test('angle from screen width and distance', () => {
  // A 3m screen seen from 20m spans 2·atan(1.5/20) ≈ 8.58°.
  close(screenAngleDeg({ width_m: 3, distance_m: 20 }), 8.58);
});

test('angle from a photo: a centered screen matches the simple lens formula', () => {
  // 36mm-equivalent, 4:3: the frame is 34.62mm wide. A screen spanning the
  // middle 20% of a 4000px frame covers 2·atan(0.1·34.62/36) ≈ 10.99°.
  close(photoAngleDeg({ image_width_px: 4000, focal_35mm: 36, screen_left_px: 1600, screen_right_px: 2400 }), 10.99);
});

test('angle from a photo: the same width off to one side spans less', () => {
  const centered = photoAngleDeg({ image_width_px: 4000, focal_35mm: 36, screen_left_px: 1600, screen_right_px: 2400 });
  const offside = photoAngleDeg({ image_width_px: 4000, focal_35mm: 36, screen_left_px: 200, screen_right_px: 1000 });
  assert.ok(offside < centered);
});

test('3:2 frames are wider for the same focal length, so the same pixels span more', () => {
  const p = { image_width_px: 4000, focal_35mm: 36, screen_left_px: 1600, screen_right_px: 2400 };
  assert.ok(photoAngleDeg({ ...p, aspect: '3:2' }) > photoAngleDeg(p));
});

test('defaults, and arcminutes per slide pixel', () => {
  const room = resolveRoom({ screen: { angle_deg: 8 } });
  assert.equal(room.acuityArcmin, 1);
  assert.equal(room.blackFloor, 0.3);
  close(arcminPerPx(room, 1456), 8 * 60 / 1456, 1e-9);
});

test('bad profiles are refused with a message naming the field', () => {
  assert.throws(() => resolveRoom({}), /screen/);
  assert.throws(() => resolveRoom({ screen: { width_m: 3 } }), /distance_m/);
  assert.throws(() => resolveRoom({ screen: { angle_deg: 8 }, black_floor: 1 }), /black_floor/);
  assert.throws(() => resolveRoom({ screen: { angle_deg: 8 }, legibility: { min_arcmin: 8, comfortable_arcmin: 6 } }), /comfortable_arcmin/);
  assert.throws(() => photoAngleDeg({ image_width_px: 100, focal_35mm: 36, screen_left_px: 50, screen_right_px: 40 }), /greater/);
});

test('every profile in rooms/ loads', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'rooms')).filter(f => f.endsWith('.json'))) {
    const room = loadRoom(ROOT, `rooms/${f}`);
    assert.ok(room.screenAngleDeg > 1 && room.screenAngleDeg < 90, `${f}: ${room.screenAngleDeg}°`);
  }
});

test('the sanctuary photo measures about 7.9°', () => {
  close(loadRoom(ROOT, 'rooms/sanctuary.json').screenAngleDeg, 7.88);
});

test("size budget converts the room's angles to slide pixels", () => {
  // 8° over 1456px = 0.33′/px; 6′ is 18.2px of x-height, 38px of Optima.
  const b = sizeBudget(resolveRoom({ screen: { angle_deg: 8 }, legibility: { min_arcmin: 6, comfortable_arcmin: 7 } }));
  close(b.minLetterPx, 18.2, 0.1);
  assert.equal(b.minBodyFontPx, 38);
  assert.ok(b.comfortableBodyFontPx > b.minBodyFontPx);
});
