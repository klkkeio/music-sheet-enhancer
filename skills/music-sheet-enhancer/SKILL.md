---
name: music-sheet-enhancer
description: Vectorize, enhance, and verify blurry or scanned music sheets into faithful 1:1 VexFlow vector editions first, with an enforced 5-Hop verification/repair loop, First-4/Last-4 boundary gate, DOM/SVG layout & heading segmentation lints, plus on-demand kids workbooks, reference keys, and multi-lingual sheets (English, zh-TW, zh-HK, zh-CN).
---

# Music Sheet Enhancer Skill

Transform degraded, blurry, or low-resolution photocopied music sheets (single pages or multi-page tutorials) into ultra-sharp vector scores, verified note-for-note and layout-linted against the original scan before delivery.

---

## 1. Core Delivery Principles (Mandatory Order)

1. **Clean 1:1 Restoration First (Default Mode — `--format clean`)**:
   - Always begin by recreating the **exact original document** faithfully into `dist/<slug>/` with **zero extra descriptions** (no Student Name/Date/Score fields, no mnemonic cheat sheets, no LH/RH commentary badges, and no extra underline blanks unless present in the original).
   - Preserve original title, clefs, noteheads, stem/beam directions, fingerings (`finger`), left-margin section numbers (`leftLabel`), mid-system and final double barlines (`endBarType: "end"`), and directional arrow/arc annotations.
2. **Never Skip Verification on Reused Data**:
   - Even when a page reuses an existing repository dataset (e.g., `sourceFile: "note-exercises.json"`), every stave **must** still pass Hop 2 (First-4/Last-4 boundary gate) and Hop 3 against the user's actual scan.
3. **Kids, Reference, or Enhanced Editions Strictly On-Demand**:
   - Only generate `--format kids` (`workbook` + `workbook-answers`), `--format clean-reference` (note letter names below each note), or `--format single` **after** the clean score passes all 5 Hops—or only when explicitly requested by the user.

---

## 2. Supported Formats & Languages

| Format ID | Default? | Layout Characteristics | Use Case |
|:---|:---:|:---|:---|
| **`clean`** | **Yes** | 1:1 faithful A4 vector score (`690px` wide staves), serif title, original clefs/fingerings/margin labels/barlines, zero extra text. | Direct clean restoration of scanned sheet music. |
| **`clean-reference`** | No | Identical 1:1 score plus crisp aligned note letters (`C`–`B`) underneath each notehead and subtle Reference Key badge. | Answer / reading reference without workbook clutter. |
| **`kids`** (`workbook` + `workbook-answers`) | No | 4-page large-print kids workbook (`#1`..`#n` boxes, mnemonics, milestones) & paired answer key (pitch + solfège). | Young beginners, when requested by user. |
| **`single`** / **`single-answers`** | No | Compact 1-page practice worksheet with info bar, RH/LH labels, and underline blanks or blue answer pills. | Daily worksheet exercises, when requested. |
| **`all`** | No | Emits all 6 formats (`clean`, `clean-reference`, `workbook`, `workbook-answers`, `single`, `single-answers`). | Full suite / CI verification. |

Built-in dictionaries: `en`, `zh-TW`, `zh-HK`, `zh-CN`, plus BCP 47 auto-negotiation (`en-US`, `en-AU`, `zh-Hant`, `zh-Hans`, `zh-SG`, `zh-MO`) and custom `--locale-file <path>`.

---

## 3. Enforced 5-Hop Closed Verification & Repair Loop

**NEVER trust a single blind pass on blurry scans or thumbnails.** Execute this closed hop-and-loop pipeline tracked in `.verify-tmp/ledger.json`. Each hop has a **hard exit gate**; any failure triggers an automatic bounded repair loop (**max 5 rounds** per stave/page; escalate to the user if the same failure repeats twice consecutively):

```text
Hop 0: High-DPI Multi-Page Ingest (≥240 DPI, x=0 full strips + Head4/Tail4 zoom crops)
  │
  ▼
Hop 1: Music-Theory Lint (`bin/lint.js --music`) ──[fail]──► Fix JSON & retry Hop 1
  │ pass
  ▼
Hop 2: Quick Boundary Gate (First 4 & Last 4 Notes) ──[fail]──► Re-read FULL stave strip
       + Clef + End Barline + Staff-Slot Proof                  & loop back to Hop 1
  │ 100% staves pass
  ▼
Hop 3: Full Note-by-Note & Musical Detail Audit  ──[fail]──► Fix JSON/renderer
       (stacked 1:1 raw-vs-VexFlow + centroid diff)          & loop back to Hop 1
  │ 100% pages pass
  ▼
Hop 4: DOM/SVG Layout & Typography Lint          ──[fail]──► Fix CSS/SVG offsets
       (`bin/lint.js --layout`: heading gap, collisions)     & loop back to Hop 4
  │ 0 errors
  ▼
Hop 5: Independent Pianist Evaluator Subagent    ──[fail]──► Route exact stave/bar
       (fresh sceptical context; Generator ≠ Evaluator)      fixes back to Hop 2/3
  │ PASS + `bin/lint.js --ledger` + `npm run lint` + `npm test`
  ▼
Cleanup `.verify-tmp` (`bin/verify.js --clean`) & Deliver
```

### Hop 0: Multi-Page High-DPI Extraction & Boundary Crops
Rasterise every page of the scan at `>= 240 DPI` (auto-uses native `pdftoppm`, Windows `wsl.exe --exec pdftoppm`, or embedded JPEG fallback), deskew tilted scans, and crop full-width strips from **`x = 0`** PLUS dedicated `head4` (clef + first 4 notes) and `tail4` (last 4 notes + end barline) zoom crops:
```bash
node bin/verify.js --scan sheets/scan.pdf --dpi 240 --angle 0 --data data/my-piece.json --init-ledger --out .verify-tmp
```
For multi-page PDFs you may also pass `--pages 5-8` to focus on specific pages. **Never** trim left clefs, margin labels, Note 1, or right end barlines.

### Hop 1: Static & Music-Theory Lint (Zero Vision Cost)
Author or update JSON following `data/schema.json` (single-sheet `{ "title", "stepwise", "exercises" }` or multi-page tutorial `{ "title", "pages" }`), then run:
```bash
node bin/lint.js --music data/my-piece.json [--stepwise | --max-interval 3]
```
This validates schema, pitch grammar, letter/key consistency, note counts, `lines`/`spaces` constraints, `stepwise` (`±1`) and `maxInterval` bounds, rhythm beat sums, grand-staff RH/LH parity, and emits `SUSPECT_TRANSPOSITION_ANCHOR` warnings for unusual 5-finger pitch spans (e.g. `A2–E3`, `B2–F3`, `A4–E5`).
- **Repair Loop**: Fix every error before proceeding. Mark Hop 1 complete:
  ```bash
  node bin/verify.js --out .verify-tmp --mark-hop hop1_musicLint --status PASS
  ```

### Hop 2: Quick Boundary Gate — First 4 & Last 4 Notes (Fail-Fast Anchor Check)
Whole-stave transpositions (off-by-a-third line/space shifts) pass interval math 100% of the time, but **immediately fail** a boundary staff-slot check. Generate the Hop 2 Boundary Audit sheet:
```bash
node bin/verify.js --data data/my-piece.json --boundary --out .verify-tmp
```
Inspect `.verify-tmp/boundary_audit.pdf` for **every stave on every page** (including reused `sourceFile` pages):
1. Compare the raw `head4` crop above the VexFlow render: verify **Clef**, **Left Label / Starting Finger**, and **Notes 1–4** using exact **Staff-Slot coordinates** (`L1–L5`, `S1–S4`, `Led-1`, `Sp+1`).
2. Compare the raw `tail4` crop above the VexFlow render: verify **Last 4 notes** (`N-3..N`) and **End Barline** (`single` vs `end`).
3. **Fail-Fast Rule**: If **even 1** of the first 4 or last 4 notes disagrees, mark the stave `FAIL`, **re-read the ENTIRE stave** from its `stave_X_full.png` crop (never patch only 1 note when a line/space shift is detected!), update JSON, and loop back to Hop 1 + Hop 2:
   ```bash
   node bin/verify.js --out .verify-tmp --mark-hop hop2_boundary --target p05-s7 --status FAIL --reason "Off by 3rd: S1(a/2) should be S2(c/3)"
   # After fixing JSON and re-verifying boundary_audit.pdf:
   node bin/verify.js --out .verify-tmp --mark-hop hop2_boundary --target p05-s7 --status PASS
   ```

### Hop 3: Full Note-by-Note & Musical Detail Audit
Once 100% of staves pass Hop 2, build the clean restoration and full 1:1 stacked comparison:
```bash
node bin/cli.js --data data/my-piece.json --out dist/my-piece --pdf
node bin/verify.js --data data/my-piece.json --out .verify-tmp --compare
```
(For multi-page tutorials, run `node bin/build-tutorial.js` and compare each rendered page against its 240-DPI raw page/stave strips.)
Verify across **every page**:
- Middle notes (`5..N-4`) note-for-note against raw strips (use `analyzeStaveInkShift()` when strips are paired to flag `|deltaSpaces| >= 0.45` vertical shifts).
- **Musical engraving details**: stem directions, eighth-note beam groupings, mid-system double barlines (`END`), fingerings, and filled SVG arrowheads on step/interval annotations.
- Loop fixes back through Hop 1 → Hop 2 → Hop 3 until 100% exact, then mark each page `PASS` in `hop3_fullAudit`.

### Hop 4: Automated Rendered DOM / SVG Layout & Typography Lint
Run headless browser bounding-box lint against every generated HTML file in `dist/<slug>/`:
```bash
node bin/lint.js --layout dist/my-piece/
```
This enforces concrete geometric rules inside headless Edge/Chrome:
- **Heading Segmentation (Gestalt Law of Proximity)**: every section heading must have generous breathing room above it (`gapAbove >= 18px` after a previous stave/section, `>= 12px` after page header), clean clearance below (`gapBelow >= 4px` to true visual stave ink), and **`gapAbove / gapBelow >= 1.4`** (`>= 1.8` recommended) so headings visually group with the stave *below* them rather than floating close to the stave *above*.
- **Zero Collisions**: zero overlapping SVG `<text>` labels, zero fingering/beat-count/note-name collisions with beams/stems/ledger lines.
- **Annotation Integrity**: every step/interval annotation (`Step up`, `Step down`, `3rd`, `4th`) must render SVG `<marker>` arrowheads (`marker-end` / `marker-start`).
- **A4 Page Fit & Alignment**: zero horizontal/vertical overflow beyond the portrait or landscape A4 page box, inline glyphs centered with adjacent text, and zero JS runtime errors.

If any layout lint error appears, fix CSS/SVG offsets, rebuild HTML + PDF, and re-run Hop 4 until **0 errors**, then mark `hop4_layoutLint` `PASS`.

### Hop 5: Independent Pianist Evaluator Sign-Off (`Generator ≠ Evaluator`)
For any multi-page sheet or dense score (`> 4` staves), **do not self-certify**. Dispatch a fresh, read-only sceptical subagent (`Pianist Evaluator`) that has not seen your transcription reasoning, giving it only:
- Original scan crops + `.verify-tmp/boundary_audit.pdf` + `.verify-tmp/compare_all.pdf` + final rendered PDFs,
- Hop 1 (`lint:music`) and Hop 4 (`lint:layout`) outputs.

It independently spot-checks First 4 / Last 4 staff slots, beams/stems/barlines, and heading segmentation, returning `PASS` or exact `(page, stave, noteIdx, expectedSlot, actualSlot)` defects to route back into the repair loop. Mark `hop5_evaluator` `PASS` (`SKIPPED_SINGLE` only for simple single-page sheets).

### Final Gate, Tests, Cleanup & Report
Before presenting deliverables to the user, **all four gates must exit 0**:
```bash
node bin/lint.js --ledger .verify-tmp/ledger.json
npm run lint
npm test
node bin/verify.js --clean --out .verify-tmp
```
Ensure zero scratch scripts, `.mse-lint-*.html`, temporary crops, or `compare_all.*` / `boundary_audit.*` files remain in the repository. Report verified counts, lint/test pass tallies, and clickable links to `dist/<slug>/`.

---

## 4. Staff-Slot Coordinate Reference (Prevent Off-by-a-Third Shifts)

Always prove Hop 2 First-4 / Last-4 pitches using explicit line/space slot codes rather than eyeballing contours:

| Slot Code | Treble Clef (`treble`) | Bass Clef (`bass`) |
|:---|:---|:---|
| `Led+1` | `A5` (1st ledger line above) | `C4` (Middle C, 1st ledger line above) |
| `Sp+1` | `G5` (space above top line) | `B3` (space above top line) |
| **`L5`** *(top line)* | **`F5`** | **`A3`** |
| `S4` | `E5` | `G3` |
| **`L4`** | **`D5`** | **`F3`** |
| `S3` | `C5` | `E3` |
| **`L3`** *(middle line)* | **`B4`** | **`D3`** |
| `S2` | `A4` | `C3` |
| **`L2`** | **`G4`** | **`B2`** |
| `S1` | `F4` | `A2` |
| **`L1`** *(bottom line)* | **`E4`** | **`G2`** |
| `Sp-1` | `D4` (space below bottom line) | `F2` (space below bottom line) |
| `Led-1` | `C4` (Middle C, 1st ledger line below) | `E2` (1st ledger line below) |

---

## 5. Known Pitfalls & Guardrails

- **Off-by-a-third drift**: Never accept a stave just because intervals are smooth (`±1`/`±2`/`±3`). Check `S2(c/3)` vs `S1(a/2)` and `L1(g/2)` vs `L2(b/2)` on Notes 1–4 and `N-3..N` in Hop 2.
- **Heading segmentation**: VexFlow `Stave` adds ~40px of internal top padding above Line 5. Always verify real visual `gapAbove` vs `gapBelow` via `node bin/lint.js --layout` rather than guessing CSS margins.
- **Stems, beams & barlines**: Inspect Beat 1 stem/beam direction in rhythmic/grand-staff drills and watch for mid-system bold double barlines separating independent drills.
- **Windows PDF rasterisation**: `bin/verify.js` automatically falls back to `wsl.exe --exec pdftoppm` when native `pdftoppm` is absent on Windows.

---

## 6. Programmatic API

```javascript
const {
  generateCleanSheetHtml,
  generateWorkbookHtml,
  generateSinglePageHtml,
  verifyNoteDataset,
  staffSlotLabel,
  extractBoundaryAnchors,
  buildBoundaryAuditSheet,
  lintMusicDataset,
  lintLayoutHtml,
  lintVerificationLedger,
  renderHtmlToPdf
} = require('music-sheet-enhancer');

const dataset = require('./data/note-step-on-staff.json');
const musicLint = lintMusicDataset(dataset);
if (!musicLint.valid) throw new Error('Music-theory lint failed');

const html = generateCleanSheetHtml({
  exercises: dataset,
  locale: 'en',
  isAnswerKey: false,
  standalone: true
});
require('fs').writeFileSync('dist/clean.html', html, 'utf8');

const layoutLint = lintLayoutHtml('dist/clean.html');
if (!layoutLint.valid) throw new Error('Layout lint failed');
renderHtmlToPdf('dist/clean.html', 'dist/clean.pdf');
```
