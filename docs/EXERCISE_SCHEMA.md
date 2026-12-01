# Music Sheet Enhancer - Data Schema Guide

This document describes how to structure single-sheet exercise datasets and multi-page tutorial datasets for the `music-sheet-enhancer` engine, `bin/verify.js`, and `bin/lint.js`.

---

## 1. Single-Sheet Dataset Formats (`bin/cli.js`)

`music-sheet-enhancer` accepts **either**:

1. **A Document Wrapper Object** (recommended for faithful clean restorations — preserves document `title` and automated verification flags):

```json
{
  "title": "Note Step On the Staff",
  "stepwise": true,
  "exercises": [
    {
      "id": 1,
      "clef": "treble",
      "category": "mixed",
      "finger": "1",
      "expectedCount": 25,
      "notes": [
        { "key": "c/4", "letter": "C", "solfege": "do" },
        { "key": "d/4", "letter": "D", "solfege": "re" }
      ]
    },
    {
      "id": 7,
      "clef": "bass",
      "leftLabel": "3",
      "endBarType": "end",
      "expectedCount": 24,
      "notes": [
        { "key": "g/2", "letter": "G", "solfege": "sol" }
      ]
    }
  ]
}
```

2. **A Plain Exercises Array** (legacy format used by `data/note-exercises.json`):

```json
[
  {
    "id": 1,
    "clef": "treble",
    "category": "lines",
    "notes": [
      { "key": "e/4", "letter": "E", "solfege": "mi" },
      { "key": "g/4", "letter": "G", "solfege": "sol" }
    ]
  }
]
```

### Document Wrapper Fields (Object Form)

| Field | Type | Required | Description |
|:---|:---|:---:|:---|
| `title` | String | No | Sheet header rendered at top in `--format clean` and `--format clean-reference` |
| `subtitle` | String | No | Optional metadata subtitle |
| `stepwise` | Boolean | No | When `true`, `bin/verify.js` and `bin/lint.js --music` assert every consecutive note step is `±1` diatonic degree |
| `maxInterval` | Integer | No | Optional upper bound on adjacent diatonic step intervals (`[1..n]`, e.g. `2` for 3rds, `3` for 4ths) |
| `exercises` | Array | Yes | Array of stave exercise objects |

### Stave / Exercise Object Fields

| Field | Type | Required | Description |
|:---|:---|:---:|:---|
| `id` | Integer | Yes | Stave number (`1`, `2`, `3`...) |
| `clef` | String | Yes | `"treble"` or `"bass"` |
| `category` | String | No | `"lines"`, `"spaces"`, or `"mixed"` (validated by `bin/lint.js --music`) |
| `title` | String | No | Exercise heading used by `--format workbook` / `kids` |
| `subtitle` | String | No | Exercise subheading used by `--format workbook` / `kids` |
| `finger` | String | No | Starting fingering marking rendered below/above note 1 in `clean` editions |
| `leftLabel` | String | No | Section label rendered in left margin beside the clef in `clean` editions |
| `endBarType` | String | No | `"single"` (default) or `"end"` (thick double final barline) |
| `expectedCount` | Integer | No | Expected note count checked by `bin/verify.js` and `bin/lint.js --music` |
| `notes` | Array | Yes | Non-empty array of note objects |

### Note Object Fields

| Field | Type | Required | Description | Example |
|:---|:---|:---:|:---|:---|
| `key` | String | Yes | Scientific pitch in VexFlow format (`step/octave`) | `"c/4"`, `"f#/5"`, `"bb/3"` |
| `letter` | String | Yes | Note letter name rendered on answer/reference keys (cross-checked against `key` by `bin/lint.js --music`) | `"C"`, `"F#"`, `"Bb"` |
| `solfege` | String | No | Solfège syllable displayed on `workbook-answers` | `"do"`, `"fa"`, `"si"` |

---

## 2. Multi-Page Tutorial Dataset Format (`bin/build-tutorial.js`)

Multi-page mixed-orientation booklets (such as `data/music-sheet-tutorial.json`) use a top-level tutorial wrapper with a `pages` array rendered by `src/tutorial-generator.js` and validated by `bin/lint.js --music` and `bin/verify.js --boundary`:

```json
{
  "title": "Music Sheet Tutorial",
  "slug": "music-sheet-tutorial",
  "pages": [
    {
      "pageNumber": 3,
      "slug": "03-note-name-exercise",
      "orientation": "portrait",
      "type": "whole-note-drills",
      "title": "Note Name Exercise",
      "sourceFile": "note-exercises.json",
      "leftLabels": [null, "2", "3", "4", "5", "6", "7"]
    },
    {
      "pageNumber": 7,
      "slug": "07-note-step-and-skip-3rd",
      "orientation": "portrait",
      "type": "whole-note-drills",
      "title": "Note Step & Skip 3rd",
      "maxInterval": 2,
      "staves": [
        { "clef": "treble", "keys": ["c/4", "d/4", "f/4", "e/4"] }
      ]
    }
  ]
}
```

### Top-Level Tutorial Fields

| Field | Type | Required | Description |
|:---|:---|:---:|:---|
| `title` | String | Yes | Booklet title used in the combined PDF `<title>` and verification reports |
| `slug` | String | No | Output folder/filename slug |
| `pages` | Array | Yes | Ordered array of page objects |

### Common Page Fields

| Field | Type | Required | Description |
|:---|:---|:---:|:---|
| `pageNumber` | Integer | Yes | 1-based page number (used for `p01-s1` stave UIDs in verification ledgers) |
| `slug` | String | Yes | Output filename slug for individual page HTML/PDF files |
| `orientation` | String | Yes | `"portrait"` or `"landscape"` (supports mixed-orientation `@page` rules in combined PDFs) |
| `type` | String | Yes | Renderer template type (see table below) |
| `title` | String | Yes | Page heading |
| `subtitle` | String \| Array | No | Optional subheading line(s) |
| `sourceFile` | String | No | Relative JSON filename (resolved from the tutorial file's directory) to import staves from a single-sheet dataset |
| `leftLabels` | Array | No | Optional per-stave margin label overrides when using `sourceFile` |
| `stepwise` / `maxInterval` | Boolean / Integer | No | Music-theory interval constraints checked by `bin/lint.js --music` |

### Supported Tutorial Page Types

| `type` | Primary Content Fields | Description |
|:---|:---|:---|
| `note-values` | `rows` (`name`, `duration`, `slices`, `shaded`, `beatsText`) | Note duration comparison table with SVG pie fraction diagrams and VexFlow glyphs |
| `note-names` | `staves` (`heading`, `clef`, `notes` with `key` & `word`) | Mnemonic line/space note naming staves |
| `whole-note-drills` | `sourceFile` or `staves` (`clef`, `keys`, optional `finger`, `leftLabel`, `endBarType`, `category`) | Whole-note reading/step/skip drill pages |
| `time-signatures` | `definition`, `simpleTime`, `howItWorks`, `rhythmHeading`, `rhythms` (`timeSig`, `bars`) | Metre explainer + single-line clap-and-count rhythm bars (beat sums checked by `bin/lint.js --music`) |
| `interval-intro` | `sections` | Step, skip, and repeat visual teaching examples with directional arrows |
| `grand-staff-drills` | `timeSig`, `beamGroupSize`, `systems` (`rh`, `lh` bars) | Treble + Bass coupled grand-staff piano drills (RH/LH bar count and beat parity checked by `bin/lint.js --music`) |
| `singing-exercise` | `timeSig`, `systems` | Melodic singing systems with time signatures and barlines |
| `singing-notes` | `staves` | Landscape solfa / singing note drill staves |

---

## 3. Pitch & Staff-Slot Reference Guide

`bin/verify.js --boundary` and `src/verifier.js` (`staffSlotLabel`) map every pitch to an explicit staff-slot coordinate so First-4 / Last-4 boundary checks catch off-by-a-third transposition shifts immediately:

- **Lines (bottom to top):** `L1`, `L2`, `L3`, `L4`, `L5`
- **Spaces (bottom to top):** `S1`, `S2`, `S3`, `S4`
- **Outside the 5 lines:** `Sp-1` / `Led-1` / `Sp-2` / `Led-2` (below) and `Sp+1` / `Led+1` / `Sp+2` / `Led+2` (above)

### Treble Clef (高音譜號 / 右手)
- **Below staff:** `c/4` (`Led-1`), `d/4` (`Sp-1`)
- **Lines (`L1`–`L5`):** `e/4` (E), `g/4` (G), `b/4` (B), `d/5` (D), `f/5` (F)
- **Spaces (`S1`–`S4`):** `f/4` (F), `a/4` (A), `c/5` (C), `e/5` (E)
- **Above staff:** `g/5` (`Sp+1`), `a/5` (`Led+1`)

### Bass Clef (低音譜號 / 左手)
- **Lines (`L1`–`L5`):** `g/2` (G), `b/2` (B), `d/3` (D), `f/3` (F), `a/3` (A)
- **Spaces (`S1`–`S4`):** `a/2` (A), `c/3` (C), `e/3` (E), `g/3` (G)
- **Above staff:** `b/3` (`Sp+1`), `c/4` (`Led+1`)
