#!/usr/bin/env node
/**
 * check-slides.js — readability check for a sermon slides-preview.html.
 *
 *   node scripts/check-slides.js passages/<date>/slides-preview.html [--out dir]
 *
 * Renders the preview in headless Chrome, through the Express server (the
 * backgrounds use server-relative /templates/ paths), and writes to --out
 * (default: passages/<date>/.check/):
 *   - report.txt        unintended line wraps, overflow, text off the slide
 *   - contact-sheet.png every slide as html2canvas renders it, numbered
 *   - slideN.jpg        each slide at full size
 *   - back-row.png      every slide as the farthest seat sees it (see below)
 *   - legibility.txt    every line of text's size as seen from that seat
 *
 * Back row: a room profile (rooms/*.json; --room, else config.json "room",
 * else rooms/default.json) says how large the screen looks from the farthest
 * seat and how much room light lifts the projected blacks. Each slide is
 * reduced to the detail the eye resolves at that size and washed out by that
 * floor. Text whose letters span less than the profile's minimum angle is a
 * problem; text under its comfortable angle is a warning, and so is small
 * text that is tinted rather than full ink. Warnings do not block export.
 *
 * With --export, it also writes the deck itself next to the preview, ready for
 * prep_sermon: Slide0.jpeg (a solid black slide, so the sanctuary can sit on
 * black and cut over to the scroller seamlessly) and Slide1..N.jpeg, all at
 * the same resolution and JPEG quality as the Export button. Any older
 * SlideN.jpeg files in that folder are removed first, so a shorter deck never
 * leaves stale slides behind. Export is refused if the report has problems.
 *
 * The images come from html2canvas, the same renderer the Export button uses,
 * so they show what the congregation will see, not what Chrome would paint.
 * html2canvas drops some CSS (e.g. filter, backdrop-filter, blend modes).
 *
 * Requires `npm start` to be running (PORT env var, default 3000), and
 * Chrome (CHROME env var, or the standard macOS / Linux locations).
 * Exits 0 if no problems were found, 1 if any were, 2 on usage/IO error.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const { loadRoom } = require('./room');
const { dataDir } = require('./data-path');
const PORT = process.env.PORT || 3000;

function usage(msg) {
  if (msg) console.error(`check-slides: ${msg}`);
  console.error('usage: node scripts/check-slides.js passages/<date>/slides-preview.html [--out dir] [--room rooms/<name>.json] [--export]');
  process.exit(2);
}

function findChrome() {
  const candidates = [
    process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p));
}

// Runs inside the page. Waits for fonts and backgrounds, measures every text
// element, then renders each slide with html2canvas and assembles a contact
// sheet. Results land in <pre id="check-slides-result"> as JSON for --dump-dom.
function inPageCheck(opts) {
  const TEXT = '.title, .series, .scripture-ref, .qualifier, .statement, .verse-text, .setup, .payoff, .verse-ref, .point, .section-label, .quote-text, .quote-attribution';
  // A statement split into .setup / .payoff is measured block by block; the
  // wrapper's height (two font sizes plus the rule) is not a line count.
  const isSplit = el => el.querySelector(':scope > .setup, :scope > .payoff');

  function lineHeight(el) {
    const cs = getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight);
    return Number.isFinite(lh) ? lh : parseFloat(cs.fontSize) * 1.2;
  }

  // Height of the text itself: padding and borders (e.g. a statement's
  // band) are not lines.
  function textHeight(el) {
    const cs = getComputedStyle(el);
    const px = p => parseFloat(cs[p]) || 0;
    return el.getBoundingClientRect().height
      - px('paddingTop') - px('paddingBottom') - px('borderTopWidth') - px('borderBottomWidth');
  }

  // Height of a line's letters as seen from the back row, in arcminutes:
  // x-height for mixed case, cap height for capitals. Italic below semibold
  // has thin strokes, which wash out first, so it counts for less. (Weight
  // alone is not penalized: a light weight the font lacks renders regular.)
  const metrics = document.createElement('canvas').getContext('2d');
  function letterSize(el, arcminPerPx) {
    const cs = getComputedStyle(el);
    const text = el.textContent.trim();
    const upper = cs.textTransform === 'uppercase' || (text === text.toUpperCase() && /[A-Z]/.test(text));
    metrics.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const px = metrics.measureText(upper ? 'H' : 'x').actualBoundingBoxAscent;
    let factor = 1;
    const thin = [];
    if (cs.fontStyle !== 'normal' && parseInt(cs.fontWeight, 10) < 600) { factor *= 0.85; thin.push('italic'); }
    const [r, g, b] = (cs.color.match(/[\d.]+/g) || [255, 255, 255]).map(Number);
    const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return { arcmin: px * arcminPerPx * factor, px, upper, thin, luminance };
  }

  function measure(slides) {
    const problems = [], warnings = [], legibility = [];
    const room = opts.room;
    slides.forEach((slide, i) => {
      const n = i + 1;
      const box = slide.getBoundingClientRect();
      const arcminPerPx = room.screenAngleDeg * 60 / slide.offsetWidth;
      slide.querySelectorAll(TEXT).forEach(el => {
        const text = el.textContent.replace(/\s+/g, ' ').trim();
        const short = text.length > 50 ? text.slice(0, 50) + '…' : text;
        const intended = el.querySelectorAll('br').length + 1;
        const lines = Math.round(textHeight(el) / lineHeight(el));
        if (lines > intended && !isSplit(el)) {
          problems.push(`Slide ${n}: "${short}" wraps to ${lines} lines (expected ${intended}) — shorten, add a <br>, or shrink it`);
        }
        const cs = getComputedStyle(el);
        if (text && !isSplit(el) && cs.visibility !== 'hidden' && el.getClientRects().length) {
          const size = letterSize(el, arcminPerPx);
          const what = `${size.upper ? 'capitals' : 'x-height'} ${size.px.toFixed(0)}px${size.thin.length ? ', ' + size.thin.join(', ') : ''}`;
          legibility.push(`Slide ${n}: ${size.arcmin.toFixed(1)}′  (${what})  "${short}"`);
          const tinted = size.luminance >= 0.3 && size.luminance < 0.8;  // not dark ink, not full ink
          if (size.arcmin < room.minArcmin) {
            problems.push(`Slide ${n}: "${short}" is too small to read from the back row: ${size.arcmin.toFixed(1)}′, minimum ${room.minArcmin}′ (${what}) — enlarge it${size.thin.length ? ' or use an upright or semibold face' : ''}`);
          } else if (size.arcmin < room.comfortableArcmin) {
            warnings.push(`Slide ${n}: "${short}" is small from the back row: ${size.arcmin.toFixed(1)}′, comfortable from ${room.comfortableArcmin}′ (${what})` +
              (tinted ? '; it is also tinted, and small text reads best in full ink' : ''));
          }
        }
        const r = el.getBoundingClientRect();
        if (r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom) {
          problems.push(`Slide ${n}: "${short}" extends past the edge of the slide`);
        }
      });
      // A quote's attribution is pinned to a corner, independent of the text,
      // so a long slide of quote text can run into it.
      const quote = slide.querySelector('.quote-text');
      const attribution = slide.querySelector('.quote-attribution');
      if (quote && attribution) {
        const q = quote.getBoundingClientRect(), a = attribution.getBoundingClientRect();
        const GAP = 24;
        if (q.left < a.right + GAP && a.left < q.right + GAP && q.top < a.bottom + GAP && a.top < q.bottom + GAP) {
          problems.push(`Slide ${n}: quote text runs into the attribution — split the quote across another slide`);
        }
      }
      const content = slide.querySelector('.content');
      if (content && content.scrollHeight > content.clientHeight + 1) {
        problems.push(`Slide ${n}: content is taller than the slide's text area (${content.scrollHeight}px > ${content.clientHeight}px)`);
      }
    });
    return { problems, warnings, legibility };
  }

  // The slide as the back row sees it: reduced to the detail the eye
  // resolves at the screen's apparent size, then washed out by room light
  // (projected black sits at blackFloor of white; white stays white).
  function backRow(canvas, width, height) {
    const room = opts.room;
    const eyeW = Math.max(1, Math.round(room.screenAngleDeg * 60 / room.acuityArcmin));
    const eye = document.createElement('canvas');
    eye.width = eyeW;
    eye.height = Math.max(1, Math.round(eyeW * canvas.height / canvas.width));
    const ectx = eye.getContext('2d');
    ectx.imageSmoothingQuality = 'high';
    ectx.drawImage(canvas, 0, 0, eye.width, eye.height);
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const octx = out.getContext('2d');
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(eye, 0, 0, width, height);
    octx.fillStyle = `rgba(255,255,255,${room.blackFloor})`;
    octx.fillRect(0, 0, width, height);
    return out;
  }

  async function run() {
    const out = { problems: [], warnings: [], legibility: [], slides: [], backrow: [], jpegs: [], sheet: null, backSheet: null };
    try {
      await document.fonts.ready;
      await Promise.all([...document.images].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
      const slides = [...document.querySelectorAll('.slide')];
      Object.assign(out, measure(slides));
      // Illustrations are CSS backgrounds (html2canvas ignores object-fit), so
      // document.images does not cover them; a bad path would export as black.
      await Promise.all(slides.map((slide, i) => {
        const el = slide.querySelector('.illustration');
        const url = el && (getComputedStyle(el).backgroundImage.match(/url\("?(.*?)"?\)/) || [])[1];
        if (!el) return null;
        if (!url) { out.problems.push(`Slide ${i + 1}: illustration has no background-image`); return null; }
        return new Promise(r => {
          const img = new Image();
          img.onload = r;
          img.onerror = () => { out.problems.push(`Slide ${i + 1}: illustration did not load (${url})`); r(); };
          img.src = url;
        });
      }));

      const W = 728, H = 408, COLS = 4, GAP = 8, LABEL = 28;
      const rows = Math.ceil(slides.length / COLS);
      const sheet = document.createElement('canvas');
      sheet.width = COLS * W + (COLS + 1) * GAP;
      sheet.height = rows * (H + LABEL) + (rows + 1) * GAP;
      const back = document.createElement('canvas');
      back.width = sheet.width;
      back.height = sheet.height;
      const ctx = sheet.getContext('2d'), bctx2 = back.getContext('2d');
      for (const c of [ctx, bctx2]) {
        c.fillStyle = '#111';
        c.fillRect(0, 0, sheet.width, sheet.height);
        c.font = '20px -apple-system, Helvetica, sans-serif';
      }

      for (let i = 0; i < slides.length; i++) {
        const canvas = await html2canvas(slides[i], {
          width: slides[i].offsetWidth,
          height: slides[i].offsetHeight,
          scale: 1,
          useCORS: true,
          logging: false,
        });
        // Per-slide review images are JPEG: as PNG, a deck with photographs
        // made the result too large for --dump-dom to return (~100 MB for 23 slides).
        out.slides.push(canvas.toDataURL('image/jpeg', 0.92));
        const seen = backRow(canvas, canvas.width, canvas.height);
        out.backrow.push(seen.toDataURL('image/jpeg', 0.92));
        if (opts.export) {
          if (i === 0) {
            // Slide0: solid black at the deck's resolution.
            const black = document.createElement('canvas');
            black.width = canvas.width;
            black.height = canvas.height;
            const bctx = black.getContext('2d');
            bctx.fillStyle = '#000';
            bctx.fillRect(0, 0, black.width, black.height);
            out.jpegs.push(black.toDataURL('image/jpeg', 0.95));
          }
          out.jpegs.push(canvas.toDataURL('image/jpeg', 0.95)); // same quality as the Export button
        }
        const x = GAP + (i % COLS) * (W + GAP);
        const y = GAP + Math.floor(i / COLS) * (H + LABEL + GAP);
        ctx.fillStyle = '#ccc';
        ctx.fillText(`Slide ${i + 1}`, x, y + 20);
        ctx.drawImage(canvas, x, y + LABEL, W, H);
        bctx2.fillStyle = '#ccc';
        bctx2.fillText(`Slide ${i + 1}`, x, y + 20);
        bctx2.drawImage(seen, x, y + LABEL, W, H);
      }
      out.sheet = sheet.toDataURL('image/png');
      out.backSheet = back.toDataURL('image/png');
    } catch (err) {
      out.error = String(err && err.stack || err);
    }
    const pre = document.createElement('pre');
    pre.id = 'check-slides-result';
    pre.textContent = JSON.stringify(out);
    document.body.appendChild(pre);
  }

  window.addEventListener('load', run);
}

function main() {
  const args = process.argv.slice(2);
  const preview = args.find((a, i) => !a.startsWith('--') && !['--out', '--room'].includes(args[i - 1]));
  if (!preview) usage();
  const absPreview = path.resolve(preview);
  if (!fs.existsSync(absPreview)) usage(`no such file: ${preview}`);
  // The running server mounts <data dir>/passages at /passages (scripts/data-path.js).
  const DATA_DIR = dataDir();
  const rel = path.relative(DATA_DIR, absPreview);
  if (!rel.startsWith(`passages${path.sep}`)) usage(`the preview must live under ${path.join(DATA_DIR, 'passages')} so the server can serve it`);

  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 ? path.resolve(args[outIdx + 1] || usage('--out needs a directory'))
    : path.join(path.dirname(absPreview), '.check');

  const doExport = args.includes('--export');

  const roomIdx = args.indexOf('--room');
  let room;
  try {
    room = loadRoom(ROOT, roomIdx >= 0 ? (args[roomIdx + 1] || usage('--room needs a profile path')) : null);
  } catch (err) {
    usage(err.message);
  }

  const chrome = findChrome();
  if (!chrome) usage('Chrome not found; set CHROME to its executable');

  // A sibling copy with the check script injected, so relative paths resolve
  // (no leading dot: express.static refuses to serve dotfiles)
  // exactly as they do for the real preview.
  const html = fs.readFileSync(absPreview, 'utf8');
  if (!html.includes('</body>')) usage('preview has no </body>');
  const probe = path.join(path.dirname(absPreview), '_check-slides-probe.html');
  fs.writeFileSync(probe, html.replace('</body>', `<script>(${inPageCheck})(${JSON.stringify({ export: doExport, room })});</script>\n</body>`));

  let dom;
  // Its own throwaway profile: sharing the default one with a Chrome the user
  // has open can leave headless Chrome waiting on the profile lock forever.
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'check-slides-'));
  try {
    const url = `http://localhost:${PORT}/${path.relative(DATA_DIR, probe).split(path.sep).join('/')}`;
    dom = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${profile}`,
      '--window-size=1600,1000', '--virtual-time-budget=120000',
      '--dump-dom', url,
    ], { maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  } finally {
    fs.unlinkSync(probe);
    fs.rmSync(profile, { recursive: true, force: true });
  }

  const m = dom.match(/<pre id="check-slides-result">([\s\S]*?)<\/pre>/);
  if (!m) {
    console.error(`check-slides: no result from the page — is the server running on port ${PORT} (npm start)?`);
    process.exit(2);
  }
  const unescape = s => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const result = JSON.parse(unescape(m[1]));
  if (result.error) {
    console.error(`check-slides: in-page error: ${result.error}`);
    process.exit(2);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const png = dataUrl => Buffer.from(dataUrl.split(',')[1], 'base64');
  result.slides.forEach((d, i) => fs.writeFileSync(path.join(outDir, `slide${i + 1}.jpg`), png(d)));
  fs.writeFileSync(path.join(outDir, 'contact-sheet.png'), png(result.sheet));
  result.backrow.forEach((d, i) => fs.writeFileSync(path.join(outDir, `back-row${i + 1}.jpg`), png(d)));
  fs.writeFileSync(path.join(outDir, 'back-row.png'), png(result.backSheet));

  const roomLine = `Back row: ${room.name} (${room.source}): screen spans ${room.screenAngleDeg.toFixed(1)}°; ` +
    `text needs ${room.minArcmin}′, comfortable from ${room.comfortableArcmin}′.`;
  fs.writeFileSync(path.join(outDir, 'legibility.txt'),
    `${roomLine}\nLetter size of every line of text as seen from that seat (x-height, or cap height for capitals):\n\n` +
    result.legibility.join('\n') + '\n');

  let report = result.problems.length
    ? result.problems.join('\n')
    : `No wrap, overflow or legibility problems in ${result.slides.length} slides.`;
  if (result.warnings.length) report += `\n\nBack-row warnings (do not block export):\n${result.warnings.join('\n')}`;
  fs.writeFileSync(path.join(outDir, 'report.txt'), `${roomLine}\n\n${report}\n`);

  console.log(roomLine + '\n');
  console.log(report);
  const outRel = f => path.relative(process.cwd(), path.join(outDir, f));
  console.log(`\nContact sheet: ${outRel('contact-sheet.png')}`);
  console.log(`Back-row view: ${outRel('back-row.png')}`);
  console.log(`Per-slide images: ${path.relative(process.cwd(), outDir)}/slideN.jpg, back-rowN.jpg; sizes in ${outRel('legibility.txt')}`);

  if (doExport) {
    if (result.problems.length) {
      console.error('\nExport refused: fix the problems above and re-run with --export.');
      process.exit(1);
    }
    const deckDir = path.dirname(absPreview);
    const stale = fs.readdirSync(deckDir).filter(f => /^Slide\d+\.jpe?g$/i.test(f));
    stale.forEach(f => fs.unlinkSync(path.join(deckDir, f)));
    result.jpegs.forEach((d, i) => fs.writeFileSync(path.join(deckDir, `Slide${i}.jpeg`), png(d)));
    console.log(`\nExported Slide0.jpeg (black) + Slide1–${result.jpegs.length - 1}.jpeg to ${path.relative(process.cwd(), deckDir)}/` +
      (stale.length ? ` (replaced ${stale.length} older SlideN.jpeg files)` : ''));
  }
  process.exit(result.problems.length ? 1 : 0);
}

main();
