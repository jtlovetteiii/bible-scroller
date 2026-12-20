'use strict';
/**
 * room.js — the viewing conditions a slide deck is checked against.
 *
 * A room profile (rooms/*.json, see rooms/README.md) describes how big the
 * screen looks from the farthest seat that has to read it, and how much room
 * light washes the projected image out. check-slides.js turns that into a
 * back-row view of every slide and a legibility rule for every line of text.
 *
 * The screen's size is given one of three ways, whichever you can measure:
 *   screen.angle_deg                       the angle it spans, if you know it
 *   screen.width_m + screen.distance_m     a tape measure
 *   screen.photo                           a photo from the seat (see README)
 */

const fs = require('fs');
const path = require('path');
const { dataDir } = require('./data-path');

const DEG = Math.PI / 180;

/** Horizontal angle (degrees) the screen spans, from whichever measurement the profile has. */
function screenAngleDeg(screen) {
  if (!screen || typeof screen !== 'object') throw new Error('room profile has no "screen"');
  if (screen.angle_deg != null) return positive(screen.angle_deg, 'screen.angle_deg');
  if (screen.width_m != null || screen.distance_m != null) {
    const w = positive(screen.width_m, 'screen.width_m');
    const d = positive(screen.distance_m, 'screen.distance_m');
    return 2 * Math.atan(w / 2 / d) / DEG;
  }
  if (screen.photo) return photoAngleDeg(screen.photo);
  throw new Error('room profile "screen" needs angle_deg, width_m + distance_m, or photo');
}

/**
 * The angle between the screen's left and right edges in a photo taken from
 * the seat. focal_35mm is the 35mm-equivalent focal length from the photo's
 * EXIF data; for a 4:3 frame its width is 0.8 of the 43.27mm full-frame
 * diagonal (3:2 frames: aspect "3:2"). Each edge is projected through the
 * lens separately, so a screen off to one side of the frame is measured
 * correctly, not just one in the middle.
 */
function photoAngleDeg(photo) {
  const width = positive(photo.image_width_px, 'screen.photo.image_width_px');
  const focal = positive(photo.focal_35mm, 'screen.photo.focal_35mm');
  const left = number(photo.screen_left_px, 'screen.photo.screen_left_px');
  const right = number(photo.screen_right_px, 'screen.photo.screen_right_px');
  if (!(right > left)) throw new Error('screen.photo.screen_right_px must be greater than screen_left_px');
  const aspect = photo.aspect || '4:3';
  const [aw, ah] = aspect.split(':').map(Number);
  if (!(aw > 0 && ah > 0)) throw new Error(`screen.photo.aspect must look like "4:3", not "${aspect}"`);
  const frameWidthMm = 43.27 * aw / Math.hypot(aw, ah);       // same diagonal as 36x24mm
  const focalPx = focal / frameWidthMm * width;                 // focal length in image pixels
  const ray = x => Math.atan((x - width / 2) / focalPx);
  return (ray(right) - ray(left)) / DEG;
}

/**
 * Load a room profile. `override` is a path from --room; otherwise the
 * "room" entry in config.json, otherwise rooms/default.json.
 */
function loadRoom(root, override) {
  let rel = override;
  if (!rel) {
    const configPath = path.join(root, 'config.json');
    const config = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
    rel = config.room || 'rooms/default.json';
  }
  // The data dir's copy of a profile wins over the repo's (scripts/data-path.js).
  const file = [path.resolve(dataDir(), rel), path.resolve(root, rel)].find(f => fs.existsSync(f));
  if (!file) throw new Error(`room profile not found: ${rel}`);
  return resolveRoom(JSON.parse(fs.readFileSync(file, 'utf8')), path.relative(root, file));
}

/** Validate a parsed profile and fill in the derived numbers check-slides.js needs. */
function resolveRoom(profile, source = '(inline)') {
  const legibility = profile.legibility || {};
  const room = {
    source,
    name: profile.name || source,
    screenAngleDeg: screenAngleDeg(profile.screen),
    acuityArcmin: positive(profile.acuity_arcmin ?? 1, 'acuity_arcmin'),
    blackFloor: fraction(profile.black_floor ?? 0.3, 'black_floor'),
    minArcmin: positive(legibility.min_arcmin ?? 6, 'legibility.min_arcmin'),
    comfortableArcmin: positive(legibility.comfortable_arcmin ?? 8, 'legibility.comfortable_arcmin'),
  };
  if (room.comfortableArcmin < room.minArcmin) {
    throw new Error('legibility.comfortable_arcmin must be at least legibility.min_arcmin');
  }
  return room;
}

/** Arcminutes one slide pixel spans from the seat, for a slide this many pixels wide. */
function arcminPerPx(room, slideWidthPx) {
  return room.screenAngleDeg * 60 / slideWidthPx;
}

function number(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name} must be a number`);
  return v;
}
function positive(v, name) {
  if (number(v, name) <= 0) throw new Error(`${name} must be greater than 0`);
  return v;
}
function fraction(v, name) {
  if (number(v, name) < 0 || v >= 1) throw new Error(`${name} must be from 0 up to (not including) 1`);
  return v;
}

/**
 * x-height as a fraction of font-size for the slides' body face, as Chrome on
 * macOS renders it (from check-slides legibility.txt). Lets the generator turn
 * the room's angles into a smallest usable font-size before it writes a slide.
 */
const BODY_FACE = { name: 'Optima', xHeight: 0.48 };

/** The room's limits in slide pixels, for choosing sizes while generating. */
function sizeBudget(room, slideWidthPx = 1456) {
  const apx = arcminPerPx(room, slideWidthPx);
  const px = arcmin => arcmin / apx;
  return {
    arcminPerPx: apx,
    minLetterPx: px(room.minArcmin),
    comfortableLetterPx: px(room.comfortableArcmin),
    bodyFace: BODY_FACE.name,
    minBodyFontPx: Math.ceil(px(room.minArcmin) / BODY_FACE.xHeight),
    comfortableBodyFontPx: Math.ceil(px(room.comfortableArcmin) / BODY_FACE.xHeight),
  };
}

module.exports = { loadRoom, resolveRoom, screenAngleDeg, photoAngleDeg, arcminPerPx, sizeBudget };

// `node scripts/room.js [--room rooms/<name>.json]` prints the active room's
// limits, for whoever is choosing font sizes.
if (require.main === module) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--room');
  const room = loadRoom(path.resolve(__dirname, '..'), i >= 0 ? args[i + 1] : null);
  const b = sizeBudget(room);
  console.log(`Room: ${room.name} (${room.source}); the screen spans ${room.screenAngleDeg.toFixed(1)}° from the farthest seat.`);
  console.log(`On a 1456px slide, letters (x-height, or cap height for capitals) need at least ${b.minLetterPx.toFixed(0)}px; comfortable from ${b.comfortableLetterPx.toFixed(0)}px.`);
  console.log(`${b.bodyFace} (points, statements): font-size at least ${b.minBodyFontPx}px; comfortable from ${b.comfortableBodyFontPx}px.`);
  console.log('Thin italic counts for 15% less: give it more.');
}
