# Control page: UI review and redesign

A review of the control page (`web/`) as it was at commit `85e6196`, done in the `?demo` mode in Chrome at 360 x 740 and 412 x 860 (dark theme,
zh-TW, also checked in English), and what was changed because of it. Measurements are CSS pixels. The owner's complaints that started it:
the bottom bar is far too big, everything is laid out flat, the weekday chips wrap, and "review all of it, not just these spots".

## 1. What was wrong

### 1.1 Vertical space

| Part (360 x 740) | Before | After |
| --- | --- | --- |
| Top bar | 56 (app name + status + a big blue Disconnect) | 52 (Back, page title, "?", connection) |
| Page header inside the content | 54 on every page (title + "?") | 0 (it is the top bar now) |
| Control bar | 201 (title, 4 transport buttons, slider, −5 −1 +1 +5, output chip) | 59 (mini player), 0 on Now |
| Navigation | 57 | 57 |
| Left for the page | 426 (58 %), minus the 54 px header = 372 | 572 (77 %); 631 (85 %) on Now |

- The control bar took 27 % of the screen on every page, and on a real phone (the browser's own bars leave about 695 px) more than that.
  On Settings › Scheduled sound one segment card did not fit between the header and the bar.
- On the Now page the bar repeated what the page shows (title above, output chip under the output choice) and pushed the output choice and the
  sleep timer under the fold.
- The app name was the largest text of the top bar on every page, the page's own title sat 56 px lower in a second header, and on Now the
  title "Now playing" appeared *under* the visual it names.
- Disconnect, a button used once a session at most, was the only filled accent button on every screen.
- Lists (`ul`) had a global `max-height: 340px; overflow: auto`: the file list, the scenes and the favourites scrolled inside a page that
  scrolls. Two nested scroll areas in 370 px.

### 1.2 Rows that wrap

Found by measuring the children of every row container (the same check now runs in `npm run ui`):

| Where | Before |
| --- | --- |
| Schedule, weekday chips | 7 chips of 38 px + gaps in 262 px: 6 + 1 at 360 px |
| Schedule, volume row | "Volume −5 −1 40 +1 +5" and "keep the current volume" on two lines, both widths |
| Schedule, the segment card | used the class `seg`, which is the segmented control: the card became an inline-flex box with a 1 px grid background |
| Control bar | slider row, step row and output chip: three lines |
| Music, play mode | 4 choices as 3 + 1 |
| Music, file head | path, Up, Play this folder on two lines |
| Ambient, noise colours | 8 buttons of different widths as 5 + 3 |
| Output, highest sample rate | 5 choices as 3 + 2 |
| Night mode, schedule | time, "to", time, Set, Clear as 2 + 3 |
| Now, output | 2 x 2 by design, but 132 px high for four choices |
| Now, status line | state · format · output · track · time wrapped to two lines |

The cause is one pattern: `.row { flex-wrap: wrap }` used for groups of controls whose total width nobody checked.

### 1.3 Tap targets under 40 px

- Schedule: weekday chips 38 x 38, volume steps 42 x 38, the three kinds of checkbox 23 to 24 px high (master switch, segment on, keep volume).
- Control bar: the four volume step buttons 72 x 36.
- Sound effects: the on / off checkbox rows 36 px.
- Time: the "set the clock when connecting" checkbox row 24 px.

### 1.4 Duplicated and scattered controls

- Volume: slider and steps in the bar; the output it belongs to as a chip in the bar *and* a hidden text; the output choice on Now; the limit
  in Settings. Four places for one subject.
- Three looks for "on / off": the styled switch (gapless, explanations), a raw checkbox (schedule, time, effects) and a two-button
  segmented control (night mode).
- Two looks for a time: `<input type="time">` on Night mode (shows 下午10:30 in a zh-TW browser) and 24-hour text boxes on the schedule.
- Sleep timer and output were only on Now: changing the output while browsing files meant leaving the page.

### 1.5 Hierarchy and flatness

- Schedule showed five full editors (about 2100 px of form) although most boxes use one segment; unused slots looked the same as used ones.
  Every change was sent at once, so a half-edited segment (a day unticked on the way to another) went to the box.
- The form to add an excluded range was always open under its list.
- Music showed the play mode, gapless and ReplayGain, which are set once, as a card as large as the file list.
- Radio showed the direct-URL form, the rare case, at the same weight as favourites and search.
- No modal pattern existed at all; the only confirmations (update, format) are inline blocks.

### 1.6 Accessibility

- No dialog semantics anywhere, so nothing to trap or return focus.
- The step buttons of the schedule and the weekday chips had one-letter names ("一", "M") with no full name for a screen reader.
- The connected state of DAC / Bluetooth / broadcast was three coloured dots in a line of text, separate from the buttons they describe.
- After a route change the focus went to an `h2` inside the scrolling content; the Back link was inside the content too, after the banners
  in reading order.
- Raw checkboxes were not announced as switches although they act at once.
- Contrast of text is fine in both themes (dark: `--mut` #8f9aab on the card #161b23 is about 6 : 1, the accent about 8 : 1). One miss: a ticked
  weekday chip used `color: #fff` on the dark theme's light-blue accent, about 2 : 1; it uses `--acc-fg` now.

### 1.7 A forgotten tab holds the link

A Bluetooth LE link belongs to one client. A tab left open (or in the background on a phone) kept it, and its polling made it look alive.

## 2. What was changed

### 2.1 Shell

- **Top bar** = Back (sub-pages), the title of the current page (`h1`, focused after a navigation), "?" (only on pages that have
  explanations), connection. The per-page headers are gone. While connected the button is a quiet outline and, on a phone, the green dot
  alone is the status (the text stays for screen readers); "Not connected" + a filled Connect appear when that is what the user needs.
- **Mini player** (59 px, one row): title and state (a link to Now), play / pause, a volume button showing the number. A 2 px progress line on
  its top edge. It is not shown on Now.
- **Player panel**: transport, volume slider with its value, −5 −1 +1 +5 in one row of equal buttons (44 px high), output as one row of four
  (icon over a short label, the connected dot on the button it belongs to), sleep timer as one row of five with the remaining time in its
  heading. It is *one* element: part of the page on Now, inside the player sheet elsewhere (`core/bar.js` moves it), so no control is
  duplicated in markup or in code. The heading of the volume says whose volume it is ("DAC volume").
- **Now**: visual, title, status line (one line: the times moved under the two ends of the progress bar), then the panel, then the lyrics
  entry. Nothing is repeated below it.

### 2.2 One modal pattern: sheets

`core/sheet.js`, about 60 lines: a bottom sheet on a phone, a centred dialog from 720 px. `role="dialog"`, `aria-modal`, labelled by its
heading; the page behind is `inert`; Tab cycles inside; Esc, the backdrop, a `[data-close]` button and the browser's Back close it; the
focus returns to the control that opened it; a change of route closes it. Used four times: the player, the play mode (Music), a schedule
segment, an excluded range.

### 2.3 Rows

New primitives replace `.row` for groups of controls: `.pair` (two equal columns), `.steps` / `.chips` / `.seg.eq` (one row of equal parts that
shrink instead of wrapping), `.grid4`, `.seg.g2` (a deliberate 2 x 2). `.row` stays only where a control sits beside free text.
`npm run ui` now fails when a row of any page or sheet wraps at 360 or 412 px or when a control is smaller than 40 px.

### 2.4 Pages

- **Scheduled sound**: master switch (a real switch) with the status line under it; the segments in use as rows, "Mon–Fri · 22:30–06:30"
  over "Segment 1 · Brown noise · volume 40", each with its own on / off switch; "Add a segment" takes the first free slot (the box has five;
  the button is disabled when all are used). A row opens the editor sheet: seven equal weekday chips in one row (41 px at 360 px, full day
  names for screen readers), the two 24-hour boxes side by side with the resulting length ("8 h 0 min, ends the next day"), the sound, a
  switch for "keep the current volume" and the step row when it is off, Delete / Cancel / Save. Excluded ranges are rows with a remove
  button; "Add range" opens a sheet with the two date + time lines; "Skip today" stays one tap.
- **Music**: the file list is the page (no inner scroll; path, Up and Play this folder stay in view while it scrolls). Play mode, gapless and
  ReplayGain are a sheet behind one entry that shows what is set ("Shuffle · Gapless playback").
- **Radio**: the direct URL is a folded block; favourites show the URL on one line.
- **Ambient**: noise colours in a 4 x 2 grid of equal buttons; the two bedtime buttons as a pair; no inner scroll for the scenes.
- **Output**: the unit moved into the heading, so the five rates are one row.
- **Night mode**: on / off across the width, two 24-hour text boxes like the schedule's, Set / Clear as a pair.
- **Sound effects, Time**: 44 px rows; the Time checkbox is a switch.

### 2.5 Presence: heartbeat and idle disconnect

`core/idle.js` with the rules in `lib/idle.js` (unit-tested): the page sends `hb` after a connect, every 30 s and at once on a user action (at
most one per 5 s), only while it is visible and the user is present (an action within 20 minutes, or the now-playing page is on screen).
After 20 minutes without the user it disconnects the way the Disconnect button does and shows a notice with a Connect button; the check
also runs when a frozen tab comes back.

### 2.6 Removed

The control bar and its CSS, the per-page headers, the output chip, the five always-open segment editors, the `.seg .days / .grid / .vbox`
rules, the global list `max-height`, `input[type=time]`, the strings `timer.90` and `files.title`, the inline styles of the update page.

## 3. Numbers after

| Check | Before | After |
| --- | --- | --- |
| Share of a 360 x 740 screen left for the page | 58 % (50 % under the page header) | 77 %, 85 % on Now |
| Rows that wrap at 360 px (all pages and sheets) | the ones listed in 1.2 | 0 |
| Controls under 40 px at 360 px | 66 on the schedule page (13 per segment card), 4 in the bar on every page | 0 |
| Length of the schedule page with one segment (explanations shown) | five editors, more than 2300 px | 855 px |
| UI checks in `npm run ui` | 31 | 41 |

## 4. Not done, and open points

- The update confirmation and the two-step card format are still inline blocks, not sheets. They work and have their own tests; moving them
  is a separate change.
- Wi-Fi, memory card, diagnostics and the equalizer editor were only touched by the shared rules (lists, switches, row height). The
  equalizer's band editor is still long on a phone.
- The connected dots on the output buttons are visual only; a screen reader gets the state from the status line of Now, not from the button.
- The page title in the top bar replaced the app name; the name is in the document title and in Settings › About.
- The sheet's Back handling uses one history entry per open sheet. A route change made by code while a sheet is open leaves that entry
  behind (one extra Back press that changes nothing).
- Not verified on hardware: everything here was checked against the `?demo` box in headless Chrome only (see the test notes of the change).
