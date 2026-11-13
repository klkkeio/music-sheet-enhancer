---
name: music-sheet-enhancer
description: Vectorize, enhance, and verify blurry or scanned music sheets into faithful 1:1 VexFlow vector editions first, plus on-demand kids workbooks, reference keys, and multi-lingual sheets (English, zh-TW, zh-HK, zh-CN).
---

# Music Sheet Enhancer Skill

Transform degraded, blurry, or low-resolution photocopied music sheets into ultra-sharp vector scores, verified note-for-note against the original scan before delivery.

---

## 1. Core Delivery Principles (Mandatory Order)

1. **Clean 1:1 Restoration First (Default Mode — `--format clean`)**:
   - Always begin by recreating the **exact original document** faithfully into `dist/<slug>/` with **zero extra descriptions** (no Student Name/Date/Score fields, no mnemonic cheat sheets, no LH/RH commentary badges, and no extra underline blanks unless present in the original).
   - Preserve original title, clefs, noteheads, fingerings (`finger`), left-margin section numbers (`leftLabel`), and final double barlines (`endBarType: "end"`).
2. **Kids, Reference, or Enhanced Editions Strictly On-Demand**:
   - Only generate `--format kids` (`workbook` + `workbook-answers`), `--format clean-reference` (note letter names below each note), or `--format single` **after** the clean score is verified 100% accurate—or only when explicitly requested by the user.

---

## 2. Supported Formats & Layouts

| Format ID | Default? | Layout Characteristics | Use Case |
|:---|:---:|:---|:---|
| **`clean`** | **Yes** | 1:1 faithful A4 vector score (`690px` wide staves), serif title, original clefs/fingerings/margin labels/barlines, zero extra text. | Direct clean restoration of scanned sheet music. |
| **`clean-reference`** | No | Identical 1:1 score plus crisp aligned note letters (`C`–`B`) underneath each notehead and subtle Reference Key badge. | Answer / reading reference without workbook clutter. |
| **`kids`** (`workbook` + `workbook-answers`) | No | 4-page large-print kids workbook (`#1`..`#n` boxes, mnemonics, milestones) & paired answer key (pitch + solfège). | Young beginners, when requested by user. |
| **`single`** / **`single-answers`** | No | Compact 1-page practice worksheet with info bar, RH/LH labels, and underline blanks or blue answer pills. | Daily worksheet exercises, when requested. |
| **`all`** | No | Emits all 6 formats (`clean`, `clean-reference`, `workbook`, `workbook-answers`, `single`, `single-answers`). | Full suite / CI verification. |

---

## 3. Supported Languages & Culture Codes

Built-in dictionaries: `en`, `zh-TW`, `zh-HK`, `zh-CN`, plus BCP 47 auto-negotiation (`en-US`, `en-AU`, `zh-Hant`, `zh-Hans`, `zh-SG`, `zh-MO`) and custom `--locale-file <path>`.

---

## 4. Mandatory End-to-End Verification Loop

**NEVER trust a single blind pass on blurry scans.** Execute this closed loop before presenting final files to the user:

```
Extract & Crop from x=0 ──► Transcribe + Domain Math Check ──► Build Clean Output
        ▲                                                              │
        └────── Loop & Fix JSON until 100% match ◄── Visual 1:1 Compare PDF
                                                                       │
                                                                       ▼
                                             Final PDF Check ─► Tests ─► Cleanup Tmp ─► Report
```

### Step 1: High-Resolution Extraction & Full-Width Crop
Extract raw raster pages from the blurry PDF/photo, deskew tilted scans, and crop stave strips **starting at `x = 0`** (NEVER trim left clefs, margin labels, Note 1, or right end barlines):
```bash
node bin/verify.js --scan sheets/scan.pdf --angle -1.33 --out .verify-tmp
```
Inspect the extracted `stave_X_full.png` strips directly via your image viewer (split into zoomed overlapping horizontal slices if notes are dense).

### Step 2: Transcribe Dataset & Run Mathematical Checks
Author a JSON dataset following `data/schema.json` (prefer the document object schema `{ "title": "...", "stepwise": true, "exercises": [...] }` when restoring a named piece):
- Include `finger`, `leftLabel`, `endBarType`, and `expectedCount` per stave where applicable.
- For VexFlow 5 accuracy, always specify `{ "clef": "bass", ... }` on bass staves.
- Validate schema, counts, pitch ranges, and stepwise continuity (`±1` diatonic interval when `stepwise: true`):
```bash
node bin/verify.js --data data/my-piece.json --stepwise
```
**If any schema error, note-count mismatch, or unexpected interval jump appears, stop and re-check the cropped scan image before continuing.**

### Step 3: Render Clean Restoration & Stacked 1:1 Visual Comparison
Compile the clean sheet **and** a stacked 1:1 comparison PDF (raw scan strip on top, red-numbered VexFlow SVG + note letters below):
```bash
node bin/cli.js --data data/my-piece.json --out dist/my-piece --pdf
node bin/verify.js --data data/my-piece.json --scan sheets/scan.pdf --angle -1.33 --out .verify-tmp --compare
```
Inspect `.verify-tmp/compare_all.pdf` note-by-note from Stave 1 to the last stave.
**Repair Loop**: If even a single notehead position, clef, fingering, margin label, or end barline disagrees with the raw scan strip above it, fix `data/my-piece.json`, regenerate, and re-inspect `compare_all.pdf` until **100% exact**.

### Step 4: Inspect Final Deliverable PDF(s)
Visually inspect every generated file in `dist/my-piece/*.pdf`:
- Confirm zero overlaps between ledger lines, fingerings, note letters, and adjacent staves.
- Confirm generous horizontal spacing across the full page width and crisp single-page A4 fit.

### Step 5: Test, Clean Up Temp Files, and Report
```bash
npm test
node bin/verify.js --clean --out .verify-tmp
```
Ensure zero scratch scripts, temporary crops, or `compare_all.*` files remain in the repository. Only report verified note sequences, counts, test pass tallies, and clickable links to the clean `dist/<slug>/` outputs.

---

## 5. Programmatic API

```javascript
const {
  generateCleanSheetHtml,
  generateWorkbookHtml,
  generateSinglePageHtml,
  verifyNoteDataset,
  renderHtmlToPdf
} = require('music-sheet-enhancer');

const dataset = require('./data/note-step-on-staff.json');
const report = verifyNoteDataset(dataset);
if (!report.valid) throw new Error('Pitch verification failed');

const html = generateCleanSheetHtml({
  exercises: dataset,
  locale: 'en',
  isAnswerKey: false,
  standalone: true
});
renderHtmlToPdf('dist/clean.html', 'dist/clean.pdf');
```
