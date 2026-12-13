# Room profiles

A slide that reads well on a laptop can be lost from the back pew. A room
profile describes the farthest seat that has to read the screen, so
`scripts/check-slides.js` can check every slide the way that seat sees it:

- **`back-row.png`**: every slide reduced to the detail the eye resolves at the
  screen's apparent size, and washed out by room light.
- **A legibility rule**: each line of text's letter height (x-height, or cap
  height for all-capitals text) is measured as an angle from that seat. Below
  `min_arcmin` is a problem that blocks export; below `comfortable_arcmin` is a
  warning. Italic below semibold counts for 15% less, because thin strokes wash
  out first. Small text that is tinted rather than full ink is also a warning.

`config.json`'s `"room"` names the profile to use; `--room rooms/<name>.json`
overrides it for one run. Without either, `rooms/default.json` is used.

## Making a profile for your room

Copy `default.json` to `rooms/<your-room>.json`, point `config.json` at it, and
measure the screen from the **farthest seat that needs to read it**. Give the
screen's size whichever way is easiest:

| Method | `screen` fields |
|---|---|
| You know the angle | `"angle_deg": 8.5` |
| Tape measure | `"width_m": 3.0, "distance_m": 20` (screen width, and distance from the seat to the screen) |
| A photo from the seat | `"photo": { … }`, below |

**From a photo** (what `sanctuary.json` uses): take a photo from the seat
without zooming, then read off:

- `image_width_px`: the photo's width in pixels.
- `focal_35mm`: the 35mm-equivalent focal length from the photo's EXIF data
  (macOS: `mdls -name kMDItemFocalLength35mm photo.jpg`; most photo apps show it
  under "info"). Phones often shoot at 24–36mm, so read it, do not assume.
- `aspect`: the frame's shape, `"4:3"` for most phone photos, `"3:2"` for most
  cameras.
- `screen_left_px`, `screen_right_px`: the x pixel positions of the screen's left
  and right edges in the photo (any image editor shows the cursor position). If
  there are several screens, measure the one that looks smallest from that seat.

The script projects each edge through the lens, so a screen off to one side of
the photo is measured correctly.

## The other settings

- **`acuity_arcmin`** (default 1): the finest detail the viewer resolves. 1 is
  20/20 vision; use 1.5–2 to model a congregation that skews older.
- **`black_floor`** (0–1, default 0.3): how bright projected black is compared
  with white, once room light hits the screen. Only the back-row image uses it.
  To measure it, photograph a slide that is half black and half white with
  exposure locked on the screen, and divide the black area's brightness by the
  white's. A phone's auto-exposure overstates it, so treat a careless reading as
  a worst case.
- **`legibility.min_arcmin`** and **`legibility.comfortable_arcmin`**: the
  thresholds for the rule above. The defaults (5.8′ and 7′) come from one real
  service. Calibrate yours the same way: after a service, note which text read
  poorly from the back, look up its size in `.check/legibility.txt`, and set the
  minimum just above it.

`notes` is free text: record how and when you measured, so the next person can
re-measure.
