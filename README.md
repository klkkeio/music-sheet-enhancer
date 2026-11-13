# 🎹 Music Sheet Enhancer

[![CI & Security Audit](https://github.com/klkkeio/music-sheet-enhancer/actions/workflows/ci.yml/badge.svg)](https://github.com/klkkeio/music-sheet-enhancer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Security: 0 Vulnerabilities](https://img.shields.io/badge/Security-0_vulnerabilities-brightgreen.svg)](SECURITY.md)
[![Node.js: >=18](https://img.shields.io/badge/node-%3E%3D18.0.0-green.svg)](package.json)
[![Languages](https://img.shields.io/badge/i18n-en%20%7C%20zh--TW%20%7C%20zh--HK%20%7C%20zh--CN-orange.svg)](locales/)

> **Transform blurry photocopies and degraded music sheets into crystal-clear, publication-grade vector workbooks, single-page sheets, and automated answer keys.**  
> 將模糊不清的五線譜影印件、琴譜掃描件轉換為高畫質、超清晰的兒童大字版認音練習本、單頁譜表與對照答案！

---

## 🌟 Highlights & Features

- 🎼 **Faithful 1:1 Clean Restoration First (`clean`)**: Recreates blurry scans into crisp A4 VexFlow vector scores (`690px` wide staves) preserving original titles, fingerings, margin labels, and final double barlines — with **zero extra student headers, blanks, or descriptions**.
- 🔤 **Clean Reference Key (`clean-reference`)**: Adds crystal-clear blue note letter names below each notehead when a reading reference is requested.
- 👶 **On-Demand Kids Large-Print Workbook (`kids` / `workbook`)**: 4-page spacious layout featuring oversized staves (`135px`), `#1`..`#n` numbered answer boxes, mnemonic cards, and motivational milestone footers — generated only when requested.
- 📄 **Single-Page Worksheet (`single` / `single-answers`)**: Compact 1-page practice worksheet restoring 7 staves with underline blanks or answer pills.
- ✅ **Closed Verification Loop (`bin/verify.js`)**: Automated full-width (`x = 0`) scan extraction/deskewing, schema/count/stepwise (`±1`) mathematical checks, and stacked 1:1 raw-scan vs VexFlow comparison PDFs.
- 🌐 **Multi-Lingual & Extensible (i18n)**: `en`, `zh-TW`, `zh-HK`, `zh-CN` + BCP 47 negotiation & custom dictionaries (`--locale-file`).
- ⚡ **Offline & Standalone**: Emits 100% self-contained HTML files (embedded VexFlow) and direct A4 PDFs via Edge / Chrome / Chromium.
- 🤖 **Universal AI Agent Skill**: Includes [`skills/music-sheet-enhancer/SKILL.md`](skills/music-sheet-enhancer/SKILL.md) with the verified multi-stage self-checking loop for Antigravity, Claude Code, Kiro, Cursor, Copilot, and Codex.
- 🛡️ **Security Hardened**: HTML sanitization, strict note pitch grammar validation, `<script>` safe JSON escaping, and zero high-severity vulnerabilities.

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

# Verify dataset, stepwise intervals, and 1:1 scan comparison PDF
node bin/verify.js --data data/note-step-on-staff.json --scan sheets/scan.pdf --angle -1.33 --stepwise --compare --out .verify-tmp
node bin/verify.js --clean --out .verify-tmp

# Generate all formats in Traditional Chinese (Taiwan) with PDFs
node bin/cli.js --format all --lang zh-TW --pdf
```

### 3. CLI Options Reference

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

---

## 📦 Programmatic API

You can use `music-sheet-enhancer` as a library in your own Node.js applications:

```javascript
const {
  generateWorkbookHtml,
  generateSinglePageHtml,
  renderHtmlToPdf,
  createTranslator,
  registerLocale
} = require('music-sheet-enhancer');

const exercises = require('./data/note-exercises.json');

// 1. Generate Kids Workbook HTML
const workbookHtml = generateWorkbookHtml({
  exercises,
  locale: 'zh-TW',
  isAnswerKey: false,
  standalone: true
});

// 2. Generate Answer Key HTML
const answerKeyHtml = generateWorkbookHtml({
  exercises,
  locale: 'zh-TW',
  isAnswerKey: true,
  standalone: true
});

// 3. Compile directly to PDF
const fs = require('fs');
fs.writeFileSync('output.html', workbookHtml);
renderHtmlToPdf('output.html', 'output.pdf');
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
├── .github/
│   └── workflows/ci.yml       # Automated multi-OS tests & security audit
├── bin/
│   ├── cli.js                 # Command-line interface (clean default + workbook/single formats)
│   └── verify.js              # Verification runner (scan crop, stepwise check, 1:1 compare PDF)
├── data/
│   ├── note-exercises.json    # 7 transcribed exercises (131 whole notes)
│   ├── note-step-on-staff.json# Verified "Note Step On the Staff" dataset (173 notes)
│   └── schema.json            # JSON Schema for exercises & clean sheet metadata
├── docs/
│   ├── images/                # Visual previews for documentation
│   └── EXERCISE_SCHEMA.md     # Guide for authoring custom exercise files
├── examples/                  # Ready-to-print sample PDFs
│   ├── Note_Name_Exercise_Kids_Large.pdf
│   ├── Note_Name_Exercise_Answer_Key.pdf
│   ├── Note_Name_Exercise_Single_Page.pdf
│   └── Note_Name_Exercise_Single_Page_Answers.pdf
├── locales/
│   ├── en.json                # English dictionary
│   ├── zh-CN.json             # Simplified Chinese dictionary
│   ├── zh-HK.json             # Traditional Chinese (Hong Kong) dictionary
│   └── zh-TW.json             # Traditional Chinese (Taiwan) dictionary
├── skills/
│   └── music-sheet-enhancer/
│       └── SKILL.md           # Universal Agent Skill with mandatory self-verification loop
├── src/
│   ├── index.js               # Library exports
│   ├── generator.js           # HTML & SVG generation engine (Clean, Workbook, Single Page)
│   ├── i18n.js                # Multi-lingual & culture resolution engine
│   ├── pdf-renderer.js        # Headless browser PDF compiler
│   ├── validator.js           # Schema validation & XSS sanitization
│   └── verifier.js            # Stepwise math check, scan extraction & visual comparison engine
├── tests/                     # Automated test suite (Node built-in test runner)
│   ├── cli.test.js
│   ├── generator.test.js
│   ├── i18n.test.js
│   ├── security.test.js
│   ├── validator.test.js
│   └── verifier.test.js
├── LICENSE                    # MIT License
├── package.json
├── README.md                  # Project documentation
└── SECURITY.md                # Security policy & vulnerability reporting
```

---

## 🧪 Testing & Security

Run automated unit, integration, and security tests:

```bash
# Run test suite
npm test

# Run dependency vulnerability audit
npm run audit
```

---

## 📄 License

[MIT License](LICENSE) © 2026 klkkeio
