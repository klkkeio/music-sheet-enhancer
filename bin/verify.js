#!/usr/bin/env node

/**
 * verify.js - 5-Hop Verification Loop Runner for Music Sheet Enhancer
 * Supports:
 *   - Hop 0: Multi-page high-DPI PDF rasterisation + deskewing + x=0 full-width & Head4/Tail4 boundary crops
 *   - Hop 1: Schema, note counts, pitch ranges, staff-slot anchors, stepwise (±1) & maxInterval checks
 *   - Hop 2: Quick Boundary Audit Sheet (boundary_audit.pdf — First 4 & Last 4 notes + Staff-Slot codes)
 *   - Hop 3: 1:1 stacked comparison sheet (compare_all.pdf — raw scan top vs numbered VexFlow bottom)
 *   - Ledger: Machine-checked Hop 0-5 ledger (.verify-tmp/ledger.json) + temp cleanup
 */

const fs = require('fs');
const path = require('path');
const {
  verifyNoteDataset,
  normalizeDatasetStaves,
  rasterizePdfPages,
  cropAndGridScanImage,
  buildBoundaryAuditSheet,
  buildComparisonSheet,
  initVerificationLedger,
  updateVerificationLedger,
  cleanupTempDir
} = require('../src/verifier');

function printHelp() {
  console.log(`
Music Sheet Enhancer - 5-Hop Verification Runner

USAGE:
  node bin/verify.js [options]

OPTIONS:
  -d, --data <file>        Exercises or multi-page tutorial JSON dataset to validate
  -s, --scan <pdf|img>     Source scanned PDF (single or multi-page) or image to deskew & crop from x=0
  -o, --out <dir>          Temporary verification directory (default: ".verify-tmp")
  --dpi <num>              Rasterisation DPI for PDF scans (default: 240)
  --pages <from>-<to>      Optional 1-based page range for multi-page PDFs (e.g. "5-8" or "7")
  --angle <deg>            Deskew rotation in degrees (default: 0)
  --stepwise               Enforce strict +/-1 diatonic stepwise adjacent intervals
  --max-interval <n>       Enforce adjacent intervals in [1..n] (e.g. 2 for 3rds, 3 for 4ths)
  --boundary               Generate Hop 2 Quick Boundary Audit (First 4 & Last 4 notes + staff slots)
  --compare                Generate Hop 3 1:1 stacked compare_all.html/.pdf in --out
  --init-ledger            Create/reset .verify-tmp/ledger.json for the dataset
  --mark-hop <hop>         Update ledger hop status (hop0_ingest..hop5_evaluator)
  --target <uid>           Optional stave/page target for --mark-hop (e.g. p05-s7 or p05)
  --status <PASS|FAIL>     Status for --mark-hop
  --reason <text>          Optional failure reason or notes for --mark-hop
  --no-pdf                 Skip compiling comparison/boundary HTML to PDF
  --clean                  Delete the temporary verification directory (--out)
  -h, --help               Show this help message
`);
}

function parsePageRange(raw) {
  if (!raw) return {};
  const str = String(raw).trim();
  const m = /^(\d+)(?:-(\d+))?$/.exec(str);
  if (!m) return {};
  const firstPage = Number(m[1]);
  const lastPage = m[2] ? Number(m[2]) : firstPage;
  return { firstPage, lastPage };
}

function parseVerifyArgs(args) {
  const opts = {
    data: null,
    scan: null,
    out: path.resolve(process.cwd(), '.verify-tmp'),
    dpi: 240,
    firstPage: undefined,
    lastPage: undefined,
    angle: 0,
    stepwise: undefined,
    maxInterval: undefined,
    boundary: false,
    compare: false,
    initLedger: false,
    markHop: null,
    target: null,
    status: null,
    reason: undefined,
    compilePdf: true,
    clean: false
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') {
      printHelp();
      process.exit(0);
    } else if ((a === '-d' || a === '--data') && args[i + 1]) {
      opts.data = path.resolve(args[++i]);
    } else if ((a === '-s' || a === '--scan') && args[i + 1]) {
      opts.scan = path.resolve(args[++i]);
    } else if ((a === '-o' || a === '--out') && args[i + 1]) {
      opts.out = path.resolve(args[++i]);
    } else if (a === '--dpi' && args[i + 1]) {
      opts.dpi = Number(args[++i]) || 240;
    } else if (a === '--pages' && args[i + 1]) {
      const range = parsePageRange(args[++i]);
      opts.firstPage = range.firstPage;
      opts.lastPage = range.lastPage;
    } else if (a === '--angle' && args[i + 1]) {
      opts.angle = Number(args[++i]) || 0;
    } else if (a === '--stepwise') {
      opts.stepwise = true;
    } else if (a === '--max-interval' && args[i + 1]) {
      opts.maxInterval = Number(args[++i]);
    } else if (a === '--boundary') {
      opts.boundary = true;
    } else if (a === '--compare') {
      opts.compare = true;
    } else if (a === '--init-ledger') {
      opts.initLedger = true;
    } else if (a === '--mark-hop' && args[i + 1]) {
      opts.markHop = args[++i];
    } else if (a === '--target' && args[i + 1]) {
      opts.target = args[++i];
    } else if (a === '--status' && args[i + 1]) {
      opts.status = args[++i];
    } else if (a === '--reason' && args[i + 1]) {
      opts.reason = args[++i];
    } else if (a === '--no-pdf') {
      opts.compilePdf = false;
    } else if (a === '--clean') {
      opts.clean = true;
    }
  }

  return opts;
}

async function run() {
  const opts = parseVerifyArgs(process.argv.slice(2));
  const ledgerPath = path.join(opts.out, 'ledger.json');

  if (opts.clean && !opts.data && !opts.scan && !opts.markHop) {
    cleanupTempDir(opts.out);
    console.log(`Cleaned temporary directory: ${opts.out}`);
    return;
  }

  if (opts.markHop) {
    if (!opts.status) {
      console.error('Error: --mark-hop requires --status <PASS|FAIL>');
      process.exit(1);
    }
    const updated = updateVerificationLedger(ledgerPath, {
      hop: opts.markHop,
      target: opts.target,
      status: opts.status,
      reason: opts.reason
    });
    console.log(`Updated ledger ${opts.markHop}${opts.target ? ` (${opts.target})` : ''} -> ${updated.hops[opts.markHop].status}`);
    return;
  }

  let scanDir = null;
  let ingestInfo = null;
  if (opts.scan) {
    if (!fs.existsSync(opts.scan)) {
      console.error(`Error: Scan file not found: ${opts.scan}`);
      process.exit(1);
    }
    fs.mkdirSync(opts.out, { recursive: true });

    if (opts.scan.toLowerCase().endsWith('.pdf')) {
      const raster = await rasterizePdfPages(opts.scan, opts.out, {
        dpi: opts.dpi,
        firstPage: opts.firstPage,
        lastPage: opts.lastPage
      });
      const multiPage = raster.pages.length > 1 || Boolean(opts.firstPage);
      let totalStrips = 0;

      for (const p of raster.pages) {
        const prefix = multiPage ? `p${String(p.pageNumber).padStart(2, '0')}_` : '';
        const cropRes = await cropAndGridScanImage(p.imagePath, opts.out, {
          angle: opts.angle,
          prefix,
          boundaryCrops: true
        });
        totalStrips += cropRes.strips.length;
        console.log(`  [Hop 0] Page ${p.pageNumber}: extracted ${cropRes.strips.length} full + head4/tail4 stave strip(s)`);
      }

      ingestInfo = { pagesExtracted: raster.pages.length, method: raster.method, totalStrips };
      console.log(`Extracted ${totalStrips} stave strip(s) across ${raster.pages.length} page(s) via ${raster.method} to ${opts.out}`);
    } else {
      const cropRes = await cropAndGridScanImage(opts.scan, opts.out, {
        angle: opts.angle,
        boundaryCrops: true
      });
      ingestInfo = { pagesExtracted: 1, method: 'image-direct', totalStrips: cropRes.strips.length };
      console.log(`Extracted ${cropRes.strips.length} full + head4/tail4 stave strip(s) to ${opts.out}`);
    }
    scanDir = opts.out;
  }

  if (opts.data) {
    if (!fs.existsSync(opts.data)) {
      console.error(`Error: Dataset not found: ${opts.data}`);
      process.exit(1);
    }
    const dataset = JSON.parse(fs.readFileSync(opts.data, 'utf8'));
    const dataDir = path.dirname(opts.data);
    const isTutorial = Boolean(dataset && typeof dataset === 'object' && !Array.isArray(dataset) && Array.isArray(dataset.pages));

    if (opts.initLedger) {
      const ledger = initVerificationLedger({
        dataset,
        datasetPath: opts.data,
        dataDir,
        ledgerPath
      });
      if (ingestInfo) {
        updateVerificationLedger(ledgerPath, {
          hop: 'hop0_ingest',
          status: 'PASS',
          meta: ingestInfo
        });
      }
      console.log(`Initialized verification ledger: ${ledgerPath} (${Object.keys(ledger.hops.hop2_boundary.staves).length} staves across ${Object.keys(ledger.hops.hop3_fullAudit.pages).length} page(s))`);
    }

    let valid = true;
    if (isTutorial) {
      const normalized = normalizeDatasetStaves(dataset, dataDir);
      console.log(`Tutorial: ${normalized.title} (${normalized.pages.length} pages, ${normalized.staves.length} musical staves)`);
      for (const st of normalized.staves) {
        console.log(`  ${st.uid} (${st.clef}, ${st.keys.length} notes): First4=[${st.anchors.firstSummary}] | Last4=[${st.anchors.lastSummary}]`);
      }
    } else {
      const report = verifyNoteDataset(dataset, {
        stepwise: opts.stepwise,
        maxInterval: opts.maxInterval
      });
      valid = report.valid;

      console.log(`Total notes: ${report.totalNotes}`);
      for (const s of report.staveSummaries) {
        console.log(`  Stave ${s.id} (${s.clef}, ${s.count} notes, ${s.minSlot}(${s.minPitch})..${s.maxSlot}(${s.maxPitch})): errors=${s.stepwiseErrors}`);
        console.log(`    First4: ${s.anchors.firstSummary} | Last4: ${s.anchors.lastSummary}`);
      }

      if (!report.schemaValid) {
        console.error('Schema errors:', report.schemaErrors.join('\n'));
      }
      if (report.countMismatches.length > 0) {
        console.error('Count mismatches:', report.countMismatches);
      }
      if (report.stepwiseViolations.length > 0) {
        console.error('Stepwise (+/-1) violations:', report.stepwiseViolations);
      }
      if (report.intervalViolations && report.intervalViolations.length > 0) {
        console.error('Interval violations:', report.intervalViolations);
      }
    }

    if (opts.boundary) {
      const bnd = buildBoundaryAuditSheet({
        dataset,
        dataDir,
        scanDir: scanDir || opts.out,
        outputDir: opts.out,
        compilePdf: opts.compilePdf
      });
      console.log(`Generated Hop 2 boundary audit: ${bnd.pdfPath || bnd.htmlPath}`);
    }

    if (opts.compare && !isTutorial) {
      const cmp = buildComparisonSheet({
        dataset,
        scanDir: scanDir || opts.out,
        outputDir: opts.out,
        stepwise: opts.stepwise,
        maxInterval: opts.maxInterval,
        compilePdf: opts.compilePdf
      });
      console.log(`Generated Hop 3 comparison sheet: ${cmp.pdfPath || cmp.htmlPath}`);
    } else if (opts.compare && isTutorial) {
      console.log('Note: For multi-page tutorial datasets, use --boundary for Hop 2 anchor comparison and `node bin/lint.js --music ... --layout ...` for Hop 1 & Hop 4 checks.');
    }

    if (opts.clean) {
      cleanupTempDir(opts.out);
      console.log(`Cleaned temporary directory: ${opts.out}`);
    }

    if (!valid) {
      process.exit(1);
    }
    return;
  }

  if (!opts.scan && !opts.clean) {
    printHelp();
  }
}

if (require.main === module) {
  run().catch(err => {
    console.error(`Verification failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { parseVerifyArgs, parsePageRange };
