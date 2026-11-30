const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  lintMusicDataset,
  lintLayoutHtml,
  lintVerificationLedger,
  lintCodebase
} = require('../src/linter');
const { initVerificationLedger, updateVerificationLedger } = require('../src/verifier');
const { parseLintArgs } = require('../bin/lint');

const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');

test('linter: parseLintArgs parses CLI options cleanly', () => {
  const opts = parseLintArgs([
    '--music', './data/note-step-on-staff.json',
    '--layout', './dist/out.html',
    '--ledger', './.verify-tmp/ledger.json',
    '--code',
    '--stepwise',
    '--max-interval', '3',
    '--strict-browser',
    '--json'
  ]);
  assert.equal(opts.music, true);
  assert.ok(opts.musicFile.endsWith('note-step-on-staff.json'));
  assert.ok(opts.layout.endsWith('out.html'));
  assert.ok(opts.ledger.endsWith('ledger.json'));
  assert.equal(opts.code, true);
  assert.equal(opts.stepwise, true);
  assert.equal(opts.maxInterval, 3);
  assert.equal(opts.strictBrowser, true);
  assert.equal(opts.json, true);
});

test('linter: lintCodebase passes across all JS, JSON, and SKILL.md references', () => {
  const res = lintCodebase(rootDir);
  assert.equal(res.valid, true, JSON.stringify(res.errors));
  assert.equal(res.errors.length, 0);
  assert.equal(res.warnings.length, 0, JSON.stringify(res.warnings));
  assert.ok(res.checkedFiles >= 10);
});

test('linter: lintMusicDataset passes on verified repo datasets', () => {
  for (const name of ['note-exercises.json', 'note-step-on-staff.json', 'music-sheet-tutorial.json']) {
    const filePath = path.join(dataDir, name);
    if (!fs.existsSync(filePath)) continue;
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const rep = lintMusicDataset(data, { dataDir });
    assert.equal(rep.valid, true, `${name} failed: ${JSON.stringify(rep.errors)}`);
    assert.ok(rep.staves.length > 0);
    assert.ok(rep.totalNotes > 0);
  }
});

test('linter: lintMusicDataset catches letter mismatches, lines/spaces violations, beat sums, and transposition anchor warnings', () => {
  const badTutorial = {
    title: 'Flawed Tutorial',
    pages: [
      {
        pageNumber: 1,
        type: 'whole-note-drills',
        maxInterval: 2,
        staves: [
          {
            clef: 'treble',
            category: 'lines',
            keys: ['e/4', 'f/4', 'b/4'] // f/4 is S1 (space), f/4->b/4 is diff=3 > maxInterval=2
          },
          {
            clef: 'bass',
            keys: ['a/2', 'b/2', 'c/3', 'd/3', 'e/3', 'd/3', 'c/3', 'b/2', 'a/2'] // non-standard 5-finger anchor A2..E3 -> warning
          }
        ]
      },
      {
        pageNumber: 2,
        type: 'time-signatures',
        rhythms: [
          {
            timeSig: '3/4',
            bars: [
              [{ dur: 'h' }, { dur: 'h' }] // 4 beats != 3 beats
            ]
          }
        ]
      }
    ]
  };

  const rep = lintMusicDataset(badTutorial);
  assert.equal(rep.valid, false);
  const codes = new Set(rep.errors.map(e => e.code));
  assert.ok(codes.has('CATEGORY_LINES_VIOLATION'));
  assert.ok(codes.has('MAX_INTERVAL_VIOLATION'));
  assert.ok(codes.has('BEAT_SUM_MISMATCH'));
  assert.ok(rep.warnings.some(w => w.code === 'SUSPECT_TRANSPOSITION_ANCHOR'));

  const badSingle = [
    {
      id: 1,
      clef: 'treble',
      notes: [{ key: 'c/4', letter: 'D' }]
    }
  ];
  const singleRep = lintMusicDataset(badSingle);
  assert.equal(singleRep.valid, false);
  assert.ok(singleRep.errors.some(e => e.code === 'LETTER_KEY_MISMATCH'));
});

test('linter: lintVerificationLedger enforces 100% Hop 1-5 completion and bounded retries', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mse-ledger-test-'));
  try {
    const dataset = [
      { id: 1, clef: 'treble', notes: [{ key: 'c/4', letter: 'C' }, { key: 'd/4', letter: 'D' }] }
    ];
    const ledgerPath = path.join(tmpDir, 'ledger.json');
    initVerificationLedger({ dataset, ledgerPath });

    // Incomplete ledger must fail
    const initial = lintVerificationLedger(ledgerPath);
    assert.equal(initial.valid, false);
    assert.ok(initial.errors.some(e => e.code === 'HOP1_INCOMPLETE'));
    assert.ok(initial.errors.some(e => e.code === 'HOP2_STAVE_NOT_PASSED'));
    assert.ok(initial.errors.some(e => e.code === 'HOP3_PAGE_NOT_PASSED'));
    assert.ok(initial.errors.some(e => e.code === 'HOP4_INCOMPLETE'));
    assert.ok(initial.errors.some(e => e.code === 'HOP5_INCOMPLETE'));

    // Complete all hops
    updateVerificationLedger(ledgerPath, { hop: 'hop1_musicLint', status: 'PASS' });
    updateVerificationLedger(ledgerPath, { hop: 'hop2_boundary', target: 'p01-s1', status: 'PASS' });
    updateVerificationLedger(ledgerPath, { hop: 'hop3_fullAudit', target: 'p01', status: 'PASS' });
    updateVerificationLedger(ledgerPath, { hop: 'hop4_layoutLint', status: 'PASS' });
    updateVerificationLedger(ledgerPath, { hop: 'hop5_evaluator', status: 'PASS' });

    const done = lintVerificationLedger(ledgerPath);
    assert.equal(done.valid, true, JSON.stringify(done.errors));
    assert.equal(done.summary.stavesPassed, '1/1');
    assert.equal(done.summary.pagesPassed, '1/1');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('linter: lintLayoutHtml enforces heading segmentation proximity and arrowhead markers', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mse-layout-test-'));
  try {
    // 1. Good heading segmentation (42px above, 12px below -> ratio 3.5)
    const goodHtml = path.join(tmpDir, 'good.html');
    fs.writeFileSync(goodHtml, `<!DOCTYPE html><html><head><style>
      body { margin: 0; }
      .page { width: 794px; height: 1123px; padding: 30px; box-sizing: border-box; }
      .section { margin-bottom: 42px; }
      .section-heading { font-size: 20px; margin-bottom: 12px; }
    </style></head><body><div class="page">
      <div class="section">
        <div class="section-heading">Section One</div>
        <svg width="600" height="80"><line x1="0" y1="20" x2="600" y2="20" stroke="#000" stroke-width="2"/></svg>
      </div>
      <div class="section">
        <div class="section-heading">Section Two</div>
        <svg width="600" height="80"><line x1="0" y1="20" x2="600" y2="20" stroke="#000" stroke-width="2"/></svg>
      </div>
    </div></body></html>`, 'utf8');

    const goodRep = lintLayoutHtml(goodHtml);
    if (goodRep.skipped) return; // Gracefully skip on headless-browser-free CI hosts
    assert.equal(goodRep.valid, true, JSON.stringify(goodRep.errors));

    // 2. Bad heading segmentation (4px above, 36px below) + missing arrowhead on "Step up"
    const badHtml = path.join(tmpDir, 'bad.html');
    fs.writeFileSync(badHtml, `<!DOCTYPE html><html><head><style>
      body { margin: 0; }
      .page { width: 794px; height: 1123px; padding: 30px; box-sizing: border-box; }
      .section { margin-bottom: 4px; }
      .section-heading { font-size: 20px; margin-bottom: 36px; }
    </style></head><body><div class="page">
      <div class="section">
        <div class="section-heading">Section One</div>
        <svg width="600" height="40">
          <line x1="0" y1="10" x2="600" y2="10" stroke="#000" stroke-width="2"/>
          <text x="50" y="34" font-size="14">Step up</text>
        </svg>
      </div>
      <div class="section">
        <div class="section-heading">Cramped Heading</div>
        <svg width="600" height="40"><line x1="0" y1="10" x2="600" y2="10" stroke="#000" stroke-width="2"/></svg>
      </div>
    </div></body></html>`, 'utf8');

    const badRep = lintLayoutHtml(badHtml);
    assert.equal(badRep.valid, false);
    const codes = new Set(badRep.errors.map(e => e.code));
    assert.ok(codes.has('HEADING_SEGMENTATION_GAP') || codes.has('HEADING_PROXIMITY_RATIO'), JSON.stringify(badRep.errors));
    assert.ok(codes.has('MISSING_ARROWHEAD'), JSON.stringify(badRep.errors));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
