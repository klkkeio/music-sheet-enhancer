#!/usr/bin/env node

/**
 * verify.js - CLI Verification Loop Runner for Music Sheet Enhancer
 * Runs domain checks (schema, note counts, pitch ranges, stepwise continuity),
 * full-width PDF scan extraction/cropping, 1:1 visual comparison generation, and temp cleanup.
 */

const fs = require('fs');
const path = require('path');
const {
  verifyNoteDataset,
  extractRawScanFromPdf,
  cropAndGridScanImage,
  buildComparisonSheet,
  cleanupTempDir
} = require('../src/verifier');

function printHelp() {
  console.log(`
Music Sheet Enhancer - Verification Runner

USAGE:
  node bin/verify.js [options]

OPTIONS:
  -d, --data <file>      Exercises JSON file to validate
  -s, --scan <pdf|img>   Source scanned PDF or image to deskew & crop from x=0
  -o, --out <dir>        Temporary verification directory (default: ".verify-tmp")
  --angle <deg>          Deskew rotation in degrees (default: 0)
  --stepwise             Enforce strict +/-1 diatonic stepwise adjacent intervals
  --compare              Generate 1:1 stacked compare_all.html/.pdf in --out
  --clean                Delete the temporary verification directory (--out)
  -h, --help             Show this help message
`);
}

function parseVerifyArgs(args) {
  const opts = {
    data: null,
    scan: null,
    out: path.resolve(process.cwd(), '.verify-tmp'),
    angle: 0,
    stepwise: undefined,
    compare: false,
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
    } else if (a === '--angle' && args[i + 1]) {
      opts.angle = Number(args[++i]) || 0;
    } else if (a === '--stepwise') {
      opts.stepwise = true;
    } else if (a === '--compare') {
      opts.compare = true;
    } else if (a === '--clean') {
      opts.clean = true;
    }
  }

  return opts;
}

async function run() {
  const opts = parseVerifyArgs(process.argv.slice(2));

  if (opts.clean && !opts.data && !opts.scan) {
    cleanupTempDir(opts.out);
    console.log(`Cleaned temporary directory: ${opts.out}`);
    return;
  }

  let scanDir = null;
  if (opts.scan) {
    if (!fs.existsSync(opts.scan)) {
      console.error(`Error: Scan file not found: ${opts.scan}`);
      process.exit(1);
    }
    fs.mkdirSync(opts.out, { recursive: true });
    let imagePath = opts.scan;
    if (opts.scan.toLowerCase().endsWith('.pdf')) {
      const extracted = path.join(opts.out, 'raw_scan.jpg');
      await extractRawScanFromPdf(opts.scan, extracted);
      imagePath = extracted;
    }
    const cropRes = await cropAndGridScanImage(imagePath, opts.out, { angle: opts.angle });
    scanDir = opts.out;
    console.log(`Extracted ${cropRes.strips.length} stave strip(s) to ${opts.out}`);
  }

  if (opts.data) {
    if (!fs.existsSync(opts.data)) {
      console.error(`Error: Dataset not found: ${opts.data}`);
      process.exit(1);
    }
    const dataset = JSON.parse(fs.readFileSync(opts.data, 'utf8'));
    const report = verifyNoteDataset(dataset, { stepwise: opts.stepwise });

    console.log(`Total notes: ${report.totalNotes}`);
    for (const s of report.staveSummaries) {
      console.log(`  Stave ${s.id} (${s.clef}, ${s.count} notes, range ${s.minPitch}..${s.maxPitch}): stepwiseErrors=${s.stepwiseErrors}`);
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

    if (opts.compare) {
      const cmp = buildComparisonSheet({
        dataset,
        scanDir: scanDir || opts.out,
        outputDir: opts.out,
        stepwise: opts.stepwise,
        compilePdf: true
      });
      console.log(`Generated comparison sheet: ${cmp.pdfPath}`);
    }

    if (opts.clean) {
      cleanupTempDir(opts.out);
      console.log(`Cleaned temporary directory: ${opts.out}`);
    }

    if (!report.valid) {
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

module.exports = { parseVerifyArgs };
