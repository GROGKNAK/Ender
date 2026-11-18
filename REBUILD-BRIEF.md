# Ender — rebuild brief

A complete specification for building this application again from nothing. It
is written to be handed to an engineer (or to Claude) as the entire input, so
it states the domain, the decisions, the arithmetic and the traps, not just
the file list.

Read §4 and §12 before writing any code. They are where the time goes.

---

## 1. What it is

A Windows desktop application and a web page — the same program in two shells
— that turns the protection settings of a transmission line into a test plan,
and the test plan into a signed record.

An engineer loads the settings export from the relay at **each end of one
line**, and Ender:

1. parses both, in whatever format they arrived in;
2. cross-checks the two ends against each other and says where they disagree;
3. derives the line constants the relay is working from;
4. generates test points for the **distance (21)** and **line current
   differential (87L)** elements;
5. states, for every point, the three-phase voltage and current with phase
   angles **to inject at each end**, and what the relay should do;
6. exports a test report (PDF), a working file (CSV) and a calculation record
   (PDF) that shows every number being derived from a named setting.

It computes nothing from a database and talks to no server. Two files in,
documents out.

## 2. Who uses it, and why correctness is the whole product

The user is a protection technician or engineer commissioning or proving a
line protection scheme. They stand at a test set, inject the quantities Ender
gives them, and record whether the relay did what Ender said it would.

Three consequences shape everything:

- **A wrong number sends someone to the wrong conclusion about a relay that
  protects a transmission line.** It is better to refuse, or to state an
  assumption loudly, than to produce a confident number that is wrong.
- **The output is evidence.** Someone who was not there has to be able to
  check it later. Hence the calculation record: every quantity traced to the
  setting it came from, and a self check that works the result backwards.
- **The engineer is not a programmer and may be new to this.** Explain in the
  interface, in plain words, what each derived field means. If a request would
  create a data conflict or a circular calculation, say so plainly rather than
  guessing.

## 3. Domain primer

Enough to avoid the common mistakes. Everything here is secondary-side
(after the CTs and VTs) unless said otherwise.

### 3.1 Distance protection (ANSI 21)

The relay measures an impedance and operates if it falls inside a zone. Zones
are circles ("mho characteristics") on the R–X plane, reaching a set number of
ohms along the line angle.

- **Zone 1** underreaches (typically ~80–85 % of the line) and trips instantly.
- **Zone 2** overreaches the line (~120 %+) on a time delay.
- **Zone 3** is backup, and is often set to look **backwards** (reverse).

A relay has a separate reach for **phase loops** (`Z1P`, `Z2P`, …) and
**ground loops** (`Z1MG`, `Z2MG`, …).

**There are seven fault loops and they are not interchangeable:**

| Loop | Kind |
|---|---|
| A–G, B–G, C–G | phase-to-ground |
| B–C, C–A, A–B | phase-to-phase |
| ABC | three-phase |

Each uses different CT and VT inputs and a different measuring loop inside the
relay. A swapped B-phase CT, an open C-phase VT fuse, or a zone that picks up
on only two of the three ground loops **all pass an A–G test and fail a B–G
test**. Testing one loop per category proves the settings; testing all six
proves the wiring. Generate all seven by default. (This was originally built
with three and was wrong; see §12.)

**Residual compensation.** A ground fault presents a different impedance from
a phase fault at the same distance, because zero-sequence current returns
through earth. The relay compensates with a factor k0:

```
k0 = (Z0 − Z1) / (3 · Z1)
```

where Z0 and Z1 are the line's zero- and positive-sequence impedances. Some
relays carry k0 explicitly (`K0M1`/`K0A1`); prefer the setting when present,
derive it when not, and **report the difference** when both exist and
disagree — that difference is a real reach error worth surfacing.

The ground loop a relay measures is:

```
Z = V / (I + k0 · I_residual)        where I_residual = IA + IB + IC
```

Note carefully: this is **not** `(V / I) / (1 + k0)`. That shortcut is only
valid when the residual current equals the phase current, which is true for a
single-phase fault with no load and false in general. Getting this wrong is
easy and the self check (§7.5) is what catches it.

**Supervision.** A distance element will not operate on impedance alone; it
needs enough current. Typically:

- `50PPn` — phase-to-phase current supervision
- `50Ln` — positive-sequence current supervision
- `50GZn` — residual (ground) current supervision

This matters in practice: at a modest single-phase test current, the
**positive-sequence** current is a third of the phase current, so a test can
clear the ground supervision and fail the positive-sequence one. Without
flagging it, the technician concludes the relay is faulty. Check each
generated point against the supervision settings and warn.

### 3.2 Line current differential (ANSI 87L)

Both ends measure current and compare. The usual characteristic is the
**Alpha Plane**: plot the complex ratio of remote to local current,

```
k = I_remote / I_local
```

For a healthy line carrying through-load, current goes in one end and out the
other, so `k ≈ −1` (magnitude 1, angle 180°). The relay restrains inside a
region defined by two settings:

- `87LR` — the outer radius. The region spans radii `1/87LR … 87LR`.
- `87LANG` — the angular width, centred on 180°.

So restraint means **both**:

```
1/87LR  ≤  |k|  ≤  87LR
|wrapped angle difference from 180°|  ≤  87LANG/2
```

The angular test must use a **wrapped** difference. The region straddles
0°/360°, and a naive subtraction gets the boundary backwards.

Separately, the element needs differential current above a pickup:

```
Id = |I_local + I_remote|  >  87LPP
```

**Both conditions are required to operate.** A ratio well outside the region
still restrains if Id is below pickup. Generate a pair of checks that differ
only in current, not in ratio, to prove the pickup is actually being tested —
they land on the same point of the alpha plane, which is itself worth saying
on screen.

### 3.3 Fault models

The test quantities depend on how you model the source behind the relay.
Offer all three, selectable:

| Model | Behaviour |
|---|---|
| `constantCurrent` | Fault current fixed at the test current; voltage follows the loop impedance. Simple, and what most test sets do. |
| `constantVoltage` | Voltage fixed; current follows. |
| `sourceImpedance` | A two-source calculation in symmetrical components, with an operator-supplied source impedance behind each terminal. The only model that bounds voltage realistically. |

Under `constantCurrent`, a long reach demands a high voltage — more than a
test set can produce. Flag points needing more than a configurable threshold
(`warnVolts`), on screen, and suggest reducing the current or using the source
impedance model.

### 3.4 Relays to support

SEL-411L, SEL-421, SEL-311L, SEL-311C, and any other relay carrying 87L or 21
settings. Do not hard-code one model's setting names; alias them (§8).

> The original request also listed "SEL 211". No SEL relay of that number with
> 87L/21 capability could be identified — it may be a typo for 311 or 421, or
> an in-house label. Ask before assuming.

## 4. Requirements that are not negotiable

These came from the user, several after iteration. Build them in from the
start.

1. **Single installer, runs locally on one machine, creates a desktop
   shortcut.** No server, no account, no telemetry.
2. **Reads settings exports from both ends**, in whatever format they arrive:
   "files that we receive are often in different formats and file types."
   This is a stated, repeated requirement, not a nice-to-have. See §8.
3. **A zip or a folder** must work in the file drop as well as a single file.
4. **Outputs: PDF and CSV.**
5. **All three fault models, selectable.**
6. **A visualisation with sliders** for placing test points — and **every
   slider also needs a typed numeric box with up/down steppers.** Sliders are
   coarse; the engineer needs to land on 87.5 %.
7. **Zone direction must be configurable or auto-configurable**: "We won't
   know that until we are on site."
8. **A calculation record** detailing all the maths and equations, so findings
   can be justified to a human reviewer.
9. **Per-station sign-off dropdowns**, two columns (local and remote), with
   the available labels configured on a **system settings** page — not a test
   settings page.
10. **A lock icon per test row.** Locking freezes that test so other pages no
    longer affect it. Unlocking requires a confirmation. Every page that can
    change things needs a "clear experimental / reset to default".
11. **An omit-from-report checkbox** per row, which removes the row from the
    exports entirely.
12. **A saved-reports archive**, with rename, re-download and re-export from
    the saved snapshot.
13. **The report name is editable before export.**
14. **Theme and colour customisation page that saves.**
15. **Help tooltips on calculated fields**, explaining what is being done.
16. **Inline rename of the station names** from the settings screen.

### 4.1 Two standing decisions about disclosure

Decided explicitly by the user, after discussion:

- **The exported PDF report and the calculation record must not state that
  anything was omitted.** "The report doesn't need to know or show that info."
- **The CSV may** — and does. It is the working file for the test set and for
  whoever ran the tests, where knowing a point was dropped matters.
- **Voltage warnings appear on screen and in the calculation record, but in
  neither export.** They are a setup aid, not a result.

Write these as tests. The CSV once silently regained a line that had been
removed.

## 5. Architecture

```
src/
  core/          no Electron, no DOM, no file system. Fully unit tested.
    complex.js        complex arithmetic, degrees at the boundary
    parseSettings.js  any export shape -> flat setting map
    relay.js          setting map -> structured relay, with provenance
    line.js           line constants, k0, operator inputs
    faults.js         the three fault models; symmetrical components
    alpha.js          87L alpha plane region and the standard checks
    testplan.js       the test matrix
    record.js         the calculation record
    plot.js           plot geometry, shared by screen and report
    session.js        the working session, shared by both shells
    defaults.js       what both shells assume before being told otherwise
    csv.js  pdf.js    exports
    bundle.js         zip / folder / file -> list of named texts
  main/          desktop shell: window, IPC, config and report stores
  web/           browser shell: the same session, served in the page
  renderer/      pure UI. Owns no state and does no arithmetic.
```

### 5.1 The rule that makes it work

**The renderer computes nothing.** Every number it shows arrived already
worked out. A UI change cannot alter a result.

The renderer talks only to a `window.ender` object. The desktop serves that
over IPC from the main process; the web shell serves it from inside the page.
Neither the views nor the core know which shell they are in.

Consequence: a test record must not depend on which build produced it. Put
**everything that decides what a report contains** in `core/session.js` behind
a small platform adapter, which supplies only:

```
readSource(target)   -> { sources: [{name, text}], label, kind }   (may be async)
hash(text)           -> hex digest                                 (may be async)
byteLength(text)     -> number
basename(target)     -> file name, for the station-name fallback
appVersion()         -> string
store.getConfig()    -> { defaults, org, labels, engineers }
store.getReport(id)  -> a saved snapshot, or null
```

Loading is async because a browser's digest is async and Node's is not.

### 5.2 Plot geometry is shared too

Both the screen and the exported PDF draw the same plots. If each worked out
its own layout they would drift the first time either was touched, and **a
plot in a signed test record that disagrees with the plot the engineer
approved on screen is worse than no plot at all.**

So `core/plot.js` holds the arithmetic once and emits a list of primitives
(`line`, `circle`, `dot`, `path`, `text`) in top-left coordinates. The
renderer paints them as SVG; the PDF exporter paints them with pdf-lib,
mirroring y. Colours are emitted as **named roles** (`grid`, `axis`, `good`,
`bad`, `mixed`, `zone0`…), resolved dark for the screen and light for paper.

`plot.js` must therefore touch neither Node nor the DOM — the renderer loads
it with a plain `<script>` tag, the main process `require`s it.

### 5.3 The web build

Static. No server, no account, no upload — the settings files are read in the
page and never leave the machine, which for relay data is the only
arrangement worth offering.

The shared code is CommonJS. Rather than bundle it (a build step is a place
for the two builds to quietly stop being the same program), wrap each module
in a function at build time and ship it with a ~40-line `require` of its own.
Nothing is transformed; a test asserts the shipped text still matches the file
on disk. The loader runs functions rather than evaluating strings, so the page
keeps a CSP that forbids `eval`.

Node built-ins that the shared modules reach for get stubs: a real `path`
(the zip reader ranks entries by file name), and an `fs` that throws a clear
message rather than returning something plausible and wrong.

Browser storage: settings and theme in `localStorage`; saved reports in
IndexedDB, **read into memory at startup** because the session reads a saved
report synchronously when exporting it. Say so honestly in the UI — reports
live in that browser on that machine, and are not a substitute for filing the
PDF somewhere real.

## 6. Settings file parsing

The hardest part of the project, and the one most likely to be underestimated.
The same relay's settings arrive as any of:

- an **acSELerator HTML report** — a table, often with repeating column
  groups, and **more than one value column**;
- the **native export folder** — INI-ish `set_1.txt … set_N.txt`, `set_G.txt`,
  lines of `NAME,"VALUE"` terminated with `0x1C`;
- a **zip** of that folder;
- CSV / TSV, JSON, or plain text.

Strategy that works:

1. **Detect the kind** from content and file name: `html | native | json |
   delimited | text`.
2. For HTML, **find the header row and locate Setting/Value column *pairs*.**
   Do not assume column 2 is the value. A real export has a Range column that
   looks exactly like a value and is not one — reading it silently produces
   plausible, wrong numbers. Repeat the column pattern in blocks of the
   header's width so rows wider than the header are not truncated.
3. Settings repeat across groups (a relay may carry 22). Bucket per group,
   resolve at the end, prefer the protection group, and keep the others so
   duplicates and conflicts can be shown.
4. Strip control characters per line in the native format, or values arrive
   carrying a trailing quote and `0x1C`.
5. Mnemonics are not reliably upper case (`k0M1`). Match case-insensitively.
6. Merge several files into one map (`parseMany`).

Validate by loading the **same relay in two unrelated formats** and asserting
every cross-checked setting matches. That is the test that proves the parser,
and it caught the Range-column bug.

### 6.1 Zip reading

Implement it rather than taking a dependency: stored and deflated entries are
all that is needed, and `zlib` is already in Node. But write it over **bytes,
not `Buffer`s**, and take the inflate **as an argument**, so the browser can
pass `DecompressionStream('deflate-raw')` and get the same entries out of the
same reader. Zip parsing is fiddly enough that having two of them was never
going to end well. This makes reading a source async on both sides.

Rank entries so `set_1 … set_N` come before `set_G` and the rest; whatever is
read first wins a name collision.

### 6.2 Setting aliases

Never hard-code one model's names. Alias them, e.g.

```js
z1mag: ['Z1MAG', 'Z1MAGN', 'Z1M']
d87r:  ['87LR', '87LRAD']
tid:   ['TID', 'TERMID', 'TERMINAL_ID', 'SID']   // the 421 names the station SID
```

Per zone, alias phase reach, ground reach, delay, direction (`DIRn`) and the
three supervision settings. Record **which alias matched** — provenance is
what the calculation record cites.

Also read element enables (`E21P`, `E21MG`, `E87L`). A relay can carry a full
set of reaches for an element that is switched off, and generating tests for
it would be misleading.

Classify every setting as `used` / `duplicate` / `unused` and show that
catalogue, so an engineer can see what was ignored.

## 7. The calculations

### 7.1 Complex numbers

Rectangular internally, polar at the boundary, **degrees** in and out —
engineers think in degrees. Provide an `angleDiff` that wraps, and use it for
every angular comparison.

### 7.2 Line model

From both relays: Z1, Z0 (magnitude and angle), CT and VT ratios, line length,
zone reaches, 87L settings. Where the two ends disagree, surface it rather than
picking one. Derive k0, or read it, and report the mismatch if both exist.

### 7.3 Test point placement

For each enabled zone, each of the seven loops, and two points:

- **in zone**: `reach × inZonePct` (default 85 %, capped at 99.5 %)
- **out of zone**: `reach × outZonePct` (default 110 %, floored at 100.5 %)

The caps matter: they guarantee a slider can never drag a point across its own
zone boundary, which is what makes it safe to show a pre-computed expected
verdict while dragging.

A **reverse** zone's points mirror through the origin and are always external
to the differential.

For each point compute, at **both ends**, the three phase voltages and three
phase currents with angles, from the selected fault model. Also compute
whether the point is internal or external to the 87L protected zone (a fault
at ≤ 100 % of the line is internal and the differential must operate whatever
the distance zones do).

### 7.4 The 87L checks

Nine per phase, all three phases (so 27 for a relay with 87L):

```
Through load                  ratio 1 ∠ 180°    — must restrain
Internal fault, equal infeed  ratio 1 ∠ 0°      — must operate
Outer radius, outside         just past 87LR
Outer radius, inside          just within 87LR
Inner radius, outside         just below 1/87LR
Angle edge, inside            deviation just within 87LANG/2
Angle edge, outside           deviation just past 87LANG/2
Pickup, above threshold       same ratio, Id just above 87LPP
Pickup, below threshold       same ratio, Id just below 87LPP
```

The pickup pair is the point of the exercise: identical ratio, different
current, different verdict. Say so in the interface, because on the alpha
plane they are one dot.

### 7.5 The self check — build this early

For every generated point, take the derived voltages and currents and work
**backwards** to an impedance using the loop the relay actually measures:

```
Z = V / (I + k0 · I_residual)
```

Compare against the placement impedance. The residual should be
floating-point noise (~1e-14 Ω). Report the worst residual across all points.

This is the single most valuable thing in the codebase. It caught a wrong
ground-loop formula that produced plausible numbers, and it is also what makes
the calculation record defensible — a reviewer can repeat the line with a
calculator.

## 8. The screens

Six workflow steps plus a library and two settings pages.

1. **Settings files** — drop or browse for each end (file, folder or zip).
   Shows what was parsed: relay model, RID/TID, CT and VT ratios, setting
   counts, and the used/duplicate/unused catalogue. Inline rename of each
   station. A **cross-check table** comparing every setting the calculation
   depends on across the two ends, each row marked match or differ.
2. **Line & system** — derived line constants, k0 and its origin, the fault
   model, test current, nominal voltage, remote infeed, source impedances.
3. **Distance (21)** — R–X plane with the mho characteristics; sliders (plus
   numeric boxes) for the in-zone and out-of-zone percentages; per-zone
   direction override with the source of each stated; a second plot of the
   generated points labelled with the report's own identifiers; and the full
   resulting test-point table.
4. **Differential (87L)** — the alpha plane; editable characteristic (87LR,
   87LANG, 87LPP) with reset-to-relay-settings; a live test point you can
   drag; a second plot of the generated checks; and the checks table.
5. **Report** — the test matrix (one row per point: zone, direction, fault,
   point, % reach, Z loop, % of line, 87L view, expected 21, expected 87L,
   lock, omit, and a sign-off dropdown per station); a selected row expands to
   the injected quantities at both ends; then the 87L check table with the
   same controls. Editable report name. Export CSV / PDF / save.
6. **Findings & calculation record** — the full derivation (§9).
7. **Saved reports** — archive with rename, re-export, delete, storage usage.
8. **System settings** — organisation details, sign-off label vocabulary,
   default operator values.
9. **Appearance** — theme and colour roles.

UI notes that were learned the hard way:

- Tooltips must not contribute to scroll width when hidden. Use
  `display: none`, not `visibility: hidden`.
- Every slider gets a typed box and ▲▼ steppers snapping to the step grid.
- A locked row is shown as it stands, not as the sliders would make it.

## 9. The calculation record

Its own PDF, and its own screen. Sections:

- **A · Inputs** — every quantity the calculation starts from, tagged `[I-01]`
  …, with its setting name, value and origin (*both files agree*, *operator*,
  *files disagree*). Operator entries are listed separately from relay
  settings, because a reviewer is entitled to disagree with a choice.
- **B · Derived constants** — k0 and `1 + k0`, shown as worked lines citing
  the input tags.
- **C · Test point derivations** — one block per test point: placement,
  distance as a share of the line, the ground-loop multiplier, the injected
  quantities at each end, and the self check with its residual.
- **D · Alpha plane evaluation** — the two inequalities, with each check's
  magnitude and angle test shown passing or failing.
- **E · Assumptions and exclusions** — what the record does *not* account for.
  A number is only as good as what was left out of it. State lumped line
  impedance, no mutual coupling, zero fault resistance, ideal CT/VT, no
  pre-fault load, steady-state phasors only, operator-supplied source
  impedances, both sources at the same magnitude and angle.
- **F · Self check** — the worst residual across all points.

Every derived line cites the tags it used. No number appears without a stated
origin.

## 10. Exports

- **Test report (PDF)** — basis, test matrix, R–X plot of the points, injected
  quantities per point, 87L check table, alpha plane plot, sign-off columns.
- **Test plan (CSV)** — one row per point with both ends side by side;
  magnitude and angle as separate columns so the file is usable as data.
  UTF-8 with a BOM, or Excel mangles the degree and ohm signs.
- **Calculation record (PDF)** — §9.

Rules:

- Apply omissions **once**, in the export bundle, so the report, the CSV and
  the plots all agree about what is in the run without any of them filtering
  for themselves.
- The plots in the report are built from the same row list its tables are, so
  an omitted point is absent from both for the same reason.
- pdf-lib's standard fonts are WinAnsi. Transliterate: `∠`→`@`, `Ω`→`ohm`,
  `⚠`→`!`, subscripts, and so on. An un-encodable character throws at render
  time.
- Sign-offs must be keyed by the test's **identity**, never its row index.
  (`zoneNo|type|pointKey` for a distance row, `D|phase|label` for a check.)
  Keying by index means turning a fault type off slides an engineer's answers
  onto different tests.

## 11. Testing

Target: ~170 unit tests, all pure Node, no Electron needed, plus an in-app
smoke test.

Must cover:

- the parser, by reading the same relay from a file, a folder and a zip and
  asserting the three agree;
- the self check, in every fault model;
- plan coverage expressed as **coverage, not a count**: every zone, every
  loop, both points — a count assertion restates an answer, a coverage
  assertion describes the rule;
- that each loop injects into its own phases (the whole reason for six);
- omission: an omitted point must be absent from the exports **and from the
  plots**;
- export content read from the real PDF bytes. pdf-lib deflates its content
  streams and hex-encodes drawn text, so inflate and decode rather than
  trusting the code. Assert the report says nothing about omissions or
  warnings, and that the record still carries the warnings.
- the web module graph, by running the generated bundle through the same
  loader the browser uses — a moved module then fails in a second rather than
  in a browser.

**A smoke test that drives the real app** is worth as much as the unit tests:
load the demo pair, build everything, render both PDFs, and check the renderer
actually drew the result. Give it a watchdog and stage markers — a syntax
error in the main process otherwise shows up as Electron sitting on a modal
dialog with no output.

Also assert that the renderer never uses `require(` or `process.`, and that
every source file parses.

## 12. Traps — read this twice

Each of these cost real time. None is obvious.

1. **`DEFAULT_TYPES` with three loops.** Generating one fault type per
   category looks reasonable and proves only the settings. Generate all seven.
2. **Sign-offs keyed by row index.** Disabling a fault type then slides every
   answer onto a different test. Key by identity.
3. **Delegated listeners on a node that outlives the render.** Each re-mount
   stacks another listener, so one click opens six file dialogs. Give every
   render a fresh host element. Guard it with a smoke check that counts IPC
   calls per click.
4. **`element.outerHTML = …` detaches the node you are holding.** The next
   write throws, silently killing everything downstream in the same handler —
   which is why slider changes stopped committing. Update in place.
5. **`File.path` was removed in Electron 32+.** Use
   `webUtils.getPathForFile`, with a fallback, and add a global drop guard so
   a stray drop does not navigate the window away.
6. **The parser reading a Range column instead of a Value column.** Produces
   plausible, wrong numbers from a real export. Find header *pairs*.
7. **`(V/I)/(1+k0)` for the ground loop.** Only valid when residual equals
   phase current. Use `V/(I + k0·I_res)`. The self check catches it.
8. **Computing "unmatched settings" before the fields are resolved**, which
   reported 667 of 684 settings as unrecognised.
9. **A duplicate `const` in the main process.** Electron shows a modal and
   hangs with no output for the full timeout. A `node --check` test on every
   file turns a silent hang into a named failure in a second.
10. **Two tests contradicting each other** about whether a fixture had
    supervision settings. Give each its own fixture.
11. **`pdf-lib`'s `drawSvgPath` anchors at the top-left and flips y.** Verify
    the convention empirically rather than assuming.
12. **GitHub Pages serves everything `max-age=600` and gives no way to change
    it.** Without a content stamp on every asset URL, a browser can hold a
    fresh `index.html` and a ten-minute-old bundle at once and run a mixture
    of two builds. On a page that works out test quantities, that is the kind
    of wrong nobody finds out about. Stamp **every** reference the page
    makes — including the manifest, if the manifest carries the list of
    scripts to load.
13. **A station-name fallback referencing a variable not in scope.** Any
    settings file with no RID took the load down with a `ReferenceError`.
    Every sample had an RID, so it went unnoticed.
14. **Merging a PR does not update an installed desktop app.** Obvious in
    hindsight, confusing in the moment. Keep the version number moving so two
    installers are distinguishable.
15. **Labels on coincident plot points.** Where the ground and phase reaches
    are equal, all six phase loops measure the same impedance and land on one
    dot — seven identifiers strung across a label name nothing. Draw the first
    three and a count (`T01, T03, T05 +4`) while keeping every identifier on
    the dot internally.

## 13. Packaging and hosting

- Electron + electron-builder, NSIS target, `artifactName`
  `Ender-Setup-${version}.${ext}`, desktop shortcut on install.
- `contextIsolation` on, `nodeIntegration` off. The preload exposes one named
  operation per call — never raw `fs`, `path` or `ipcRenderer`.
- Main returns `{ ok, value }` or `{ ok: false, error }`; the preload unwraps
  it so a failure throws at the call site instead of rendering as a blank
  panel.
- The web build is static files; GitHub Pages works. Serve the app at the root
  and keep design mockups, if any, under `/mockups/`.
- Everything relative — Pages serves a project at `/Name/`, not the domain
  root, and an absolute path will 404 in production while working perfectly in
  development.
- CI: unit tests on Linux and Windows, plus the site build, so a broken site
  build fails before merge rather than as a failed deploy after it.

## 14. Deliberately absent

State these so a reviewer knows they were decided, not forgotten:

- No pre-fault load current superimposed.
- No distributed shunt capacitance or line charging current, so 87L
  charging-current compensation is not represented.
- No zero-sequence mutual coupling with a parallel circuit.
- Fault resistance taken as zero, so the resistive reach of a quadrilateral
  element is not exercised.
- CT and VT treated as ideal: no ratio error, no saturation, no transient
  response.
- Steady-state phasors only — no element timing, memory polarisation or
  transient behaviour, so the record covers **pickup quantities, not operate
  times**.
- Source impedances behind each terminal are operator-supplied and are not
  reconciled against a short-circuit study.

## 15. Build order that works

1. `complex.js`, then `faults.js` with the self check already in mind.
2. `parseSettings.js` against a **real** export, not a synthetic one.
3. `relay.js` + aliases + provenance; `line.js` + k0.
4. `testplan.js` with all seven loops; `alpha.js`.
5. The record and the self check. Stop here and verify the arithmetic before
   building any UI.
6. `session.js` behind the platform adapter, with the desktop adapter.
7. The renderer, talking only to `window.ender`.
8. `plot.js`, painted by both the renderer and the PDF exporter.
9. Exports, then the smoke test.
10. The web shell, reusing everything above unchanged.

Synthetic sample files for a demo line are worth building early, and worth
re-parsing through your own parser in CI so they stay valid.
