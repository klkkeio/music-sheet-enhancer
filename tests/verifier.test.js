const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  verifyNoteDataset,
  diatonicValue,
  staffSlotLabel,
  extractBoundaryAnchors,
  normalizeDatasetStaves,
  toWslPath,
  detectStaveBands,
  analyzeStaveInkShift,
  buildBoundaryAuditSheet,
  initVerificationLedger,
  updateVerificationLedger
} = require('../src/verifier');
const { parseVerifyArgs, parsePageRange } = require('../bin/verify');

test('verifier: diatonicValue computes accurate step intervals across octaves', () => {
  assert.equal(diatonicValue('c/4') - diatonicValue('b/3'), 1);
  assert.equal(diatonicValue('g/2') - diatonicValue('a/2'), -1);
  assert.equal(diatonicValue('f#/4'), diatonicValue('f/4'));
});

test('verifier: validates note-step-on-staff dataset with 173 notes and 0 stepwise violations', () => {
  const dataset = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'data', 'note-step-on-staff.json'), 'utf8')
  );
  const report = verifyNoteDataset(dataset);
  assert.equal(report.valid, true);
  assert.equal(report.schemaValid, true);
  assert.equal(report.totalNotes, 173);
  assert.equal(report.staveSummaries.length, 7);
  assert.equal(report.stepwiseViolations.length, 0);
  assert.equal(report.countMismatches.length, 0);
});

test('verifier: catches non-stepwise leaps and note count mismatches', () => {
  const flawed = {
    title: 'Bad Stepwise Test',
    stepwise: true,
    exercises: [
      {
        id: 1,
        clef: 'treble',
        expectedCount: 3,
        notes: [
          { key: 'c/4', letter: 'C' },
          { key: 'e/4', letter: 'E' } // Skip (+2), also only 2 notes instead of 3
        ]
      }
    ]
  };
  const report = verifyNoteDataset(flawed);
  assert.equal(report.valid, false);
  assert.equal(report.stepwiseViolations.length, 1);
  assert.equal(report.stepwiseViolations[0].diff, 2);
  assert.equal(report.countMismatches.length, 1);
});

test('verify CLI: parseVerifyArgs parses flags correctly', () => {
  const opts = parseVerifyArgs([
    '--data', './data/note-step-on-staff.json',
    '--scan', './sheets/test.pdf',
    '--angle', '-1.33',
    '--stepwise',
    '--compare',
    '--clean'
  ]);
  assert.ok(opts.data.endsWith('note-step-on-staff.json'));
  assert.ok(opts.scan.endsWith('test.pdf'));
  assert.equal(opts.angle, -1.33);
  assert.equal(opts.stepwise, true);
  assert.equal(opts.compare, true);
  assert.equal(opts.clean, true);
});

test('verifier: detectStaveBands handles 1-channel and 3-channel synthetic stave images', () => {
  const w = 100;
  const h = 500;
  // Build 3-channel synthetic image with 2 staves (5 lines each) and 1 thin title block (2 lines)
  const channels = 3;
  const buf = Buffer.alloc(w * h * channels, 255);
  const drawRow = (y) => {
    for (let x = 15; x < 85; x++) {
      const idx = (y * w + x) * channels;
      buf[idx] = 20; buf[idx + 1] = 20; buf[idx + 2] = 20;
    }
  };
  // Title noise (2 lines only -> filtered out)
  drawRow(30); drawRow(45);
  // Stave 1 (y=120..200)
  [120, 140, 160, 180, 200].forEach(drawRow);
  // Stave 2 (y=360..440)
  [360, 380, 400, 420, 440].forEach(drawRow);

  const bands = detectStaveBands(buf, w, h, channels);
  assert.equal(bands.length, 2);
  assert.ok(bands[0].top < 120 && bands[0].bottom > 200);
  assert.ok(bands[1].top < 360 && bands[1].bottom > 440);
});

test('verifier: staffSlotLabel maps treble and bass lines, spaces, and ledger lines accurately', () => {
  // Treble clef
  assert.equal(staffSlotLabel('c/4', 'treble'), 'Led-1');
  assert.equal(staffSlotLabel('d/4', 'treble'), 'Sp-1');
  assert.equal(staffSlotLabel('e/4', 'treble'), 'L1');
  assert.equal(staffSlotLabel('f/4', 'treble'), 'S1');
  assert.equal(staffSlotLabel('b/4', 'treble'), 'L3');
  assert.equal(staffSlotLabel('c/5', 'treble'), 'S3');
  assert.equal(staffSlotLabel('f/5', 'treble'), 'L5');
  assert.equal(staffSlotLabel('g/5', 'treble'), 'Sp+1');
  assert.equal(staffSlotLabel('a/5', 'treble'), 'Led+1');

  // Bass clef
  assert.equal(staffSlotLabel('g/2', 'bass'), 'L1');
  assert.equal(staffSlotLabel('a/2', 'bass'), 'S1');
  assert.equal(staffSlotLabel('b/2', 'bass'), 'L2');
  assert.equal(staffSlotLabel('c/3', 'bass'), 'S2');
  assert.equal(staffSlotLabel('d/3', 'bass'), 'L3');
  assert.equal(staffSlotLabel('a/3', 'bass'), 'L5');
  assert.equal(staffSlotLabel('c/4', 'bass'), 'Led+1');
});

test('verifier: extractBoundaryAnchors produces First-4 and Last-4 staff-slot fingerprints', () => {
  const keys = ['c/3', 'e/3', 'd/3', 'c/3', 'g/3', 'f/3', 'e/3', 'd/3', 'c/3'];
  const anchors = extractBoundaryAnchors(keys, 'bass', 4);
  assert.equal(anchors.count, 9);
  assert.equal(anchors.first.length, 4);
  assert.equal(anchors.last.length, 4);
  assert.equal(anchors.firstSummary, 'S2(c/3) S3(e/3) L3(d/3) S2(c/3)');
  assert.equal(anchors.lastSummary, 'L4(f/3) S3(e/3) L3(d/3) S2(c/3)');
  assert.equal(anchors.last[3].index, 9);
});

test('verifier: parseVerifyArgs parses 5-Hop flags and page ranges', () => {
  const opts = parseVerifyArgs([
    '--data', './data/music-sheet-tutorial.json',
    '--scan', './sheets/tutorial.pdf',
    '--dpi', '300',
    '--pages', '5-8',
    '--max-interval', '3',
    '--boundary',
    '--init-ledger',
    '--mark-hop', 'hop2_boundary',
    '--target', 'p05-s7',
    '--status', 'PASS',
    '--reason', 'Verified slots',
    '--no-pdf'
  ]);
  assert.equal(opts.dpi, 300);
  assert.equal(opts.firstPage, 5);
  assert.equal(opts.lastPage, 8);
  assert.equal(opts.maxInterval, 3);
  assert.equal(opts.boundary, true);
  assert.equal(opts.initLedger, true);
  assert.equal(opts.markHop, 'hop2_boundary');
  assert.equal(opts.target, 'p05-s7');
  assert.equal(opts.status, 'PASS');
  assert.equal(opts.reason, 'Verified slots');
  assert.equal(opts.compilePdf, false);

  assert.deepEqual(parsePageRange('7'), { firstPage: 7, lastPage: 7 });
  assert.deepEqual(parsePageRange('3-9'), { firstPage: 3, lastPage: 9 });
  assert.equal(toWslPath('D:\\Workspaces\\test\\file.pdf'), '/mnt/d/Workspaces/test/file.pdf');
  assert.equal(toWslPath('C:/Users/demo/sheet.pdf'), '/mnt/c/Users/demo/sheet.pdf');
  assert.equal(toWslPath('D:\\'), '/mnt/d');
});

test('verifier: normalizeDatasetStaves, boundary audit HTML, and ledger lifecycle work end-to-end', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mse-verify-test-'));
  try {
    const dataset = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'data', 'note-step-on-staff.json'), 'utf8')
    );
    const norm = normalizeDatasetStaves(dataset, path.join(__dirname, '..', 'data'));
    assert.equal(norm.mode, 'single');
    assert.equal(norm.staves.length, 7);

    const bnd = buildBoundaryAuditSheet({
      dataset,
      outputDir: tmpDir,
      compilePdf: false
    });
    assert.ok(fs.existsSync(bnd.htmlPath));
    const html = fs.readFileSync(bnd.htmlPath, 'utf8');
    assert.ok(html.includes('Hop 2 Quick Boundary Gate'));
    assert.ok(html.includes('Led-1(c/4)'));

    const ledgerPath = path.join(tmpDir, 'ledger.json');
    const ledger = initVerificationLedger({ dataset, ledgerPath });
    assert.equal(Object.keys(ledger.hops.hop2_boundary.staves).length, 7);

    const failUpdated = updateVerificationLedger(ledgerPath, {
      hop: 'hop2_boundary',
      target: 'p01-s1',
      status: 'FAIL',
      reason: 'Note 1 off by 3rd'
    });
    assert.equal(failUpdated.hops.hop2_boundary.status, 'FAIL');
    assert.equal(failUpdated.hops.hop2_boundary.staves['p01-s1'].attempts, 1);

    const passUpdated = updateVerificationLedger(ledgerPath, {
      hop: 'hop2_boundary',
      target: 'p01-s1',
      status: 'PASS'
    });
    assert.equal(passUpdated.hops.hop2_boundary.staves['p01-s1'].status, 'PASS');
    assert.equal(passUpdated.hops.hop2_boundary.staves['p01-s1'].attempts, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('verifier: analyzeStaveInkShift detects synthetic whole-stave vertical transposition', async () => {
  const sharp = require('sharp');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mse-centroid-test-'));
  try {
    const w = 240;
    const h = 140;
    const makeStrip = async (noteY, fileName) => {
      const buf = Buffer.alloc(w * h, 255);
      // Draw 5 staff lines at y = 30, 50, 70, 90, 110 (lineSpacing = 20)
      for (const ly of [30, 50, 70, 90, 110]) {
        for (let x = 10; x < w - 10; x++) buf[ly * w + x] = 20;
      }
      // Draw 6 dark noteheads centered at noteY
      for (const nx of [60, 88, 116, 144, 172, 200]) {
        for (let dy = -5; dy <= 5; dy++) {
          for (let dx = -6; dx <= 6; dx++) {
            const y = noteY + dy;
            const x = nx + dx;
            if (y >= 0 && y < h && x >= 0 && x < w) buf[y * w + x] = 10;
          }
        }
      }
      const p = path.join(tmpDir, fileName);
      await sharp(buf, { raw: { width: w, height: h, channels: 1 } }).png().toFile(p);
      return p;
    };

    const rawPath = await makeStrip(60, 'raw.png');         // Space 3 (1.5 spaces below top line)
    const exactPath = await makeStrip(60, 'exact.png');     // Same pitch
    const shiftedPath = await makeStrip(80, 'shifted.png'); // Shifted down 1 full space (off by a 3rd!)

    const sameRes = await analyzeStaveInkShift(rawPath, exactPath);
    assert.equal(sameRes.comparable, true);
    assert.equal(sameRes.suspectTransposition, false);
    assert.ok(Math.abs(sameRes.deltaSpaces) < 0.05);

    const shiftRes = await analyzeStaveInkShift(rawPath, shiftedPath);
    assert.equal(shiftRes.comparable, true);
    assert.equal(shiftRes.suspectTransposition, true);
    assert.ok(Math.abs(shiftRes.deltaSpaces - 1.0) < 0.15);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
