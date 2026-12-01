# 🎹 Music Sheet Enhancer

[![CI & Security Audit](https://github.com/klkkeio/music-sheet-enhancer/actions/workflows/ci.yml/badge.svg)](https://github.com/klkkeio/music-sheet-enhancer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Security: 0 Vulnerabilities](https://img.shields.io/badge/Security-0_vulnerabilities-brightgreen.svg)](SECURITY.md)
[![Node.js: >=20.9](https://img.shields.io/badge/node-%3E%3D20.9.0-green.svg)](package.json)
[![Languages](https://img.shields.io/badge/i18n-en%20%7C%20zh--TW%20%7C%20zh--HK%20%7C%20zh--CN-orange.svg)](locales/)

> **Transform blurry photocopies and degraded music sheets into crystal-clear, publication-grade vector workbooks, single-page sheets, and automated answer keys.**  
> 將模糊不清的五線譜影印件、琴譜掃描件轉換為高畫質、超清晰的兒童大字版認音練習本、單頁譜表與對照答案！

---

## 🌟 Highlights & Features

- 🎼 **Faithful 1:1 Clean Restoration First (`clean`)**: Recreates blurry scans into crisp A4 VexFlow vector scores (`690px` wide staves) preserving original titles, fingerings, margin labels, and final double barlines — with **zero extra student headers, blanks, or descriptions**.
- 📚 **Multi-Page Mixed-Orientation Tutorial Renderer (`bin/build-tutorial.js`)**: Renders full multi-page portrait & landscape music tutorials (`src/tutorial-generator.js` + `data/music-sheet-tutorial.json`) covering note values, note names, whole-note drills, time signatures & rhythm clapping, step/skip interval intros, grand-staff finger drills, and singing/solfa exercises into individual PDFs plus a combined booklet PDF.
- 🔤 **Clean Reference Key (`clean-reference`)**: Adds crystal-clear blue note letter names below each notehead when a reading reference is requested.
- 👶 **On-Demand Kids Large-Print Workbook (`kids` / `workbook`)**: 4-page spacious layout featuring oversized staves (`135px`), `#1`..`#n` numbered answer boxes, mnemonic cards, and motivational milestone footers — generated only when requested.
- 📄 **Single-Page Worksheet (`single` / `single-answers`)**: Compact 1-page practice worksheet restoring 7 staves with underline blanks or answer pills.
- ✅ **5-Hop Closed Verification Loop (`bin/verify.js`)**: Multi-page high-DPI PDF rasterisation (native `pdftoppm` + Windows WSL fallback), full-width (`x = 0`) + Head-4/Tail-4 boundary zoom crops, Hop 2 Quick Boundary Audit (`boundary_audit.pdf` with explicit staff-slot codes), vertical ink-centroid transposition checks, stacked 1:1 raw-vs-VexFlow comparisons, and a machine-checked `.verify-tmp/ledger.json`.
- 🔎 **Automated Music & Layout Linter (`bin/lint.js` / `npm run lint`)**: Music-theory lint (schema, counts, `stepwise`/`maxInterval`, `lines`/`spaces`, rhythm beat sums, grand-staff parity, 5-finger transposition anchor warnings), headless Edge/Chrome DOM/SVG layout lint (heading segmentation Gestalt proximity ratio, SVG overlap/collision detection, arrowhead markers, A4 overflow), ledger gate, and code/doc sync lint.
- 🌐 **Multi-Lingual & Extensible (i18n)**: `en`, `zh-TW`, `zh-HK`, `zh-CN` + BCP 47 negotiation & custom dictionaries (`--locale-file`).
- ⚡ **Offline & Standalone**: Emits 100% self-contained HTML files (embedded VexFlow) and direct A4 PDFs via Edge / Chrome / Chromium.
- 🤖 **Universal AI Agent Plugin & Skill**: Ships root `plugin.json` (Antigravity), `.claude-plugin/plugin.json` (Claude Code), and [`skills/music-sheet-enhancer/SKILL.md`](skills/music-sheet-enhancer/SKILL.md) with the verified 5-Hop self-checking loop for Antigravity, Claude Code, Kiro, Cursor, Copilot, and Codex.
- 🛡️ **Security Hardened**: HTML sanitization, strict note pitch grammar validation, `<script>` safe JSON escaping, zero-shell `spawnSync` argv execution, and zero high-severity vulnerabilities.

---

## 🖼️ Previews

| Kids Large-Print Workbook (Page 1) | Single-Page Restored Sheet |
|:---:|:---:|
| ![Kids Large Workbook](docs/images/preview_kids_workbook.png) | ![Single Page Sheet](docs/images/preview_single_page.png) |

| Kids Answer Key (Page 1) | Single-Page Answer Key |
|:---:|:---:|
| ![Kids Answer Key](docs/images/preview_kids_answers.png) | ![Single Page Answers](docs/images/preview_single_page_answers.png) |

---

## 🚀 Quick Start

### 1. Installation

```bash
git clone https://github.com/klkkeio/music-sheet-enhancer.git
cd music-sheet-enhancer
npm install
```

### 2. Command-Line Usage (CLI)

```bash
# Default: Faithful 1:1 clean restoration (no extra descriptions)
node bin/cli.js --data data/note-step-on-staff.json --out dist/note-step-on-the-staff --pdf

# Optional Reference Key with note letters underneath
node bin/cli.js --format clean-reference --data data/note-step-on-staff.json --out dist/note-step-on-the-staff --pdf

# Kids Large-Print Workbook & Answer Key (when explicitly requested)
node bin/cli.js --format kids --lang zh-HK --pdf

# 5-Hop Verification Loop: ingest scan, run Hop 1 music lint, Hop 2 First-4/Last-4 boundary audit, Hop 3 compare, Hop 4 layout lint
node bin/verify.js --scan sheets/scan.pdf --dpi 240 --angle -1.33 --data data/note-step-on-staff.json --init-ledger --boundary --compare --out .verify-tmp
node bin/lint.js --music data/note-step-on-staff.json --stepwise
node bin/lint.js --layout dist/note-step-on-the-staff/
node bin/verify.js --clean --out .verify-tmp

# Run full code + music lint suite
npm run lint

# Generate all formats in Traditional Chinese (Taiwan) with PDFs
node bin/cli.js --format all --lang zh-TW --pdf

# Build all 14 individual tutorial pages + combined mixed-orientation booklet PDF
node bin/build-tutorial.js
```

### 3. CLI Options Reference

#### Main Generator (`bin/cli.js`)

| Flag | Description | Default |
|:---|:---|:---|
| `-f, --format <type>` | `clean`, `clean-reference`, `kids`, `workbook`, `workbook-answers`, `single`, `single-answers`, `all` | `clean` |
| `-l, --lang <code>` | Culture / language code (`en`, `zh-TW`, `zh-HK`, `zh-CN`, `en-US`, etc.) | `en` |
| `-d, --data <file>` | Path to exercises JSON dataset | `data/note-exercises.json` |
| `-o, --out <dir>` | Destination directory | `dist` |
| `-t, --title <text>` | Sheet title override for `clean` / `clean-reference` | dataset or locale |
| `--pdf` | Compile directly to PDF via headless browser (Edge / Chrome) | `false` |
| `--no-html` | Delete HTML files after PDF generation | `false` |
| `--standalone` | Embed VexFlow inline for 100% self-contained offline HTML | `true` |
| `--locale-file <file>` | Path to a custom locale dictionary JSON file | `null` |
| `-h, --help` | Display help guide | |
| `-v, --version` | Display version | |

#### 5-Hop Verification Runner (`bin/verify.js`)

| Flag | Description | Default |
|:---|:---|:---|
| `-d, --data <file>` | Single-sheet or multi-page tutorial JSON dataset to validate | `null` |
| `-s, --scan <pdf\|img>` | Source scanned PDF (single/multi-page) or image to deskew & crop from `x=0` | `null` |
| `-o, --out <dir>` | Temporary verification output directory | `.verify-tmp` |
| `--dpi <num>` | Rasterisation DPI for PDF scans | `240` |
| `--pages <from>-<to>` | 1-based page range for multi-page PDFs (e.g. `5-8` or `7`) | all pages |
| `--angle <deg>` | Deskew rotation in degrees | `0` |
| `--stepwise` | Enforce strict `±1` diatonic stepwise adjacent intervals | dataset flag |
| `--max-interval <n>` | Enforce adjacent intervals in `[1..n]` (e.g. `2` for 3rds, `3` for 4ths) | `null` |
| `--boundary` | Generate Hop 2 Quick Boundary Audit (`boundary_audit.html/.pdf`) | `false` |
| `--compare` | Generate Hop 3 1:1 stacked `compare_all.html/.pdf` | `false` |
| `--init-ledger` | Create or reset `.verify-tmp/ledger.json` for the dataset | `false` |
| `--mark-hop <hop>` | Update ledger hop status (`hop0_ingest`..`hop5_evaluator`) | `null` |
| `--target <uid>` | Optional stave/page target for `--mark-hop` (e.g. `p05-s7` or `p05`) | `null` |
| `--status <PASS\|FAIL>` | Status value for `--mark-hop` | `null` |
| `--reason <text>` | Optional failure reason or notes for `--mark-hop` | `null` |
| `--no-pdf` | Skip compiling comparison/boundary HTML to PDF | `false` |
| `--clean` | Delete the temporary verification directory (`--out`) | `false` |

#### Automated Linter (`bin/lint.js`)

| Flag | Description | Default |
|:---|:---|:---|
| `--music [file]` | Lint music dataset JSON (single-sheet or tutorial; defaults to all `data/*.json`) | off |
| `--layout <file\|dir>` | Run headless browser DOM/SVG layout & heading segmentation lint on HTML file(s) | `null` |
| `--ledger <file>` | Validate Hop 0–5 verification ledger (`.verify-tmp/ledger.json`) | `null` |
| `--code` | Lint JS syntax, JSON data/locales/manifests, and `SKILL.md` CLI sync | off |
| `--all` | Run `--code` and `--music` across all repo datasets (default if no flags passed) | on if empty |
| `--stepwise` | Enforce strict `±1` stepwise check when linting a single-sheet `--music` file | dataset flag |
| `--max-interval <n>` | Enforce max adjacent interval `[1..n]` when linting `--music` | `null` |
| `--strict-browser` | Fail instead of skipping if no headless browser is available for `--layout` | `false` |
| `--json` | Emit machine-readable JSON report | `false` |

---

## 📦 Programmatic API

You can use `music-sheet-enhancer` as a library in your own Node.js applications:

```javascript
const fs = require('fs');
const {
  // HTML generation (Clean, Kids Workbook, Single Page)
  generateCleanSheetHtml,
  generateWorkbookHtml,
  generateSinglePageHtml,

  // 5-Hop Verification & Automated Linting
  verifyNoteDataset,
  staffSlotLabel,
  extractBoundaryAnchors,
  buildBoundaryAuditSheet,
  lintMusicDataset,
  lintLayoutHtml,
  lintVerificationLedger,

  // PDF rendering & i18n
  renderHtmlToPdf,
  createTranslator,
  registerLocale
} = require('music-sheet-enhancer');

const dataset = require('./data/note-step-on-staff.json');

// 1. Validate music-theory constraints (schema, counts, stepwise/intervals, transposition anchors)
const musicLint = lintMusicDataset(dataset);
if (!musicLint.valid) throw new Error('Music-theory lint failed');

// 2. Generate faithful 1:1 clean score HTML (or Kids Workbook / Single Page)
const cleanHtml = generateCleanSheetHtml({
  exercises: dataset,
  locale: 'en',
  isAnswerKey: false,
  standalone: true
});
fs.writeFileSync('output.html', cleanHtml, 'utf8');

// 3. Run headless DOM/SVG layout lint & compile directly to PDF
const layoutLint = lintLayoutHtml('output.html');
if (!layoutLint.valid) throw new Error('Layout lint failed');
renderHtmlToPdf('output.html', 'output.pdf');
```

For multi-page mixed-orientation tutorials (`data/music-sheet-tutorial.json`), use `src/tutorial-generator.js`:

```javascript
const { resolvePageData, generateTutorialHtml } = require('music-sheet-enhancer/src/tutorial-generator');
```

---

## 🌐 Internationalization (i18n) & Adding Languages

### Built-in Languages
- `en` (English)
- `zh-TW` (繁體中文 - 台灣)
- `zh-HK` (繁體中文 - 香港)
- `zh-CN` (简体中文)

### Culture Auto-Negotiation
The resolver handles standard BCP 47 culture tags with automatic fallback:
- `en-US`, `en-GB`, `en-AU`, `en-CA` $\rightarrow$ `en`
- `zh-Hant`, `zh-Hant-TW` $\rightarrow$ `zh-TW`
- `zh-Hant-HK`, `zh-MO` $\rightarrow$ `zh-HK`
- `zh-Hans`, `zh-Hans-CN`, `zh-SG` $\rightarrow$ `zh-CN`

### Extending to New Languages
To add a new language (e.g. Japanese, Spanish, German):
1. Copy `locales/en.json` to your own JSON file (e.g. `ja.json`).
2. Translate the values.
3. Pass it via the CLI:
   ```bash
   node bin/cli.js --lang ja --locale-file ./ja.json --pdf
   ```
   Or register it programmatically:
   ```javascript
   const { registerLocale } = require('music-sheet-enhancer');
   registerLocale('ja', require('./ja.json'));
   ```

---

## 📁 Repository Structure

```
music-sheet-enhancer/
├── .claude-plugin/
│   └── plugin.json              # Claude Code plugin manifest
├── .github/
│   └── workflows/ci.yml         # Automated multi-OS tests, lint & security audit
├── bin/
│   ├── build-tutorial.js        # Builds 14 individual tutorial PDFs + combined mixed-orientation booklet
│   ├── cli.js                   # Command-line interface (clean default + workbook/single formats)
│   ├── lint.js                  # Automated music-theory, DOM/SVG layout, ledger & code linter
│   └── verify.js                # 5-Hop verification runner (multi-page scan crop, boundary audit, 1:1 compare, ledger)
├── data/
│   ├── music-sheet-tutorial.json# Verified 14-page mixed-orientation tutorial dataset (76 staves, 1,450 notes)
│   ├── note-exercises.json      # 7 transcribed exercises (132 whole notes)
│   ├── note-step-on-staff.json  # Verified "Note Step On the Staff" dataset (7 staves, 173 notes)
│   └── schema.json              # JSON Schema for exercises & clean sheet metadata
├── docs/
│   ├── images/                  # Visual previews for documentation
│   └── EXERCISE_SCHEMA.md       # Guide for authoring single-sheet & multi-page tutorial datasets
├── examples/                    # Ready-to-print sample PDFs
│   ├── Note_Name_Exercise_Kids_Large.pdf
│   ├── Note_Name_Exercise_Answer_Key.pdf
│   ├── Note_Name_Exercise_Single_Page.pdf
│   └── Note_Name_Exercise_Single_Page_Answers.pdf
├── locales/
│   ├── en.json                  # English dictionary
│   ├── zh-CN.json               # Simplified Chinese dictionary
│   ├── zh-HK.json               # Traditional Chinese (Hong Kong) dictionary
│   └── zh-TW.json               # Traditional Chinese (Taiwan) dictionary
├── skills/
│   └── music-sheet-enhancer/
│       └── SKILL.md             # Universal Agent Skill with mandatory 5-Hop self-verification loop
├── src/
│   ├── index.js                 # Library exports
│   ├── generator.js             # HTML & SVG generation engine (Clean, Workbook, Single Page)
│   ├── i18n.js                  # Multi-lingual & culture resolution engine
│   ├── linter.js                # Music-theory, headless DOM/SVG layout, ledger & codebase linter
│   ├── pdf-renderer.js          # Headless browser PDF compiler
│   ├── tutorial-generator.js    # Multi-page mixed-orientation tutorial HTML/VexFlow renderer
│   ├── validator.js             # Schema validation & XSS sanitization
│   └── verifier.js              # 5-Hop verification, staff-slot mapping, boundary audit & centroid shift engine
├── tests/                       # Automated test suite (Node built-in test runner)
│   ├── cli.test.js
│   ├── generator.test.js
│   ├── i18n.test.js
│   ├── linter.test.js
│   ├── security.test.js
│   ├── validator.test.js
│   └── verifier.test.js
├── LICENSE                      # MIT License
├── package.json
├── plugin.json                  # Google Antigravity plugin manifest
├── README.md                    # Project documentation
└── SECURITY.md                  # Security policy & vulnerability reporting
```

---

## 🤖 Using AI Agents (Workflow, Self-Verification Loop & Installation)

### Skill vs. Legacy Workflows (Google Antigravity)
In Google Antigravity, standalone `.agents/workflows/*.md` files are deprecated—modern **Agent Skills** (`skills/<name>/SKILL.md`) replace them by providing **slash commands (`/music-sheet-enhancer`)**, **automatic intent discovery**, and **bundled verification & linting scripts (`bin/verify.js`, `bin/lint.js`, `src/verifier.js`, `src/linter.js`)** in one unit.

### Installing as an AI Agent Plugin or Skill
- **Google Antigravity (Plugin):** This repository ships a native root `plugin.json`. Link or copy the cloned folder into `~/.gemini/config/plugins/music-sheet-enhancer/` (or register it in `~/.gemini/config/plugins.json`), run `npm ci` once in the plugin folder, and toggle it on/off in Antigravity Customizations. Validate locally with `agy plugin validate . --strict`.
- **Anthropic Claude Code (Plugin):** Load directly with `claude --plugin-dir /path/to/music-sheet-enhancer` (uses `.claude-plugin/plugin.json`).
- **Run directly inside this repository:** Antigravity and other assistants discover `skills/music-sheet-enhancer/SKILL.md` automatically when this repository is open after running `npm install`.
- **Global install (via `agents-treasure` companion `sources.json`):** `agents-treasure`'s `scripts/install-agents.ps1` automatically links `music-sheet-enhancer` as a plugin in Antigravity and as a skill across Claude Code, Kiro, Copilot, Codex, and `~/.agents`, and runs `npm ci`.

### How to Ask an AI Agent to Run the Full 5-Hop Loop
To prevent note-reading hallucinations and off-by-a-third stave shifts on blurry scans, instruct the AI Agent to execute the **Two-Stage Delivery + 5-Hop Closed Verification Loop** below:

1. **Hop 0 — Multi-Page High-DPI Ingest (`x = 0` + Head4/Tail4 Crops)**: Rasterise every page at `>= 240 DPI`, deskew, crop full-width staves + `head4`/`tail4` zoom crops, and initialize `.verify-tmp/ledger.json` (`node bin/verify.js --scan ... --init-ledger`).
2. **Hop 1 — Music-Theory Lint**: Transcribe to JSON and run `node bin/lint.js --music <data.json> [--stepwise | --max-interval N]` to validate schema, counts, lines/spaces, intervals, beat sums, and 5-finger transposition warnings.
3. **Hop 2 — Quick Boundary Gate (First 4 & Last 4 Notes)**: Run `node bin/verify.js --data <data.json> --boundary` and inspect `boundary_audit.pdf` using explicit staff-slot codes (`L1–L5`, `S1–S4`) on **every stave** (including reused data). If any of the first 4 or last 4 notes disagrees, re-read the entire stave and loop back to Hop 1.
4. **Hop 3 — Full 1:1 Note, Stem/Beam & Barline Audit**: Generate `--format clean` first + stacked `compare_all.pdf` (`--compare`), verify every middle note, stem/beam direction, double barline, fingering, and arrow annotation.
5. **Hop 4 & Hop 5 — DOM/SVG Layout Lint + Pianist Evaluator + Cleanup**: Run `node bin/lint.js --layout dist/<slug>/` (enforcing heading segmentation proximity ratio, zero SVG overlaps, arrowheads, and A4 fit), dispatch an independent Pianist Evaluator subagent on multi-page/dense scores, verify `node bin/lint.js --ledger .verify-tmp/ledger.json`, `npm run lint`, and `npm test`, then clean up (`node bin/verify.js --clean`).

#### Ready-to-Copy Prompt (English)
```text
Use /music-sheet-enhancer on @path/to/blurry_sheet.pdf and output to dist/<sheet-slug>.
Strictly follow the Two-Stage & 5-Hop Verification Loop:
1. First produce ONLY the faithful 1:1 clean edition (--format clean) with zero extra descriptions, student headers, or worksheet blanks. Only generate kids or reference editions if I explicitly ask.
2. Enforced 5-Hop Loop (tracked in .verify-tmp/ledger.json):
   - Hop 0: Rasterise at >= 240 DPI and crop x=0 full strips + Head4/Tail4 zoom crops (`bin/verify.js --scan ... --init-ledger`).
   - Hop 1: Transcribe to JSON and pass `node bin/lint.js --music ...` (schema, counts, intervals, beat sums).
   - Hop 2: Quick Boundary Gate (`--boundary` -> `boundary_audit.pdf`): verify Clef, First 4 notes, Last 4 notes (with staff-slot codes L1-L5/S1-S4), and End Barline on every stave; if any fails, re-read the whole stave and loop back to Hop 1.
   - Hop 3: Full 1:1 stacked audit (`--compare`) covering middle notes, stems/beams, double barlines, fingerings, and arrows.
   - Hop 4: Pass headless DOM/SVG layout lint (`node bin/lint.js --layout dist/<sheet-slug>/`) for heading segmentation spacing, zero collisions, and A4 fit.
   - Hop 5: Independent Pianist Evaluator sign-off (multi-page/dense sheets) + `node bin/lint.js --ledger .verify-tmp/ledger.json`.
3. Final Check & Cleanup: Run `npm run lint` and `npm test`, delete temporary files (`node bin/verify.js --clean`), and report only verified counts, lint/test results, and file paths.
```

#### 直接複製用 Prompt 範本（繁體中文 / 廣東話）
```text
請用 /music-sheet-enhancer 幫我將 @[掃描檔案路徑] 清晰化，輸出到 dist/<資料夾名稱>，並嚴格執行「先純淨原譜 → 5-Hop 閉環驗證修復 → 自動 Lint → 清理 → 匯報」流程：

1. 輸出要求：第一步只產生最忠於原譜嘅「純淨 1:1 還原版」（--format clean），唔好加姓名/分數欄、口訣提示或額外解說；只有當我明確要求時，先額外做兒童版（kids）或音名參考版（clean-reference）。
2. 5-Hop 自檢修復迴圈（記錄喺 `.verify-tmp/ledger.json`）：
   - Hop 0（高解析裁圖）：以 >= 240 DPI 擷取每一頁並從 x=0 裁切全闊行圖 + 開頭 4 粒音／結尾 4 粒音放大圖（`bin/verify.js --scan ... --init-ledger`）。
   - Hop 1（樂理 Lint）：轉成 JSON 後通過 `node bin/lint.js --music ...`（檢查 Schema、音數、級進／音程上限、拍數總和）。
   - Hop 2（首尾 4 音快速閘門）：產生 `boundary_audit.pdf`（`--boundary`），逐行核對譜號、開頭 4 粒音、結尾 4 粒音（標明線/間座標 L1-L5/S1-S4）同終止線；只要有 1 粒唔啱，必須重讀整行再由 Hop 1 循環修復。
   - Hop 3（全行 1:1 細查）：對比 `compare_all.pdf`（`--compare`）檢查中間音符、符幹／符尾方向、雙小節線、指法同箭嘴標記。
   - Hop 4（版面排版 Lint）：執行 `node bin/lint.js --layout dist/<資料夾名稱>/`，確保標題上方留白足夠（清晰分段）、零重疊及 A4 滿版無截斷。
   - Hop 5（獨立鋼琴審核）：多頁或密集樂譜由獨立 Pianist Evaluator 子代理覆核，並通過 `node bin/lint.js --ledger .verify-tmp/ledger.json`。
3. 終檢、清場與匯報：執行 `npm run lint` 同 `npm test` 全部通過後清除暫存檔（`node bin/verify.js --clean`），最後只列出實際驗證過嘅音數、Lint／測試結果同成品路徑。
```

---

## 🧪 Testing, Linting & Security

Run automated linting, unit/integration tests, and security audits:

```bash
# Run code & music-theory linters across the repository
npm run lint

# Run targeted linters
npm run lint:code
npm run lint:music
node bin/lint.js --layout dist/<slug>/
npm run lint:ledger

# Run full automated test suite (Node built-in test runner)
npm test

# Run dependency vulnerability audit
npm run audit
```

---

## 📄 License

[MIT License](LICENSE) © 2026 klkkeio
