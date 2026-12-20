# Generate Sermon Slides

---
argument-hint: 2026-03-01 templates/sermon-sunrise-mountains
description: Reads a full sermon outline and generates an HTML slide preview using the specified template. Run this before prep_sermon to create the media slides.
---

Each Sunday, the Pastor prepares a sermon outline. Before running `prep_sermon`, this skill generates an HTML slide preview that can be reviewed, tweaked, and exported to JPEG images. Those images are then picked up automatically by `prep_sermon`.

## Where files live

This skill's local data — `outlines/`, `passages/`, and the templates under `templates/` (backgrounds, `template.css`/`template.json`, quote portraits) — lives in the **data dir**, which is not necessarily the repo. Find it once, from the repo root, before touching any of those files:

```bash
node scripts/data-path.js
```

Use what it prints as the root of every such path in this skill: `passages/YYYY-MM-DD/slides-preview.html` means `<data dir>/passages/YYYY-MM-DD/slides-preview.html`. (It prints the repo root when `SCROLLER_DATA_DIR` is unset, and then the paths read literally.) Code stays in the repo and keeps repo-relative paths: `scripts/`, `schemas/`, and the page templates `templates/*.html`. A template folder such as `templates/sermon-nativity/` is looked up in `<data dir>/templates/` first and the repo's `templates/` second; the server serves `/templates/` the same way. Commands below begin with `DATA=$(node scripts/data-path.js);` because each one runs in a fresh shell.

## Your job

Your job is narrow: **generate only the `<div class="slide">...</div>` elements** (with their `.slide-label` companions). You will splice them into an existing HTML template — you must not regenerate the CSS, the export button, or the JavaScript.

## Input

The argument provides two things:
1. **Date** — e.g. `2026-03-01`. Used to write the output at `passages/YYYY-MM-DD/slides-preview.html`.
2. **Template folder** — e.g. `templates/sermon-sunrise-mountains`. Contains three background images: `title.jpeg`, `main-point.jpeg`, and `sub-point.jpeg`, a `template.json` naming the title slide's style, alignment and palette (see Title slide), and optionally a `template.css` with readability overrides for those images (e.g. where the title sits, a tint behind it).

**Before reading the outline**, list all files in `outlines/` that match the date (e.g. `outlines/2026-03-01_*.docx`) and ask the user which one to use. The pastor may have multiple variants (full outline, points only, verses only) and the right file changes week to week.

Read the chosen outline, extracting any images the pastor embedded in it:

```bash
DATA=$(node scripts/data-path.js); node scripts/read-outline.js "$DATA/outlines/FILENAME.docx" --media "$DATA/passages/YYYY-MM-DD/illustrations"
```

This prints the outline's text in order (Word list items prefixed `• `) and writes each embedded image to `passages/YYYY-MM-DD/illustrations/illustrationN.ext`, printing an `[IMAGE N] illustrations/illustrationN.jpeg  WxH  "alt text"` line exactly where the image sits in the outline. No pandoc needed. Keep images in the `illustrations/` subfolder: `prep_sermon` treats every image directly in `passages/YYYY-MM-DD/` as a deck slide.

**Room limits.** The slides are read from the back pew, so before choosing any size, run:

```bash
node scripts/room.js
```

It prints, for the room profile in `config.json` (see `rooms/README.md`), the smallest letter sizes that read from the farthest seat, including the smallest font-size for the body face. Treat the comfortable size as a floor for every size you choose yourself (inline overrides, a template's `template.css`): when something does not fit, break the line or split the slide rather than shrinking below it. The readability pass checks the result.

## Output

1. Create the folder `passages/YYYY-MM-DD/` if it does not exist.
2. Read `templates/slides-template.html`.
3. Replace the line `<!-- SLIDES -->` with your generated slide HTML.
4. Replace the line `<!-- TEMPLATE_CSS -->` with `<link rel="stylesheet" href="/TEMPLATE_FOLDER/template.css">` if the template folder has a `template.css`, followed by one `<link rel="stylesheet" href="/templates/quote-SLUG/quote.css">` per person quoted (see Quote slide). If there is nothing to link, delete the line.
5. Write the result to `passages/YYYY-MM-DD/slides-preview.html`.
6. Run the **readability pass** (below) and fix what it finds.
7. Tell the user to open `http://localhost:3000/passages/YYYY-MM-DD/slides-preview.html` to review, and summarize what the readability pass changed. When they approve ("OK, let's export them"), run the **Export** step below — do not send them to the Export button.

Every slide gets `<div class="scrim"></div>` immediately after its `.bg` image, as in the examples below. It is invisible unless the template's `template.css` styles it.

Use **server-relative paths** for all background images (e.g. `/templates/sermon-sunrise-mountains/title.jpeg`), so the file works correctly when served by the Express server regardless of folder depth.

---

## Slide types

### 1. Title slide

One per sermon. Use `title.jpeg`.

```html
<div class="slide-label">Slide N — Title</div>
<div class="slide title-slide title-STYLE align-ALIGN palette-PALETTE">
  <img class="bg" src="/TEMPLATE_FOLDER/title.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="series">SERIES TITLE</div>
    <div class="title">SERMON<br>TITLE</div>
    <div class="ornament"><span class="rule lead"></span><span class="gem">GEM</span><span class="rule trail"></span></div>
    <div class="scripture-ref">PRIMARY SCRIPTURE REF</div>
  </div>
</div>
```

- **Series title**: the overarching series name (e.g. "The New of a New Creation"). Omit the `.series` line if the user says to or there is no series.
- **Sermon title**: the subtitle for this week (e.g. "A New Destination"), in title case as written. The classic style capitalizes it in CSS, so never type it in capitals. Break titles of three or more words into two balanced lines with `<br>`.
- **Scripture ref**: the primary passage for the sermon (e.g. "2 Corinthians 5:1–9")
- **Ornament**: always include it, as shown. `GEM` is `✦` for the star style and `•` for classic (CSS turns it into a dot).

**Style, alignment and palette** come from the template's `template.json`:

```json
{ "title": { "style": "star", "align": "left", "palette": "warm" } }
```

| Setting | Values |
|---|---|
| `style` | `classic`: Big Caslon spaced capitals with a dot ornament (the default, suits any background). `star`: mixed-case Hoefler Text with a glowing ✦, for Christmas-season templates. |
| `align` | `left`, `center`, `right`: match it to where the title sits, so the placement looks intentional (a title on the left edge is left-aligned). The ornament's gem leads on that side. |
| `palette` | `warm`: ivory and gold, for warm or dark images. `cool`: white and silver-blue, for sky, snow and water. `light`: dark ink, for a plain, bright area such as pale sky. |

Where the block sits on the slide, and any tint behind it, is in the template's `template.css`, not in `template.json`.

**A template with no `template.json`** (a new background): look at `title.jpeg` and choose. Put the title where the image leaves an open, even area clear of the subject, align it to that side, and pick the palette from the area's brightness and color. Then write `template.json`, and add the placement and any scrim to `template.css` (see `templates/sermon-nativity/` for left placement, `templates/sermon-sunset-crosses/` for top-right). Tell the user what you chose. Both files are kept, so later weeks on the template are consistent.

**Content can override the template's choice for one week.** A very long title may not fit in spaced capitals on a narrow field: switch that week's slide to `title-star`, or add a `<br>`, before shrinking the font. Say so when you do.

### 2. Scripture slide (special)

Used for special verses displayed in media mode rather than the scroller — typically an attention-getter at the opening, or a key series verse. Use `main-point.jpeg`.

```html
<div class="slide-label">Slide N — REFERENCE (special)</div>
<div class="slide scripture-slide">
  <img class="bg" src="/TEMPLATE_FOLDER/main-point.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="verse-text">
      LINE ONE<br>
      LINE TWO<br>
      ...
    </div>
  </div>
  <div class="verse-ref">REFERENCE TRANSLATION</div>
</div>
```

Break verse text into natural phrases using `<br>`. Aim for 3–5 lines. The reference (e.g. "Hebrews 9:27–28 NKJV") goes in `.verse-ref`.

When to include a special scripture slide:
- If a verse appears before the series title in the outline, it is almost certainly an opening attention-getter — include it.
- If the outline has a recurring key verse for the series, include it after the title slide. **Ask** if you are unsure whether a verse should be in the scroller or on a special slide.

### 3. Main point slide

One per Roman-numeral main point. Use `main-point.jpeg`. It echoes the title slide: same style and ornament, with the template's **content** palette (see below).

```html
<div class="slide-label">Slide N — Main Point NUMERAL</div>
<div class="slide main-point-slide title-STYLE align-MPALIGN palette-CPALETTE">
  <img class="bg" src="/TEMPLATE_FOLDER/main-point.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="qualifier">QUALIFIER PHRASE</div>
    <div class="statement">CORE STATEMENT</div>
    <div class="ornament"><span class="rule lead"></span><span class="gem">GEM</span><span class="rule trail"></span></div>
  </div>
</div>
```

Split the main point into two lines:
- **Qualifier**: a short introductory phrase, e.g. "For the Believer", in title case (CSS sets it in spaced capitals). No trailing comma or other punctuation; the line break already separates it from the statement.
- **Statement**: the core claim, e.g. "Our New Destination is Our Final Destination". No trailing period.

`STYLE` and `GEM` are the title's (`classic` / `•`, `star` / `✦`). `MPALIGN` and `CPALETTE` come from `template.json` (below). All three main points must use the same font size: if one statement is too long for a line, break it with `<br>` at a natural phrase boundary rather than shrinking it.

**The template's `content` settings** (in `template.json`, next to `title`):

```json
"content": { "palette": "warm", "main_point_align": "left" }
```

- `palette`: `warm`, `cool` or `light`, chosen from the **main-point and sub-point** backgrounds, which are usually darker than `title.jpeg`. It can differ from the title's palette (morning-lake's title is `light`, its content `cool`).
- `main_point_align`: `center` (qualifier and statement each centered) or `left` (the statement is centered on the slide and the qualifier and ornament start at its first letter).

For a new template, choose these when you write `template.json` and include them in what you tell the user.

### 4. Sub-point slide

One or more per lettered sub-point (A, B, C…) and numbered sub-sub-point (1, 2, 3…). Use `sub-point.jpeg`.

```html
<div class="slide-label">Slide N — Sub-point LABEL</div>
<div class="slide sub-point-slide palette-CPALETTE">
  <img class="bg" src="/TEMPLATE_FOLDER/sub-point.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="points">
      <div class="point">POINT TEXT.</div>
    </div>
  </div>
  <div class="section-label">PARENT SECTION NAME</div>
</div>
```

**Palette**: every sub-point slide carries the template's content palette class (`palette-CPALETTE`, as on the main point). It colors the emphasis and the section label to match the deck.

**Section label**: a short (2–4 word) name derived from the parent main point, shown at the bottom-left of every sub-point slide. It stays consistent across all sub-points under the same main point.

**Lettered sub-point header slides** (A, B, C…): do not include the letter prefix. Center the text horizontally and vertically by adding `style="align-items: center; text-align: center;"` to the `.content` div.

```html
<div class="slide sub-point-slide palette-CPALETTE">
  <img class="bg" src="/TEMPLATE_FOLDER/sub-point.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content" style="align-items: center; text-align: center;">
    <div class="points">
      <div class="point">The Road of <span class="emphasis">Betrayal</span></div>
    </div>
  </div>
  <div class="section-label">PARENT SECTION NAME</div>
</div>
```

**Text length**: prefer single-line text. Use `<br>` only if the line is genuinely too long to fit (roughly more than ~55 characters).

**Long-point font override**: if a specific point is too long to fit on one line at the default size, apply an inline `style="font-size: Npx"` to just that `.point` div. Apply the same override on every stacked slide that contains that point so the layout stays consistent. **Never go below the room's comfortable size** (see Room limits): if the point still does not fit at that size, break it onto two lines with `<br>` at a phrase boundary instead.

**Emphasis**: wrap the concluding key noun phrase in `<span class="emphasis">`. This is usually:
- The phrase after "through a", "with an", "is a", "is an", etc.
- A mid-sentence capitalized phrase (the pastor's own signal for importance, e.g. "Spiritual Renewal", "Eternal Reward")

Example:
```html
<div class="point">Our Final Destination is reached through a <span class="emphasis">Spiritual Renewal</span>.</div>
```

### 5. Statement slide

The pastor's own summary sentences that sit between points in the outline (not Scripture, not a point). Use `main-point.jpeg`.

Statements are set as **the band**: the `.payoff` sits in a dark, full-width band between gold hairlines, and the `.setup` floats above it on the image. The band, not a size difference, is what separates the halves.

Most statements are a two-part comparison or cause-and-effect — "A complaining spirit feeds upon… / A praising spirit feeds upon…", "The more we grow… / the more reasons we discover…". Lay them out so the eye sees that shape:

- **`.setup`**: the first half, above the band, in a soft italic.
- **`.payoff`**: the second half, the point the pastor is landing, inside the band.
- **`.emphasis` on the contrasting pair**: one word or phrase in the setup and its counterpart in the payoff (e.g. *made for* / *living for*, *the past* / *hope for the future*). Exactly one pair; emphasizing more dilutes it.

Split where the sentence turns (usually a period, or the comma before "the more…", "so that…"). The band is wide, so most halves fit on one or two lines; break with `<br>` at a phrase boundary when a line runs past ~50 characters. A statement with no natural second half is a single `.payoff` (in the band) with no `.setup`.

**Always capitalize the first letter of the `.payoff`**, even when the split falls mid-sentence (after a semicolon or comma): "Trust is what we possess in our hearts; / **O**bedience is what we practice in our lives." The band reads as its own line, so it never starts lowercase. This is the one wording change allowed here.

**A list or progression** (e.g. three parallel sentences where the last is this week's topic and the earlier ones recap previous weeks): put the earlier lines in the `.setup` and left-align them so their first letters line up with the payoff's, with `style="text-align: left; padding-left: Npx"` on the `.setup` (N = where the payoff's text starts; measure it in the readability render). All other styling is in `slides-template.html`; do not add inline sizes.

```html
<div class="slide-label">Slide N — Statement (Sub-point III.C)</div>
<div class="slide scripture-slide statement-slide">
  <img class="bg" src="/TEMPLATE_FOLDER/main-point.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="verse-text">
      <div class="setup">
        A label tells people what something was <span class="emphasis">made for</span>.
      </div>
      <div class="payoff">
        Our lives ought to show people<br>
        whom we are <span class="emphasis">living for</span>.
      </div>
    </div>
  </div>
</div>
```

### 6. Image slide (illustration)

One per `[IMAGE N]` line from `read-outline.js`, placed where the image sits in the outline (images before the title are an opening illustration, so they come before the title slide). The image is shown whole on black, scaled to fill the slide. Use a background-image div, not an `<img>`: html2canvas ignores `object-fit` on export.

```html
<div class="slide-label">Slide N — Illustration — SHORT DESCRIPTION</div>
<div class="slide image-slide">
  <div class="illustration" style="background-image: url('/passages/YYYY-MM-DD/illustrations/illustrationN.jpeg')"></div>
</div>
```

**Look at every extracted image** before using it:
- **Sideways or upside down** (text reading vertically, as phone photos often are): rotate the extracted file, e.g. `sips -r 90 passages/YYYY-MM-DD/illustrations/illustration2.jpeg` (clockwise; `-r 270` for counter-clockwise), and look again.
- **Low resolution** (under ~1000px wide): it will look soft on the projector. Use it, but tell the user so they can swap in a better copy at the same path.
- Tell the user what each image is and where you put it.

### 7. Quote slide

A quotation from someone other than Scripture (a historical figure, a preacher), shown on that person's own background. Quotes are rare in the outlines, so **never assume a block of text is a quote. Ask.** When a paragraph looks like one (it ends with a name in parentheses such as `(William Bradford)`, or it is in quotation marks and attributed to someone), ask the user to confirm it before giving it a quote slide. Otherwise treat it as you would have before: a statement, or ask.

Each person has a folder, `templates/quote-SLUG/` (e.g. `quote-william-bradford`, `quote-charles-spurgeon`). It holds:
- `quote.png`: the background, usually a portrait on one side with open space for text on the other.
- `quote.css`: overrides scoped to `.quote-SLUG`, tuned to that background: where the text box sits, what color reads on it, and which corner the attribution takes.

```html
<div class="slide-label">Slide N — Quote — PERSON NAME (1/3)</div>
<div class="slide quote-slide quote-SLUG">
  <img class="bg" src="/templates/quote-SLUG/quote.png" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="quote-text">
      &ldquo;First line of the quote<br>
      second line,<br>
      third line,
    </div>
  </div>
  <div class="quote-attribution">— PERSON NAME</div>
</div>
```

**Splitting.** A quote is usually too long for one slide. These are defaults, and the user may adjust them for a particular quote:
- At most **4 lines per slide**, or fewer if that background's `quote.css` says so (its header comment notes how much room there is). Break lines with `<br>` at phrase boundaries, and break between slides at clause boundaries, as in a printed quotation.
- The opening quote mark (`&ldquo;`) goes only on the first slide, and the closing mark (`&rdquo;`) only on the last.
- The **attribution goes on every slide**, in the same corner. It is pinned there by CSS, separate from the text, so it never moves as the quote continues. Do not move it under the text.
- The text block is anchored at the top, so every slide of the quote starts on the same line. Do not center it vertically.
- Do not alter the quoted words.

**No folder for this person yet.** Ask the user for a background image and save it as `templates/quote-SLUG/quote.png`. Then tune a new `quote.css` for it, using `templates/quote-william-bradford/quote.css` (bright background, dark text) or `templates/quote-charles-spurgeon/quote.css` (dark background, light text) as the starting point:
- **Text box** (`.content`): `top`, `left` and `width` that keep the text over the open, even part of the image, clear of the face and of busy detail.
- **Text color** (`.content`): dark text with a light glow on a bright background, or light text with a dark shadow on a dark one.
- **Attribution corner** (`.quote-attribution`): the lower corner where it reads most cleanly. Set `left: auto; right: …` for the right side.
- A header comment describing the image and the room available (how many lines fit), so the next quote starts from it.

Render with the readability pass, look at every quote slide at full size, and adjust until it reads well. The file is kept, so the next quote from that person needs no tuning. If the user has no image, leave `<!-- MANUAL SLIDE: quote from NAME -->` and tell them.

---

## Stacking (ALWAYS ASK)

When two or more consecutive sub-points are closely related, they may be "stacked": shown one at a time, with each new slide adding the next point beneath the previous ones. Since there are no animations, this means generating multiple slides.

**Always ask the user** whether to stack sub-points before generating. This decision changes week to week depending on how the pastor intends to deliver the content.

**Position stability**: when stacking, each point must occupy the same position across every slide in the sequence. Use `visibility: hidden` (not `display: none`) on unrevealed points — they remain invisible but still take up space, so the layout never shifts as new points appear.

Example of a stacked group of three:
```html
<!-- Slide 1: point 1 visible; 2 & 3 hold space invisibly -->
<div class="slide sub-point-slide palette-CPALETTE">
  <img class="bg" src="/TEMPLATE_FOLDER/sub-point.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="points">
      <div class="point">1. Point one text.</div>
      <div class="point" style="visibility: hidden">2. Point two text with <span class="emphasis">key phrase</span>.</div>
      <div class="point" style="visibility: hidden">3. Point three text.</div>
    </div>
  </div>
  <div class="section-label">SECTION NAME</div>
</div>

<!-- Slide 2: points 1 & 2 visible; 3 holds space invisibly -->
<div class="slide sub-point-slide palette-CPALETTE">
  <img class="bg" src="/TEMPLATE_FOLDER/sub-point.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="points">
      <div class="point">1. Point one text.</div>
      <div class="point">2. Point two text with <span class="emphasis">key phrase</span>.</div>
      <div class="point" style="visibility: hidden">3. Point three text.</div>
    </div>
  </div>
  <div class="section-label">SECTION NAME</div>
</div>

<!-- Slide 3: all points visible -->
<div class="slide sub-point-slide palette-CPALETTE">
  <img class="bg" src="/TEMPLATE_FOLDER/sub-point.jpeg" alt="">
  <div class="scrim"></div>
  <div class="content">
    <div class="points">
      <div class="point">1. Point one text.</div>
      <div class="point">2. Point two text with <span class="emphasis">key phrase</span>.</div>
      <div class="point">3. Point three text.</div>
    </div>
  </div>
  <div class="section-label">SECTION NAME</div>
</div>
```

---

## Readability pass (REQUIRED)

The slides are projected in a sanctuary; text that is merely legible on a laptop can disappear on the screen. Before handing the preview to the user, check it the way the congregation will see it:

```bash
npm start   # if the server is not already running
DATA=$(node scripts/data-path.js); node scripts/check-slides.js "$DATA/passages/YYYY-MM-DD/slides-preview.html"
```

The script renders every slide with **html2canvas — the same renderer the Export button uses** — and writes `passages/YYYY-MM-DD/.check/`:
- `report.txt`: unintended wraps, overflow, text off the slide, quote text running into its attribution, and **text too small to read from the back row**, plus back-row warnings that do not block export.
- `contact-sheet.png` (all slides, numbered) and `slideN.jpg` (full size).
- **`back-row.png`** (and `back-rowN.jpg`): every slide as the farthest seat sees it, using the room profile named in `config.json` (see `rooms/README.md`): reduced to the detail the eye resolves at the screen's apparent size, and washed out by room light.
- `legibility.txt`: every line of text's letter size as an angle from that seat.

It exits 1 if the report has problems.

1. **Fix every problem in the report.** For a wrap, prefer a `<br>` at a phrase boundary or the long-point font override (see Sub-point slide); never drop the pastor's words. For text too small for the back row, enlarge it, or use an upright or semibold face (thin italic is the first thing lost). Do not shrink text to cure a wrap if that puts it under the back-row minimum: break the line instead.
2. **Read the back-row warnings**, and mention any that remain in your summary to the user. Small text should be full ink, not tinted.
3. **Look at `back-row.png` first**: it is what the congregation sees. Then look at the contact sheet, and open the full-size image of at least one slide of each type (title, main point, sub-point stack, statement, illustration, and every quote slide). For each, ask:
   - Is any text over a bright or busy part of the background (sky, snow, sun, foliage) where it loses contrast?
   - In the back-row view, can you still read the scripture reference, the qualifier and the section label?
   - Do the emphasis phrases still stand out from the surrounding text?
   - Does the section label sit clear of the background's frame line?
   - On a quote slide: does the text stay clear of the portrait and of busy detail such as trees or a horizon, and does the attribution read in its corner?
4. **Fix what you find, in the right place**, then re-run the script until the report is clean and the images read well:
   - A problem caused by **this template's background image** (e.g. the title sits on a bright sky) → edit `TEMPLATE_FOLDER/template.css`, creating it if needed (see `templates/sermon-sunrise-mountains/template.css`). Typical fixes: reposition the title block, enlarge it, and give `.title-slide .scrim` a gradient that darkens the area behind the text. These persist for every future sermon on that template.
   - A problem caused by **a quote background** → edit that person's `templates/quote-SLUG/quote.css`. If one slide of the quote is too long, split the quote differently rather than shrinking just that slide.
   - A problem that would affect **every template** → propose a change to `templates/slides-template.html` and ask the user before making it, since it changes every background.
   - A problem specific to **this week's wording** (one long point) → inline style on that element, as with the long-point font override.
   - Do not put a `<style>` block into the generated preview: it is lost the next time the preview is regenerated.
5. **html2canvas drops some CSS**: pseudo-elements (`::before`/`::after`), `filter`, `backdrop-filter`, and blend modes do not survive export. Use real elements such as `.scrim` and plain `text-shadow`/gradients, and always judge the fix from the script's images, not from the browser.

Delete `passages/YYYY-MM-DD/.check/` when you are done; it is review scratch, not part of the deck.

---

## Export (when the user says to export)

When the user approves the slides — "OK, let's export them", "export", "looks good, ship it" — export them yourself:

```bash
DATA=$(node scripts/data-path.js); node scripts/check-slides.js "$DATA/passages/YYYY-MM-DD/slides-preview.html" --export && rm -rf "$DATA/passages/YYYY-MM-DD/.check"
```

This writes the JPEGs **directly into `passages/YYYY-MM-DD/`**, next to the preview, which is where `prep_sermon` picks them up. Nothing needs downloading or moving.

- **`Slide0.jpeg` is always a solid black slide** at the deck's resolution. This is a standing rule: the sanctuary presentation sits on black, and Slide0 lets the operator cut over to this app seamlessly. The script creates it; never put content on it or drop it.
- `Slide1.jpeg`…`SlideN.jpeg` are the sermon slides, the same size and JPEG quality as the Export button produces.
- Older `SlideN.jpeg` files in the folder are replaced, so a re-export after edits never leaves stale slides behind.
- The export is refused if the readability report has problems; fix them and re-run.

Afterwards, confirm the count (Slide0 + N slides) and spot-check one image.

---

## Notes

- Use an en dash (–) not a hyphen (-) in scripture ranges (e.g. "5:1–9").
- Do not strip or alter the pastor's wording. You may trim redundant lead-ins (e.g. "As a New Creation,") when it makes a sub-point slide more readable, but note any changes.
- A Greek or Hebrew vocabulary line (the word, its transliteration, and what it means or comes from) is a **statement slide**: the word and transliteration in the `.setup`, the meaning in the `.payoff`, with the transliteration and the key meaning as the emphasis pair.
- Other special or complex slides (images that are *not* in the outline) are outside this skill's scope. Leave a placeholder comment `<!-- MANUAL SLIDE: description -->` where one would go and tell the user.
- Number slides sequentially from 1.
