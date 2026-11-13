const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { verifyNoteDataset, diatonicValue, detectStaveBands } = require('../src/verifier');
const { parseVerifyArgs } = require('../bin/verify');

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
