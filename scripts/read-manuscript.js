#!/usr/bin/env node
'use strict';
/**
 * Read the pastor's full sermon manuscript (.docx) for prep_sermon_batch.
 *
 * The manuscript opens with an outline the pastor prepares for the media
 * operator (images, title, points, statements and verses, in order), then the
 * full manuscript body. The outline is usually right, but a late edit to the
 * body (a verse added, dropped or moved) sometimes never reaches it. This
 * script splits the two, lists the verses and points of each, and reports
 * where they disagree, so the model never has to read the body's prose.
 *
 *   node scripts/read-manuscript.js manuscript.docx
 *   node scripts/read-manuscript.js manuscript.docx --media passages/2026-12-13/illustrations
 *   node scripts/read-manuscript.js manuscript.docx --json
 *   node scripts/read-manuscript.js manuscript.docx --split 52
 *
 * Text output, in three parts:
 *   == SPLIT ==      where the outline ends and the body begins
 *   == OUTLINE ==    the outline, as read-outline.js prints it (images too)
 *   == RECONCILE ==  verses, points and outline paragraphs in body order:
 *                      =  in both, same place      +  only in the body
 *                      -  only in the outline      ~  in both, moved
 *                      r  same passage, other range
 *                      c  same words, cited (or a point labelled) on one side only
 *                      .  outline statement used inside a body paragraph
 *                      ?  last outline lines, which may be the body's opening
 *                      !  (after a mark) the verse text differs
 *                    Body text is printed for + and r, so the body itself
 *                    need not be read. In past manuscripts an outline-only
 *                    verse was always shown on Sunday, and a body-only verse
 *                    usually was not (a verse mentioned in passing).
 *
 * There is no marker at the boundary (no page break, no heading). The body
 * repeats the outline's verses, points and statements in nearly the same
 * order, so the split is where the paragraphs before it best re-appear in the
 * paragraphs after it. --split N (a paragraph number from SPLIT) overrides it.
 *
 * Exit: 0 when outline and body agree, 1 when they differ, 2 on usage/IO error.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseDocument, parseRels, imageSize } = require('./read-outline');

const TRANSLATIONS = ['NKJV', 'KJV', 'NIV', 'ESV', 'NASB', 'NLT', 'CSB', 'AMP', 'NRSV']
  .flatMap(t => [t, t.toLowerCase()]).join('|');
const REF = String.raw`(?:[1-3]\s*)?[A-Z][A-Za-z]+(?:\s+(?:of\s+)?[A-Z][a-z]+)*\.?\s+\d+\s*[:.]\s*\d+[\d\s,:;.\u2013\u2014-]*?`;
// "(John 1:11-13 NKJV)", "(Psalm 119:105, NKJV)", "(1 Peter 5.5 nkjv)", "(NKJV, John 14:6)",
// "(2 Samuel 7:12-13,16 NKJV)", "(Isaiah 9:6,7)" at the end of a paragraph.
const CITATION = new RegExp(String.raw`\(\s*(?:(?:${TRANSLATIONS})\s*,\s*)?(${REF})[\s,]*(?:${TRANSLATIONS})?\s*\)\s*[.,;:]?\s*$`);
// A reference alone on its line ("Luke 10:33-34 NKJV") cites the paragraph above it.
const BARE_REF = new RegExp(String.raw`^\s*(${REF})\s*(?:${TRANSLATIONS})?\s*$`);
const MAIN_POINT = /^(I|II|III|IV|V|VI|VII|VIII|IX|X)\.\s*(\S.*)$/;
const SUB_POINT = /^([A-H])\.\s*(\S.*)$/;
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const KEY_CHARS = 48; // an uncited paragraph is matched on its opening, since the body often abbreviates

const words = s => s.split(/\s+/).filter(Boolean).length;
const norm = s => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '');

/** "1 Peter 5.5" → "1 Peter 5:5"; "Isaiah 55:8–9" kept; spaces tidied. */
function cleanRef(ref) {
  return ref.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
    .replace(/^(.*?\s\d+)\s*\.\s*(\d)/, '$1:$2')
    .replace(/\s*:\s*/g, ':').replace(/\s*([,\u2013\u2014-])\s*/g, '$1')
    .replace(/[,.;:\s]+$/, '');
}
/** Comparison key: book and verses, dash and spacing insensitive. */
const refKey = ref => cleanRef(ref).toLowerCase().replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, '');

/** { book, chapter, verses:Set } for range comparison, or null. */
function parseRef(ref) {
  const m = cleanRef(ref).match(/^(.*?)\s(\d+):(.*)$/);
  if (!m) return null;
  const verses = new Set();
  for (const part of m[3].split(',')) {
    const [a, b] = part.split(/[\u2013\u2014-]/).map(Number);
    if (!a) continue;
    for (let v = a; v <= (b && b >= a && b - a < 200 ? b : a); v++) verses.add(v);
  }
  return { book: m[1].toLowerCase().replace(/\s+/g, ''), chapter: m[2], verses };
}

/** Verse text without its citation and inline verse numbers, for comparison. */
function verseBody(text) {
  return text.replace(CITATION, '').replace(/(^|[\s.,;:!?"”’…])\d{1,3}(?=\s*[“"‘']?[A-Za-z])/g, '$1').trim();
}

/**
 * One paragraph → an item. Cited verses are keyed by reference, points by
 * their wording, and any other paragraph of three or more words (a statement,
 * a title, or a verse the pastor did not cite) by its opening text.
 */
function classify(raw) {
  const t = raw.replace(INVISIBLE, '').replace(/^• /, '');
  const tkey = 't:' + norm(verseBody(t)).slice(0, KEY_CHARS);
  if (/^video\s*:/i.test(t)) return { kind: 'video', text: t };
  const cite = t.match(CITATION);
  if (cite) {
    const ref = cleanRef(cite[1]);
    return { kind: 'verse', ref, key: 'v:' + refKey(ref), tkey, text: t };
  }
  // A point's tkey is its wording alone, so an unlabelled copy ("• Praise is…") still pairs with it.
  let m = t.match(MAIN_POINT);
  const pkey = s => 't:' + norm(s).slice(0, KEY_CHARS);
  if (m && words(t) <= 25) return { kind: 'point', label: m[1], text: m[2].trim(), key: 'p:' + norm(m[2]), tkey: pkey(m[2]) };
  m = t.match(SUB_POINT);
  if (m && words(t) <= 25) return { kind: 'sub', label: m[1], text: m[2].trim(), key: 's:' + norm(m[2]), tkey: pkey(m[2]) };
  if (BARE_REF.test(t)) return { kind: 'other', text: t }; // a passage under the title, e.g. "Luke 1:26–38, 46–55"
  const k = norm(verseBody(t));
  if (words(t) < 3 || k.length < 8) return { kind: 'other', text: t };
  return { kind: 'text', text: t, key: tkey, tkey };
}


/** Blocks → items, aligned by index (null for images and blank lines), with bare references attached. */
function toItems(blocks) {
  const items = [];
  let last = -1;
  blocks.forEach((b, at) => {
    if (b.type !== 'text') { items.push(null); return; }
    const bare = b.text.replace(INVISIBLE, '').match(BARE_REF);
    const prev = items[last];
    if (bare && prev && prev.kind === 'text' && words(prev.text) >= 12) {
      const ref = cleanRef(bare[1]);
      items[last] = { ...prev, kind: 'verse', ref, key: 'v:' + refKey(ref), text: `${prev.text} (${ref})` };
      items.push(null);
      return;
    }
    const item = classify(b.text);
    item.at = at;
    items.push(item);
    last = at;
  });
  return items;
}

/** Longest common subsequence of two key lists → matched index pairs. */
function lcsPairs(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** LCS length of a[0:k] against a[k:], for every k, in one O(n²) pass per k. */
function lcsLength(a, b) {
  let prev = new Int32Array(b.length + 1), cur = new Int32Array(b.length + 1);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      cur[j] = a[i] === b[j] ? prev[j + 1] + 1 : Math.max(prev[j], cur[j + 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[0];
}

const MIN_REPEATS = 3;

/**
 * { split, from }: split is the index of the first body block. The body re-uses the outline's verses,
 * points and statements in nearly the same order, so the split is where the
 * blocks before it best re-appear in the blocks after it. That holds over a
 * run of paragraphs (the body's opening prose matches nothing), so take the
 * first long prose paragraph in that run, or its start; from is where the run
 * starts. split is -1 if the document never repeats itself: there is no outline.
 */
function findSplit(blocks) {
  const keys = toItems(blocks).map(x => (x && x.key) || null);
  const scores = [];
  for (let k = 1; k < blocks.length; k++) {
    const a = keys.slice(0, k).filter(Boolean), b = keys.slice(k).filter(Boolean);
    scores[k] = a.length && b.length ? lcsLength(a, b) : 0;
  }
  const best = Math.max(0, ...scores.filter(x => x !== undefined));
  if (best < MIN_REPEATS) return { split: -1, from: -1 };
  let from = scores.indexOf(best), to = from;
  while (scores[to + 1] === best) to++;
  for (let k = from; k <= to; k++) {
    const b = blocks[k];
    if (b.type === 'text' && words(b.text) >= 15 && !CITATION.test(b.text)) return { split: k, from };
  }
  return { split: from, from };
}

/**
 * Compare outline and body items. Body items are its cited verses, its points,
 * and any paragraph that repeats an outline paragraph. Returns rows in body
 * order (outline-only rows placed after the body item that precedes them):
 *   { mark: '=' | '+' | '-' | '~' | 'r' | 'c' | '.' | '?', item, outlineItem?, textDiffers? }
 *   r: the same passage with a different range;  c: the same words, cited (or,
 *   for a point, labelled) on one side only;  .: an outline statement the body uses inside
 *   a longer paragraph (its position is not checked);  ?: only in the outline,
 *   but in its last uncited lines, which may be the body's opening instead.
 */
function reconcile(outlineItems, bodyItems, bodyText = '', edge = Infinity) {
  const a = outlineItems.map(x => x.key), b = bodyItems.map(x => x.key);
  const pairs = lcsPairs(a, b);
  const matchedA = new Map(pairs.map(([i, j]) => [i, j]));
  const matchedB = new Map(pairs.map(([i, j]) => [j, i]));

  // An unmatched key on both sides is a move, not an add and a drop; an
  // unmatched verse on both sides citing overlapping verses is a range change.
  const looseA = new Map();
  a.forEach((k, i) => { if (!matchedA.has(i)) (looseA.get(k) || looseA.set(k, []).get(k)).push(i); });
  const pairedB = new Map(); // body index → [outline index, mark]
  const usedA = new Set();
  b.forEach((k, j) => {
    if (matchedB.has(j)) return;
    const pool = looseA.get(k);
    if (pool && pool.length) { const i = pool.shift(); usedA.add(i); pairedB.set(j, [i, '~']); }
  });
  // The same words under a different reference ('r') or cited or labelled on one side only ('c').
  b.forEach((k, j) => {
    if (matchedB.has(j) || pairedB.has(j)) return;
    const x = bodyItems[j];
    const i = outlineItems.findIndex((o, i) => !matchedA.has(i) && !usedA.has(i) && o.tkey === x.tkey &&
      !(o.kind === 'text' && x.kind === 'text'));
    if (i >= 0) { usedA.add(i); pairedB.set(j, [i, outlineItems[i].kind === 'verse' && x.kind === 'verse' ? 'r' : 'c']); }
  });
  b.forEach((k, j) => {
    if (matchedB.has(j) || pairedB.has(j) || bodyItems[j].kind !== 'verse') return;
    const rb = parseRef(bodyItems[j].ref);
    const i = outlineItems.findIndex((o, i) => {
      if (matchedA.has(i) || usedA.has(i) || o.kind !== 'verse') return false;
      const ro = parseRef(o.ref);
      return ro && rb && ro.book === rb.book && ro.chapter === rb.chapter && [...rb.verses].some(v => ro.verses.has(v));
    });
    if (i >= 0) { usedA.add(i); pairedB.set(j, [i, 'r']); }
  });

  const rows = [];
  const dropAfter = new Map(); // body index (-1 = start) → outline-only rows
  let lastB = -1;
  for (let i = 0; i < a.length; i++) {
    if (matchedA.has(i)) { lastB = matchedA.get(i); continue; }
    if (usedA.has(i)) continue;
    const o = outlineItems[i];
    const inline = o.kind === 'text' && bodyText.includes(norm(verseBody(o.text)));
    const mark = inline ? '.' : o.at >= edge ? '?' : '-';
    (dropAfter.get(lastB) || dropAfter.set(lastB, []).get(lastB)).push({ mark, item: o });
  }
  const textDiffers = (o, x) => x.kind === 'verse' && norm(verseBody(o.text)) !== norm(verseBody(x.text));
  rows.push(...(dropAfter.get(-1) || []));
  for (let j = 0; j < b.length; j++) {
    const item = bodyItems[j];
    if (matchedB.has(j)) {
      const o = outlineItems[matchedB.get(j)];
      rows.push({ mark: '=', item, outlineItem: o, textDiffers: textDiffers(o, item) });
    } else if (pairedB.has(j)) {
      const [i, mark] = pairedB.get(j);
      const o = outlineItems[i];
      rows.push({ mark, item, outlineItem: o, textDiffers: mark !== 'r' && textDiffers(o, item) });
    } else if (item.kind !== 'text') rows.push({ mark: '+', item });
    // (an unpaired body 'text' item only repeats an outline paragraph already matched elsewhere)
    rows.push(...(dropAfter.get(j) || []));
  }
  return rows;
}

function analyze(blocks, splitAt) {
  const found = splitAt != null ? { split: splitAt, from: splitAt } : findSplit(blocks);
  const { split } = found;
  if (split < 0) return { split: -1, blocks };
  const outline = blocks.slice(0, split), body = blocks.slice(split);
  const all = toItems(blocks);
  const keyed = x => x && x.kind !== 'other' && x.kind !== 'video';
  const outlineItems = all.slice(0, split).filter(keyed);
  const videos = all.slice(0, split).filter(x => x && x.kind === 'video').map(x => x.text);
  const outlineKeys = new Set(outlineItems.flatMap(x => [x.key, x.tkey]));
  const bodyItems = all.slice(split).filter(x => keyed(x) &&
    (x.kind !== 'text' || outlineKeys.has(x.key)));
  const bodyText = norm(body.filter(b => b.type === 'text').map(b => b.text.replace(INVISIBLE, '')).join(' '));
  const rows = reconcile(outlineItems, bodyItems, bodyText, found.from);
  const agree = rows.every(r => '=.?'.includes(r.mark) && !r.textDiffers);
  // Long uncited outline paragraphs are usually verses whose reference the pastor left off.
  const uncited = outlineItems.filter(x => x.kind === 'text' && words(x.text) >= 20).length;
  return { split, blocks, outline, body, outlineItems, bodyItems, rows, agree, uncited, videos };
}

const clip = (s, n) => s.length > n ? s.slice(0, n) + '…' : s;
function describe(x) {
  if (x.kind === 'verse') return `verse  ${x.ref}`;
  if (x.kind === 'point') return `point  ${x.label}. ${x.text}`;
  if (x.kind === 'sub') return `sub    ${x.label}. ${x.text}`;
  return `text   "${clip(x.text, 70)}"`;
}

function printText(r, extractImage) {
  const out = [];
  const para = i => `paragraph ${i + 1}`;
  const lead = b => b.type === 'text' ? `"${clip(b.text, 70)}"` : '[image]';
  out.push('== SPLIT ==');
  if (r.split < 0) {
    out.push('No outline found: the document never repeats its own verses, points or statements.');
    out.push('Re-run with --split N if there is one, or treat the whole document as an outline (read-outline.js).');
    return { text: out.join('\n'), code: 2 };
  }
  out.push(`Outline: ${para(0)}–${para(r.split - 1)}, ends ${lead(r.blocks[r.split - 1])}`);
  out.push(`Body:    ${para(r.split)}–${para(r.blocks.length - 1)}, starts ${lead(r.blocks[r.split])}`);
  const bodyImages = r.body.filter(b => b.type === 'image').length;
  if (bodyImages) out.push(`(${bodyImages} image(s) in the body; not extracted)`);

  out.push('', '== OUTLINE ==');
  let n = 0;
  for (const b of r.outline) {
    if (b.type === 'text') { out.push((b.list ? '• ' : '') + b.text); continue; }
    n++;
    out.push(extractImage(b, n));
  }

  out.push('', '== RECONCILE ==');
  const counts = { '=': 0, '+': 0, '-': 0, '~': 0, r: 0, c: 0, '.': 0, '?': 0 };
  r.rows.forEach(x => counts[x.mark]++);
  const differs = r.rows.filter(x => x.textDiffers).length;
  out.push(`${r.outlineItems.length} outline items, ${r.bodyItems.length} body items: ` +
    `${counts['=']} match, ${counts['+']} only in body, ${counts['-']} only in outline, ${counts['~']} moved, ` +
    `${counts.r} range changed, ${counts.c} cited differently, ${counts['.']} used inline, ${differs} verse text differs.`);
  r.videos.forEach(v => out.push(`Video cue in the outline (no slide): ${v}`));
  if (r.uncited) out.push(`WARNING: ${r.uncited} long outline paragraph(s) have no citation (marked "text"); identify any that are verses from their wording.`);
  out.push(r.agree ? 'Outline and body AGREE.' : 'Outline and body DIFFER: see the marked lines.');
  out.push('Marks: = same place   + only in body   - only in outline   ~ moved   r range changed', '       c cited differently   . used inline   ? outline end or body start   ! text differs', '');
  for (const x of r.rows) {
    const o = x.outlineItem;
    const was = x.mark === 'r' || (x.mark === 'c' && o.kind === 'verse') ? `   (outline: ${o.ref})`
      : x.mark === 'c' && o.kind === 'text' ? '   (outline: uncited)'
      : x.mark === 'c' ? `   (outline: ${o.label}. ${clip(o.text, 50)})` : '';
    out.push(`${x.mark}${x.textDiffers ? '!' : ' '} ${describe(x.item)}${was}`);
    if (x.mark === '+' || x.mark === 'r') out.push(`      body text: ${x.item.text}`);
  }
  if (differs) {
    out.push('', '-- verse text differs (outline, then body); the body often abbreviates --');
    for (const x of r.rows.filter(y => y.textDiffers)) {
      out.push(`${x.item.ref}`, `  outline: ${x.outlineItem.text}`, `  body:    ${x.item.text}`);
    }
  }
  return { text: out.join('\n'), code: r.agree ? 0 : 1 };
}

function main() {
  const args = process.argv.slice(2);
  const docx = args.find((a, i) => !a.startsWith('--') && !['--media', '--split'].includes(args[i - 1]));
  const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const mediaDir = opt('--media');
  const splitArg = opt('--split');
  if (!docx || (args.includes('--media') && !mediaDir) || (args.includes('--split') && !/^\d+$/.test(splitArg || ''))) {
    console.error('usage: node scripts/read-manuscript.js <manuscript>.docx [--media passages/<date>/illustrations] [--split N] [--json]');
    process.exit(2);
  }
  let unzip;
  try {
    fs.accessSync(docx);
    unzip = (entry, encoding) => execFileSync('unzip', ['-p', docx, entry], { encoding, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) { console.error(`cannot read ${docx}: ${e.message}`); process.exit(2); }
  let relsXml = '';
  try { relsXml = unzip('word/_rels/document.xml.rels', 'utf8'); } catch { /* no images */ }
  const blocks = parseDocument(unzip('word/document.xml', 'utf8'), parseRels(relsXml));
  const r = analyze(blocks, splitArg ? Number(splitArg) - 1 : null);

  if (mediaDir) fs.mkdirSync(mediaDir, { recursive: true });
  const extractImage = (b, n) => {
    const name = `illustration${n}${path.extname(b.target).toLowerCase() || '.jpeg'}`;
    const buf = unzip('word/' + b.target.replace(/^\/?word\//, ''), 'buffer');
    const size = imageSize(buf);
    if (mediaDir) fs.writeFileSync(path.join(mediaDir, name), buf);
    const where = mediaDir ? path.join(path.basename(mediaDir), name) : b.target;
    return `[IMAGE ${n}] ${where}  ${size ? size.join('x') : '?x?'}  "${b.alt}"`;
  };

  if (args.includes('--json')) {
    if (r.split < 0) { console.log(JSON.stringify({ split: null })); process.exit(2); }
    console.log(JSON.stringify({
      split: r.split + 1, agree: r.agree,
      outline: r.outlineItems, body: r.bodyItems,
      rows: r.rows.map(x => ({ mark: x.mark, textDiffers: !!x.textDiffers, ...x.item })),
      uncited: r.uncited, videos: r.videos,
    }, null, 2));
    process.exit(r.agree ? 0 : 1);
  }
  const { text, code } = printText(r, extractImage);
  console.log(text);
  if (!mediaDir && r.outline && r.outline.some(b => b.type === 'image')) {
    console.error('\nThe outline has image(s); re-run with --media <dir> to extract them.');
  }
  process.exit(code);
}

if (require.main === module) main();
module.exports = { analyze, classify, toItems, cleanRef, refKey, parseRef, verseBody, findSplit, reconcile, CITATION };
