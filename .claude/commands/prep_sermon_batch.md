# Prep Sermon (batch)

---
argument-hint: ~/Downloads/manuscript.docx 2026-12-20 templates/sermon-nativity
description: Turns the pastor's full sermon manuscript into the week's exported slides and passages JSON in one unattended run, and writes a report of everything to check against the manuscript.
---

The pastor emails a sermon **manuscript**: its first pages are an outline he prepares for the media operator (images, title, points, statements, verses, in order), and the full manuscript follows. This skill does the work of `gen_slides` and `prep_sermon` from that one file, **without asking anything**, and leaves a report for the operator to review over coffee.

You are running both of those skills. **Read `.claude/commands/gen_slides.md` and `.claude/commands/prep_sermon.md` now, in full.** Every rule in them applies (slide types, the readability pass, export, Scripture formatting, words of Christ) except where this file overrides it. Where they say *ask the user*, this file gives the default to use instead, and every default you apply goes in the report.

There is no one to catch a mistake before Sunday except the operator reading your report, so the report is half the job. Never resolve a disagreement between the outline and the body silently.

## Input

The argument gives up to three things:

1. **Manuscript**: path to the `.docx`. Required.
2. **Date**: the Sunday it is for, `YYYY-MM-DD`. If missing, the next Sunday (today, if today is Sunday).
3. **Template folder**: e.g. `templates/sermon-nativity`. If missing, use the template of the most recent `passages/*/slides-preview.html` (the folder in its `title.jpeg` path), and say so in the report.

A trailing `--replace` allows overwriting an existing week (see below).

## Setup

```bash
DATA=$(node scripts/data-path.js)
```

All of `outlines/`, `passages/` and `templates/` are under `$DATA` (see "Where files live" in either skill).

1. **Never overwrite a reviewed week.** If `$DATA/passages/DATE.json` or `$DATA/passages/DATE/slides-preview.html` already exists and the argument does not include `--replace`, stop: write nothing, and report that the week already exists.
2. Copy (do not move) the manuscript to `$DATA/outlines/DATE_manuscript.docx`.
3. The readability pass needs a server **serving this data dir**. Something answering on port 3000 is not enough, since it may be an old server or another app. Check `curl -s -o /dev/null -w '%{http_code}' localhost:3000/TEMPLATE/title.jpeg` returns 200. If not, start one on a free port (`PORT=3100 npm start &`) and run `check-slides.js` with that `PORT`. Stop it at the end only if you started it.

## Read the manuscript

```bash
node scripts/read-manuscript.js "$DATA/outlines/DATE_manuscript.docx" --media "$DATA/passages/DATE/illustrations"
```

**This is the only read of the manuscript you need.** Do not open the `.docx` any other way, and do not print the body: the script has already compared it with the outline, and gives the body's text wherever the outline lacks something. Its output:

- `== SPLIT ==`: where the outline ends. Check that the last outline line and the first body line make sense (the body starts with the sermon's opening prose). If they don't, re-run with `--split N`.
- `== OUTLINE ==`: the outline, exactly as `read-outline.js` prints it for `gen_slides`, with images extracted. **This is the outline for both skills.**
- `== RECONCILE ==`: every verse, point and outline paragraph in body order, with a mark. Read the legend it prints.

If the script finds no split (exit 2, "No outline found"), the manuscript has no outline section: run `node scripts/read-outline.js` on it, treat the whole document as the outline, and put **"No outline section was found"** at the top of the report. This is a guess at what the pastor meant, so everything in it needs checking.

## The running order

From the outline and the reconcile marks, settle the list of what appears, in order. **The outline is the base. The body decides order and fills in missing references, but adds nothing on its own.** This matches 20 past weeks of hand-reviewed decks: every verse only in the outline was shown on Sunday, and most verses only in the body were passing mentions that were not.

| Mark | What to do | Report it? |
|---|---|---|
| `=` | Use the outline item as is. | no |
| `.` | An outline statement the body uses mid-paragraph. Use it as is. | no |
| `~` moved | Put it where the **body** has it (the order he preaches). | yes |
| `-` only in outline | **Keep it**, where the outline has it. | yes |
| `+` only in body | **Leave it out.** It is a possible late addition. Give its reference, the item it follows, and its full text (printed under it) so the operator can add it in a minute. | yes, **first** |
| `r` range changed | Use the **outline's** reference and text. | yes, both ranges |
| `c` cited on one side only | A verse: use the outline's text with the **body's** reference. A point the body didn't label: use the outline item. | verses only |
| `!` text differs | Use the **outline's** text (the body often abbreviates). | only if more than abbreviation, e.g. different words in the middle |
| `?` outline end / body start | Usually the body's first line. Leave it out unless it plainly reads as a slide statement among the outline's items. | yes |
| `text`, uncited and long (the script warns) | If it is Scripture, identify the reference from its wording. | yes: *reference identified, not cited* |
| `Video cue` | No slide. | yes, one line |

Verse **text always comes from the outline** (`prep_sermon`'s rule: never alter it, only remove verse numbers and apply its formatting). When an uncited outline verse could be one of several passages (a phrase found in more than one book), pick the likelier one and say so in the report.

## Slides (`gen_slides`, batch overrides)

Follow `gen_slides.md` from **Room limits** onward (its `templates/slides-template.html` is the repo's, not the data dir's), with the `== OUTLINE ==` section as the outline and the running order above deciding what is in it. Overrides:

- **Which outline file**: none to choose; skip that question.
- **Stacking**: stack a run of two or more consecutive **bullet or numbered items under the same sub-point** (the `• ` lines) as one stacked sequence. Do not stack lettered sub-points (A, B, C); each gets its own slide. If the full stack is too tall or wraps, give its points the long-point font override (the same size on every slide of the stack, never below the room's comfortable size; two-sentence bullets usually fit at 48px with a `<br>` between the sentences). Only if it still does not fit, give each bullet its own slide. Report the decision.
- **Special scripture slides**: only the rule `gen_slides` already states (a verse before the series title is an opening attention-getter, so give it a special slide). The verse **also** stays in the scroller JSON. No other special slides; report which verse, if any.
- **Quotes**: a quote slide only when the paragraph ends with a name in parentheses **and** `templates/quote-SLUG/` already exists for that person. Otherwise make it a statement slide with the attribution as the last line, and report it as *possible quote*. Never create a new quote folder in batch mode.
- **Template**: use the given template's `template.json`. If it has none, choose as `gen_slides` describes and report your choices; do **not** write `template.json` or `template.css` for it.
- **Readability pass**: required, as written, except that template-wide fixes (`template.css`, `slides-template.html`, a quote's `quote.css`) are **not** made in batch mode. Fix what you can on the slide itself (line breaks, the long-point font override), and report anything that needs a template change. To save time, look at `back-row.png` and the contact sheet, and open a full-size `slideN.jpg` only for slides the report or the contact sheet flags.
- **Export**: when the report is clean, export without waiting for approval (`gen_slides`' **Export** step). If it will not come clean after three rounds of fixes, do not export; report the remaining problems and continue to the JSON without a media array.

## Passages JSON (`prep_sermon`, batch overrides)

Follow `prep_sermon.md` for the verses in the running order: all three passes, every formatting rule, and the media array (the exported `Slide0.jpeg`…`SlideN.jpeg`, in numeric order). Overrides:

- **Ref**: the reference as the outline cites it (or the body, for `c`), without the translation suffix ("Psalm 119:105", not "Psalm 119:105, NKJV"), and with `.` between chapter and verse corrected to `:`. Keep the outline's own hyphen or dash: `read-manuscript.js --json` gives each verse's `ref` already cleaned this way.
- **Show the user the file** (end of Pass 1): skip it; the report covers it.
- **Ambiguous words of Christ**: decide, and list each one in the report with what you chose.

Write `$DATA/passages/DATE.json`. Then check it: it parses, the passage count equals the verses in the running order, no text contains an inline verse number (`\d+ [A-Z“‘]` mid-text) or a straight quote, every passage's curly quotes balance (counting left to right, no ” before its “ and none left open; see prep_sermon's rule), and `media` lists every exported slide.

## The report

Write `$DATA/passages/DATE/sermon-report.md`, in this order, leaving out empty sections:

1. **Check against the manuscript**: the `+` verses first, each with *after <item>* and its full text. Then `-`, `~`, `r`, `c` (identified references), `?`, and any uncited verse whose reference you identified.
2. **Decisions made**: template (and whether it was chosen for you), stacking, special scripture slide, possible quotes, ambiguous words of Christ, anything `gen_slides` or `prep_sermon` would have asked about.
3. **Readability**: back-row warnings left in, and fixes that need a template change.
4. **Files**: the passages JSON, the preview (`http://localhost:3000/passages/DATE/slides-preview.html`), the slide count (Slide0 + N), and the illustrations extracted.

End your reply with the report's first section, verbatim, so it is visible without opening the file. The report stays in the data dir: it quotes the manuscript, so its contents never go into a bead, a commit or anything else public.
