#!/usr/bin/env node

/**
 * lint.js - Automated Music, Layout (DOM/SVG), Ledger & Code Linter CLI
 */

const fs = require('fs');
const path = require('path');
const {
  lintMusicDataset,
  lintLayoutHtml,
  lintVerificationLedger,
  lintCodebase
} = require('../src/linter');

function printHelp() {
  console.log(`
Music Sheet Enhancer - Automated Linter

USAGE:
  node bin/lint.js [options]

OPTIONS:
  --music [file]       Lint music dataset JSON (single-sheet or tutorial; defaults to all data/*.json)
  --layout <file|dir>  Run headless browser DOM/SVG layout & heading segmentation lint on HTML file(s)
  --ledger <file>      Validate Hop 0-5 verification ledger (.verify-tmp/ledger.json)
  --code               Lint JS syntax, JSON data/locales, and SKILL.md CLI sync
  --all                Run --code and --music across all repo datasets (plus --layout if path given)
  --stepwise           Enforce strict +/-1 stepwise check when linting a single-sheet --music file
  --max-interval <n>   Enforce max adjacent interval [1..n] when linting --music
  --strict-browser     Fail (instead of skip) if no headless browser is available for --layout
  --json               Emit machine-readable JSON report
  -h, --help           Show this help message
`);
}

function parseLintArgs(args) {
  const opts = {
    music: false,
    musicFile: null,
    layout: null,
    ledger: null,
    code: false,
    all: false,
    stepwise: undefined,
    maxInterval: undefined,
    strictBrowser: false,
    json: false
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') {
      printHelp();
      process.exit(0);
    } else if (a === '--music') {
      opts.music = true;
      if (args[i + 1] && !args[i + 1].startsWith('-')) {
        opts.musicFile = path.resolve(args[++i]);
      }
    } else if (a === '--layout' && args[i + 1]) {
      opts.layout = path.resolve(args[++i]);
    } else if (a === '--ledger' && args[i + 1]) {
      opts.ledger = path.resolve(args[++i]);
    } else if (a === '--code') {
      opts.code = true;
    } else if (a === '--all') {
      opts.all = true;
    } else if (a === '--stepwise') {
      opts.stepwise = true;
    } else if (a === '--max-interval' && args[i + 1]) {
      opts.maxInterval = Number(args[++i]);
    } else if (a === '--strict-browser') {
      opts.strictBrowser = true;
    } else if (a === '--json') {
      opts.json = true;
    }
  }

  if (!opts.music && !opts.layout && !opts.ledger && !opts.code) {
    opts.all = true;
  }

  return opts;
}

function run() {
  const opts = parseLintArgs(process.argv.slice(2));
  const rootDir = path.resolve(__dirname, '..');
  const results = { valid: true, sections: {} };

  const runCode = opts.code || opts.all;
  const runMusic = opts.music || opts.all;

  if (runCode) {
    const codeRes = lintCodebase(rootDir);
    results.sections.code = codeRes;
    if (!codeRes.valid) results.valid = false;
  }

  if (runMusic) {
    const files = opts.musicFile
      ? [opts.musicFile]
      : fs.readdirSync(path.join(rootDir, 'data'))
        .filter(f => f.endsWith('.json') && f !== 'schema.json')
        .map(f => path.join(rootDir, 'data', f));

    const musicReports = [];
    for (const f of files) {
      if (!fs.existsSync(f)) {
        musicReports.push({
          file: f,
          valid: false,
          errors: [{ code: 'FILE_NOT_FOUND', location: f, message: `Dataset not found: ${f}` }],
          warnings: [],
          staves: [],
          totalNotes: 0
        });
        results.valid = false;
        continue;
      }
      const data = JSON.parse(fs.readFileSync(f, 'utf8'));
      const rep = lintMusicDataset(data, {
        dataDir: path.dirname(f),
        stepwise: opts.stepwise,
        maxInterval: opts.maxInterval
      });
      musicReports.push({ file: path.relative(rootDir, f) || f, ...rep });
      if (!rep.valid) results.valid = false;
    }
    results.sections.music = musicReports;
  }

  if (opts.layout) {
    const htmlFiles = [];
    if (fs.existsSync(opts.layout) && fs.statSync(opts.layout).isDirectory()) {
      for (const f of fs.readdirSync(opts.layout)) {
        if (f.endsWith('.html') && !f.startsWith('.mse-lint-')) {
          htmlFiles.push(path.join(opts.layout, f));
        }
      }
    } else {
      htmlFiles.push(opts.layout);
    }

    const layoutReports = [];
    for (const hf of htmlFiles) {
      const rep = lintLayoutHtml(hf, { strictBrowser: opts.strictBrowser });
      layoutReports.push({ file: path.relative(rootDir, hf) || hf, ...rep });
      if (!rep.valid) results.valid = false;
    }
    results.sections.layout = layoutReports;
  }

  if (opts.ledger) {
    const ledgerRes = lintVerificationLedger(opts.ledger);
    results.sections.ledger = ledgerRes;
    if (!ledgerRes.valid) results.valid = false;
  }

  if (opts.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    if (results.sections.code) {
      const c = results.sections.code;
      console.log(`[lint:code] ${c.valid ? 'PASS' : 'FAIL'} (${c.checkedFiles} files checked, ${c.errors.length} error(s), ${c.warnings.length} warning(s))`);
      c.errors.forEach(e => console.error(`  ERROR [${e.code}] ${e.location}: ${e.message}`));
      c.warnings.forEach(w => console.warn(`  WARN  [${w.code}] ${w.location}: ${w.message}`));
    }

    if (results.sections.music) {
      for (const m of results.sections.music) {
        console.log(`[lint:music] ${m.valid ? 'PASS' : 'FAIL'} ${m.file} (${m.staves.length} staves, ${m.totalNotes} notes, ${m.errors.length} error(s), ${m.warnings.length} warning(s))`);
        m.errors.forEach(e => console.error(`  ERROR [${e.code}] ${e.location}: ${e.message}`));
        m.warnings.forEach(w => console.warn(`  WARN  [${w.code}] ${w.location}: ${w.message}`));
      }
    }

    if (results.sections.layout) {
      for (const l of results.sections.layout) {
        const tag = l.skipped ? 'SKIP' : (l.valid ? 'PASS' : 'FAIL');
        const m = l.metrics || {};
        console.log(`[lint:layout] ${tag} ${l.file} (pages=${m.pages || 0}, headings=${m.headingsChecked || 0}, svgs=${m.svgsChecked || 0}, ${l.errors.length} error(s), ${l.warnings.length} warning(s))`);
        l.errors.forEach(e => console.error(`  ERROR [${e.code}] ${e.location}: ${e.message}`));
        l.warnings.forEach(w => console.warn(`  WARN  [${w.code}] ${w.location}: ${w.message}`));
      }
    }

    if (results.sections.ledger) {
      const g = results.sections.ledger;
      console.log(`[lint:ledger] ${g.valid ? 'PASS' : 'FAIL'} (staves=${g.summary.stavesPassed || '0/0'}, pages=${g.summary.pagesPassed || '0/0'}, hop1=${g.summary.hop1}, hop4=${g.summary.hop4}, hop5=${g.summary.hop5})`);
      g.errors.forEach(e => console.error(`  ERROR [${e.code}] ${e.location}: ${e.message}`));
      g.warnings.forEach(w => console.warn(`  WARN  [${w.code}] ${w.location}: ${w.message}`));
    }
  }

  if (!results.valid) {
    process.exit(1);
  }
}

if (require.main === module) {
  run();
}

module.exports = { parseLintArgs };
