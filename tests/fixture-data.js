'use strict';
// Pin every test to the fixture data dir (tests/fixtures/data, which mirrors the
// repo layout like any SCROLLER_DATA_DIR). Require this FIRST in a test file:
// the scripts resolve their data paths when loaded, and the real .env may point
// SCROLLER_DATA_DIR at the real song library. CLI tests inherit it too.
//
// Its songs are public-domain hymns plus same-length placeholder versions of the
// copyrighted songs examples/2026-06-28.deck.json names: copyrighted lyrics never
// belong in this repo, not even as test data.
const path = require('node:path');

const FIXTURE_DATA = path.join(__dirname, 'fixtures', 'data');
process.env.SCROLLER_DATA_DIR = FIXTURE_DATA;

module.exports = { FIXTURE_DATA };
