# Music Sheet Enhancer - Data Schema Guide

This document describes how to structure exercise and clean score datasets for the `music-sheet-enhancer` engine.

---

## Dataset Formats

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

---

### Document Wrapper Fields (Object Form)

| Field | Type | Required | Description |
|:---|:---|:---:|:---|
| `title` | String | No | Sheet header rendered at top in `--format clean` and `--format clean-reference` |
| `subtitle` | String | No | Optional metadata subtitle |
| `stepwise` | Boolean | No | When `true`, `bin/verify.js` asserts every consecutive note step is `±1` diatonic degree |
| `exercises` | Array | Yes | Array of stave exercise objects |

### Stave / Exercise Object Fields

| Field | Type | Required | Description |
|:---|:---|:---:|:---|
| `id` | Integer | Yes | Stave number (`1`, `2`, `3`...) |
| `clef` | String | Yes | `"treble"` or `"bass"` |
| `category` | String | No | `"lines"`, `"spaces"`, or `"mixed"` |
| `title` | String | No | Exercise heading used by `--format workbook` / `kids` |
| `subtitle` | String | No | Exercise subheading used by `--format workbook` / `kids` |
| `finger` | String | No | Starting fingering marking rendered below/above note 1 in `clean` editions |
| `leftLabel` | String | No | Section label rendered in left margin beside the clef in `clean` editions |
| `endBarType` | String | No | `"single"` (default) or `"end"` (thick double final barline) |
| `expectedCount` | Integer | No | Expected note count checked by `bin/verify.js` |
| `notes` | Array | Yes | Non-empty array of note objects |

### Note Object Fields

| Field | Type | Required | Description | Example |
|:---|:---|:---:|:---|:---|
| `key` | String | Yes | Scientific pitch in VexFlow format (`step/octave`) | `"c/4"`, `"f#/5"`, `"bb/3"` |
| `letter` | String | Yes | Note letter name rendered on answer/reference keys | `"C"`, `"F#"`, `"Bb"` |
| `solfege` | String | No | Solfège syllable displayed on `workbook-answers` | `"do"`, `"fa"`, `"si"` |

---

## Pitch Reference Guide

### Treble Clef (高音譜號 / 右手)
- **Lines (bottom to top):** `e/4` (E), `g/4` (G), `b/4` (B), `d/5` (D), `f/5` (F)
- **Spaces (bottom to top):** `f/4` (F), `a/4` (A), `c/5` (C), `e/5` (E)

### Bass Clef (低音譜號 / 左手)
- **Lines (bottom to top):** `g/2` (G), `b/2` (B), `d/3` (D), `f/3` (F), `a/3` (A)
- **Spaces (bottom to top):** `a/2` (A), `c/3` (C), `e/3` (E), `g/3` (G)
