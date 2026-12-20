'use strict';
/**
 * Unit tests for scripts/read-manuscript.js: splitting a sermon manuscript into
 * the pastor's outline and the body, and reconciling the two.
 *
 * The fixture is synthetic: KJV verses (public domain) and invented points and
 * prose, laid out the way a real manuscript is: outline first, then a body
 * that opens with prose and repeats the outline's verses and points in order.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze, classify, cleanRef, toItems } = require('../scripts/read-manuscript');

const T = text => ({ type: 'text', text, list: false });
const L = text => ({ type: 'text', text, list: true });
const IMG = { type: 'image', target: 'media/image1.jpeg', alt: '' };

const V = {
  john11: 'In the beginning was the Word, and the Word was with God, and the Word was God. (John 1:1 KJV)',
  ps23: 'The LORD is my shepherd; I shall not want. 2 He maketh me to lie down in green pastures: he leadeth me beside the still waters. (Psalm 23:1-2 KJV)',
  prov35: 'Trust in the LORD with all thine heart; and lean not unto thine own understanding. (Proverbs 3:5 KJV)',
  isa4031: 'But they that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles. (Isaiah 40:31 KJV)',
  rom828: 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose. (Romans 8:28 KJV)',
  phil413: 'I can do all things through Christ which strengtheneth me. (Philippians 4:13 KJV)',
};
const PROSE = [
  'This morning we come to a passage that many of us have known since childhood, and yet it still has a great deal to teach us about the shepherd.',
  'When we think about the care of a shepherd, we think about provision and protection, and the long patience it takes to lead a flock that wanders.',
  'There is a kind of rest that only comes when we stop striving and let the One who made us lead us where He knows we need to go.',
  'Before we close, I want you to notice how the psalm moves from the green pastures to the valley and then to the table that is prepared for us.',
];
const STATEMENT = 'Rest is not the absence of work; it is the presence of trust.';

/** The outline as the pastor writes it, then a body that follows it exactly. */
function manuscript() {
  const outline = [
    T('Video: Church Video Illustration: Still Waters'),
    IMG,
    T('The Shepherd Who Leads'),
    T('Psalm 23:1–6'),
    T(V.john11),
    T('I. THE SHEPHERD PROVIDES FOR HIS SHEEP'),
    T(V.ps23),
    T('A. He provides rest for the weary.'),
    T(V.isa4031),
    T(STATEMENT),
    T('II. THE SHEPHERD GUIDES HIS SHEEP'),
    T(V.prov35),
    T('B. He guides us in His time.'),
    T(V.rom828),
  ];
  const body = [
    T(PROSE[0]), T(PROSE[1]),
    T('THE SHEPHERD WHO LEADS'),
    T(V.john11),
    T(PROSE[2]),
    T('I. THE SHEPHERD PROVIDES FOR HIS SHEEP'),
    T(V.ps23),
    T('A. He provides rest for the weary.'),
    T(PROSE[1]),
    T(V.isa4031),
    T(STATEMENT),
    T('II. THE SHEPHERD GUIDES HIS SHEEP'),
    T(V.prov35),
    T('B. He guides us in His time.'),
    T(V.rom828),
    T(PROSE[3]),
  ];
  return { outline, body };
}
const run = (outline, body) => analyze([...outline, ...body]);
const marks = r => r.rows.filter(x => x.mark !== '=').map(x => `${x.mark}${x.textDiffers ? '!' : ''} ${x.item.ref || x.item.text}`);

test('citation forms the pastor uses are all recognized', () => {
  const ref = t => classify(t).ref;
  assert.equal(ref('Thou shalt not kill. (Exodus 20:13 KJV)'), 'Exodus 20:13');
  assert.equal(ref('Be still. (Psalm 46:10, KJV)'), 'Psalm 46:10');
  assert.equal(ref('Humble yourselves. (1 Peter 5.6 KJV)'), '1 Peter 5:6');
  assert.equal(ref('Jesus wept. (kjv, John 11:35)'), 'John 11:35');
  assert.equal(ref('For unto us. (Isaiah 9:6,7)'), 'Isaiah 9:6,7');
  assert.equal(ref('Wait on the LORD (Psalm 27:14 kjv).'), 'Psalm 27:14');
  assert.equal(ref('He said. (John 14:6, \u202C9 KJV)'), 'John 14:6,9');
  assert.equal(ref('Love one another. (Song of Solomon 8:7 KJV)'), 'Song of Solomon 8:7');
  assert.equal(classify('I. THE SHEPHERD PROVIDES').kind, 'point');
  assert.equal(classify('B. He guides us in His time.').kind, 'sub');
  assert.equal(classify('Video: Church Video Illustration').kind, 'video');
  assert.equal(classify('Psalm 23:1–6').kind, 'other', 'a passage under the title is not an item');
  assert.equal(cleanRef(' 2 Samuel 7 : 12 - 13 , 16 '), '2 Samuel 7:12-13,16');
});

test('the split falls at the body\'s opening prose, and an unchanged body agrees', () => {
  const { outline, body } = manuscript();
  const r = run(outline, body);
  assert.equal(r.split, outline.length);
  assert.equal(r.agree, true, marks(r).join('; '));
  assert.deepEqual(r.videos, ['Video: Church Video Illustration: Still Waters']);
  assert.equal(r.outline.filter(b => b.type === 'image').length, 1);
});

test('a document with no repeated outline has no split', () => {
  const r = analyze([T(PROSE[0]), T(V.john11), T(PROSE[1]), T(V.ps23), T(PROSE[2])]);
  assert.equal(r.split, -1);
});

test('a verse the pastor added to the body is "+", with its text', () => {
  const { outline, body } = manuscript();
  body.splice(13, 0, T(V.phil413));
  const r = run(outline, body);
  assert.equal(r.agree, false);
  assert.deepEqual(marks(r), ['+ Philippians 4:13']);
});

test('a verse dropped from the body is "-", placed where it was', () => {
  const { outline, body } = manuscript();
  body.splice(body.indexOf(body.find(b => b.text === V.prov35)), 1);
  const r = run(outline, body);
  assert.deepEqual(marks(r), ['- Proverbs 3:5']);
  const i = r.rows.findIndex(x => x.mark === '-');
  assert.equal(r.rows[i - 1].item.text, 'THE SHEPHERD GUIDES HIS SHEEP');
});

test('a verse moved to another point is "~"', () => {
  const { outline, body } = manuscript();
  const v = body.find(b => b.text === V.isa4031);
  body.splice(body.indexOf(v), 1);
  body.splice(body.length - 1, 0, v);
  assert.deepEqual(marks(run(outline, body)), ['~ Isaiah 40:31']);
});

test('the same passage with a different range is one "r" line', () => {
  const { outline, body } = manuscript();
  const i = body.findIndex(b => b.text === V.ps23);
  body[i] = T('The LORD is my shepherd; I shall not want. 2 He maketh me to lie down in green pastures: he leadeth me beside the still waters. 3 He restoreth my soul. (Psalm 23:1-3 KJV)');
  const r = run(outline, body);
  assert.deepEqual(marks(r), ['r Psalm 23:1-3']);
  assert.equal(r.rows.find(x => x.mark === 'r').outlineItem.ref, 'Psalm 23:1-2');
});

test('a verse cited only in the body pairs with the uncited outline paragraph ("c")', () => {
  const { outline, body } = manuscript();
  outline[outline.findIndex(b => b.text === V.prov35)] = T(V.prov35.replace(' (Proverbs 3:5 KJV)', ''));
  const r = run(outline, body);
  assert.deepEqual(marks(r), ['c Proverbs 3:5']);
  assert.equal(r.uncited, 0, 'a 16-word verse is under the uncited-paragraph threshold');
});

test('a point the body writes as an unlabelled list item pairs with it ("c")', () => {
  const { outline, body } = manuscript();
  body[body.findIndex(b => b.text === 'B. He guides us in His time.')] = L('He guides us in His time.');
  assert.deepEqual(marks(run(outline, body)), ['c He guides us in His time.']);
});

test('the body abbreviating a verse is flagged "!" but still matches', () => {
  const { outline, body } = manuscript();
  body[body.findIndex(b => b.text === V.rom828)] = T('And we know that all things work together for good to them that love God. (Romans 8:28 KJV)');
  const r = run(outline, body);
  assert.deepEqual(marks(r), []);
  const row = r.rows.find(x => x.item.ref === 'Romans 8:28');
  assert.equal(row.mark, '=');
  assert.equal(row.textDiffers, true);
  assert.equal(r.agree, false);
});

test('inline verse numbers and case do not count as a text difference', () => {
  const { outline, body } = manuscript();
  body[body.findIndex(b => b.text === V.ps23)] = T(V.ps23.replace(' 2 He', ' he'));
  assert.equal(run(outline, body).agree, true);
});

test('a statement the body uses mid-paragraph is "." and does not disagree', () => {
  const { outline, body } = manuscript();
  const i = body.findIndex(b => b.text === STATEMENT);
  body.splice(i, 1);
  body[i - 2] = T(`${PROSE[1]} ${STATEMENT} And so we go on.`);
  const r = run(outline, body);
  assert.deepEqual(marks(r), [`. ${STATEMENT}`]);
  assert.equal(r.agree, true);
});

test('a bare reference line cites the verse paragraph above it', () => {
  const items = toItems([T(V.prov35.replace(' (Proverbs 3:5 KJV)', '')), T('Proverbs 3:5 KJV')]).filter(Boolean);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'verse');
  assert.equal(items[0].ref, 'Proverbs 3:5');
});

test('a short body opener just before the prose is "?", not a dropped statement', () => {
  const { outline, body } = manuscript();
  body.unshift(T('What a joy it is to be together today!'));
  const r = run(outline, body);
  assert.deepEqual(marks(r), ['? What a joy it is to be together today!']);
  assert.equal(r.agree, true);
});

test('an explicit split overrides the search', () => {
  const { outline, body } = manuscript();
  const r = analyze([...outline, ...body], outline.length + 2);
  assert.equal(r.split, outline.length + 2);
});
