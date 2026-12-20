#!/usr/bin/env node
/**
 * data-path.js — where this install keeps its local data.
 *
 * Local data is everything that is not ours to distribute or is specific to one
 * church: the song library, template backgrounds, dated passages and decks,
 * sermon outlines, the agent's state and credentials. It lives in a directory
 * named by SCROLLER_DATA_DIR, set in the root .env (or the environment), whose
 * layout MIRRORS the repo's:
 *
 *   $SCROLLER_DATA_DIR/songs/            the song library (*.md)
 *   $SCROLLER_DATA_DIR/templates/        backgrounds and per-template styles
 *   $SCROLLER_DATA_DIR/passages/         passage JSON, dated decks and previews
 *   $SCROLLER_DATA_DIR/outlines/         sermon outlines
 *   $SCROLLER_DATA_DIR/agent/state.db    email agent state
 *
 * So `songs/waymaker.md` in any doc or skill means `<data dir>/songs/waymaker.md`.
 * Unset, the data dir IS the repo root, which keeps a fresh clone working.
 *
 * Read-only lookups (templates, rooms) go through dataOrRepo(): the data dir
 * first, then the repo, so the repo's samples and defaults show through
 * wherever the data dir has nothing of its own.
 *
 * CLI (for shell scripts and skills):
 *   node scripts/data-path.js            print the data dir
 *   node scripts/data-path.js songs      print <data dir>/songs
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ENV_KEY = 'SCROLLER_DATA_DIR';

/**
 * SCROLLER_DATA_DIR from the environment, else from the root .env. Only this
 * one key is read from .env: loading the whole file would hand Node the
 * agent's credentials and switch on dev overrides (DECK_ASSET_BASE) that are
 * meant to be opt-in.
 */
function rawSetting() {
  if (process.env[ENV_KEY] !== undefined) return process.env[ENV_KEY].trim();
  const envFile = path.join(ROOT, '.env');
  if (!fs.existsSync(envFile)) return '';
  let value = '';
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(new RegExp(`^\\s*(?:export\\s+)?${ENV_KEY}\\s*=\\s*(.*)$`));
    if (m) value = m[1].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return value;
}

/** The data dir: absolute, `~` expanded, relative paths taken from the repo root. */
function dataDir() {
  const raw = rawSetting();
  if (!raw) return ROOT;
  const expanded = raw === '~' || raw.startsWith('~/') ? path.join(os.homedir(), raw.slice(1)) : raw;
  const dir = path.resolve(ROOT, expanded);
  // Set but missing is a misconfiguration, never a cue to fall back to the
  // repo: that would quietly build decks without the real library.
  if (!fs.existsSync(dir)) {
    throw new Error(`${ENV_KEY} is ${raw}, but ${dir} does not exist`);
  }
  return dir;
}

/** <data dir>/<parts...> */
function dataPath(...parts) {
  return path.join(dataDir(), ...parts);
}

/** The data dir's copy of a path if it has one, else the repo's. */
function dataOrRepo(...parts) {
  const own = dataPath(...parts);
  return fs.existsSync(own) ? own : path.join(ROOT, ...parts);
}

module.exports = { ROOT, ENV_KEY, dataDir, dataPath, dataOrRepo };

if (require.main === module) {
  try {
    console.log(dataPath(...process.argv.slice(2)));
  } catch (e) {
    console.error(`data-path: ${e.message}`);
    process.exit(2);
  }
}
