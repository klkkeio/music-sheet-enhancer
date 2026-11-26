/**
 * verifier.js - Verification & Visual Self-Check Engine for Music Sheet Enhancer
 * Implements the multi-stage verification loop:
 *   1. High-res PDF scan extraction, deskewing, and full-width (x=0) stave slicing
 *   2. Schema, note count, pitch range, and stepwise (±1) mathematical validation
 *   3. 1:1 stacked comparison sheet (raw scan top vs numbered VexFlow bottom)
 *   4. Final PDF inspection & temporary workspace cleanup
 */

const fs = require('fs');
const path = require('path');
const { validateExercises, escapeHtml } = require('./validator');
const { renderHtmlToPdf } = require('./pdf-renderer');

const STEP_INDEX = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 };

function getSharp() {
  try {
    return require('sharp');
  } catch (err) {
    throw new Error(
      'Optional dependency "sharp" is required for scan image extraction/cropping. Run "npm install" first.'
    );
  }
}

function getVexFlowInlineScript() {
  const localPath = path.resolve(__dirname, '..', 'node_modules', 'vexflow', 'build', 'cjs', 'vexflow.js');
  if (fs.existsSync(localPath)) {
    return `<script>${fs.readFileSync(localPath, 'utf8')}</script>`;
  }
  return '<script src="https://cdn.jsdelivr.net/npm/vexflow@5.0.0/build/cjs/vexflow.js"></script>';
}

/**
 * Convert a VexFlow pitch key (e.g. "c/4", "f#/5") to a diatonic step integer
 * @param {string} key
 * @returns {number}
 */
function diatonicValue(key) {
  const parts = String(key || '').toLowerCase().trim().split('/');
  if (parts.length !== 2) return NaN;
  const letter = parts[0].charAt(0);
  const octave = Number(parts[1]);
  if (!(letter in STEP_INDEX) || !Number.isInteger(octave)) return NaN;
  return octave * 7 + STEP_INDEX[letter];
}

/**
 * Validate schema, note counts, pitch bounds, and optional stepwise (+/-1) continuity
 * @param {Array|object} data
 * @param {object} [options]
 * @param {boolean} [options.stepwise] - Force enable/disable stepwise (+/-1) check
 * @param {object} [options.expectedCounts] - Optional map { [staveId]: count }
 * @returns {object} Verification report
 */
function verifyNoteDataset(data, options = {}) {
  const validation = validateExercises(data);
  const checkStepwise = options.stepwise !== undefined
    ? Boolean(options.stepwise)
    : Boolean(validation.meta && validation.meta.stepwise);

  const stepwiseViolations = [];
  const countMismatches = [];
  const staveSummaries = [];
  let totalNotes = 0;

  if (!validation.valid) {
    return {
      valid: false,
      schemaValid: false,
      schemaErrors: validation.errors,
      stepwiseViolations,
      countMismatches,
      staveSummaries,
      totalNotes: 0
    };
  }

  for (const ex of validation.sanitized) {
    totalNotes += ex.notes.length;
    const expectedCount = (options.expectedCounts && options.expectedCounts[ex.id]) || ex.expectedCount;
    if (Number.isInteger(expectedCount) && ex.notes.length !== expectedCount) {
      countMismatches.push({
        staveId: ex.id,
        expected: expectedCount,
        actual: ex.notes.length
      });
    }

    let minPitch = ex.notes[0].key;
    let maxPitch = ex.notes[0].key;
    let minVal = diatonicValue(minPitch);
    let maxVal = minVal;

    const badTransitions = [];
    for (let i = 0; i < ex.notes.length; i++) {
      const k = ex.notes[i].key;
      const v = diatonicValue(k);
      if (v < minVal) { minVal = v; minPitch = k; }
      if (v > maxVal) { maxVal = v; maxPitch = k; }

      if (i > 0 && checkStepwise) {
        const prevKey = ex.notes[i - 1].key;
        const diff = v - diatonicValue(prevKey);
        if (Math.abs(diff) !== 1) {
          const mismatch = {
            staveId: ex.id,
            fromIndex: i,
            toIndex: i + 1,
            fromKey: prevKey,
            toKey: k,
            diff
          };
          badTransitions.push(mismatch);
          stepwiseViolations.push(mismatch);
        }
      }
    }

    staveSummaries.push({
      id: ex.id,
      clef: ex.clef,
      count: ex.notes.length,
      minPitch,
      maxPitch,
      finger: ex.finger || null,
      leftLabel: ex.leftLabel || null,
      endBarType: ex.endBarType || 'single',
      stepwiseErrors: badTransitions.length,
      letters: ex.notes.map(n => n.letter || n.key.split('/')[0].toUpperCase())
    });
  }

  const valid = validation.valid && countMismatches.length === 0 && stepwiseViolations.length === 0;
  return {
    valid,
    schemaValid: true,
    schemaErrors: [],
    checkStepwise,
    stepwiseViolations,
    countMismatches,
    staveSummaries,
    totalNotes,
    meta: validation.meta
  };
}

/**
 * Extract the largest embedded JPEG stream from a scanned PDF file
 * @param {string} pdfPath
 * @param {string} outputImagePath
 * @returns {Promise<string>} Path to extracted image
 */
async function extractRawScanFromPdf(pdfPath, outputImagePath) {
  const buf = fs.readFileSync(pdfPath);
  const candidates = [];
  let offset = 0;

  while (offset < buf.length) {
    const start = buf.indexOf(Buffer.from([0xFF, 0xD8, 0xFF]), offset);
    if (start === -1) break;
    const end = buf.indexOf(Buffer.from([0xFF, 0xD9]), start + 3);
    if (end === -1) break;
    candidates.push(buf.subarray(start, end + 2));
    offset = end + 2;
  }

  if (candidates.length === 0) {
    throw new Error(`No embedded JPEG stream found inside PDF: ${pdfPath}`);
  }

  // Pick largest embedded scan stream
  candidates.sort((a, b) => b.length - a.length);
  fs.mkdirSync(path.dirname(path.resolve(outputImagePath)), { recursive: true });
  fs.writeFileSync(outputImagePath, candidates[0]);
  return outputImagePath;
}

/**
 * Auto-detect stave vertical centers using dark horizontal ink projection
 * @param {Buffer} rawGray - 1-channel greyscale buffer
 * @param {number} width
 * @param {number} height
 * @returns {Array<{ top: number, bottom: number }>}
 */
function detectStaveBands(rawGray, width, height, channels = 1) {
  const xStart = Math.floor(width * 0.12);
  const xEnd = Math.floor(width * 0.88);
  const span = Math.max(1, xEnd - xStart);

  // Compute dark pixel fraction per row
  const rowDensity = new Float32Array(height);
  for (let y = 0; y < height; y++) {
    let dark = 0;
    const rowOff = y * width * channels;
    for (let x = xStart; x < xEnd; x++) {
      if (rawGray[rowOff + x * channels] < 185) dark++;
    }
    rowDensity[y] = dark / span;
  }

  // Find candidate horizontal stave-line peaks (> 0.25 ink across middle width)
  const lineYs = [];
  for (let y = 1; y < height - 1; y++) {
    if (rowDensity[y] > 0.25 && rowDensity[y] >= rowDensity[y - 1] && rowDensity[y] >= rowDensity[y + 1]) {
      if (lineYs.length === 0 || y - lineYs[lineYs.length - 1] > 12) {
        lineYs.push(y);
      }
    }
  }

  // Group peaks that are within 140px vertically into stave systems
  const groups = [];
  for (const y of lineYs) {
    const lastGroup = groups[groups.length - 1];
    if (!lastGroup || y - lastGroup[lastGroup.length - 1] > 140) {
      groups.push([y]);
    } else {
      lastGroup.push(y);
    }
  }

  return groups
    .filter(g => g.length >= 3)
    .map(g => {
      const spanH = g[g.length - 1] - g[0];
      const pad = Math.max(120, Math.round(spanH * 0.65));
      return {
        top: Math.max(0, g[0] - pad),
        bottom: Math.min(height, g[g.length - 1] + pad)
      };
    });
}

/**
 * Deskew scan image and crop full-width stave strips starting at cropLeft (default 0)
 * Never clips clefs, left margin labels, Note 1, or end barlines.
 * @param {string} imagePath
 * @param {string} outputDir
 * @param {object} [options]
 * @returns {Promise<{ deskewedPath: string, strips: Array<string> }>}
 */
async function cropAndGridScanImage(imagePath, outputDir, options = {}) {
  const sharp = getSharp();
  const angle = Number(options.angle) || 0;
  const cropLeft = Number.isInteger(options.cropLeft) ? Math.max(0, options.cropLeft) : 0;

  fs.mkdirSync(outputDir, { recursive: true });
  const deskewedPath = path.join(outputDir, 'deskewed_page.png');

  let pipeline = sharp(imagePath).grayscale().toColourspace('b-w');
  if (angle !== 0) {
    pipeline = pipeline.rotate(angle, { background: '#ffffff' });
  }
  await pipeline.png().toFile(deskewedPath);

  const rawResult = await sharp(deskewedPath)
    .grayscale()
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = rawResult.info;
  const rawGray = rawResult.data;

  const bands = Array.isArray(options.staveBands) && options.staveBands.length > 0
    ? options.staveBands
    : detectStaveBands(rawGray, width, height, channels);

  const cropWidth = Math.max(1, width - cropLeft);
  const strips = [];

  for (let i = 0; i < bands.length; i++) {
    const band = bands[i];
    const stripHeight = Math.max(1, band.bottom - band.top);
    const outStrip = path.join(outputDir, `stave_${i + 1}_full.png`);

    await sharp(deskewedPath)
      .extract({ left: cropLeft, top: band.top, width: cropWidth, height: stripHeight })
      .png()
      .toFile(outStrip);

    strips.push(outStrip);
  }

  return { deskewedPath, strips, width, height, bands };
}

/**
 * Build a stacked 1:1 visual comparison HTML + PDF (raw scan on top, numbered VexFlow SVG below)
 * @param {object} options
 * @returns {{ htmlPath: string, pdfPath?: string, verification: object }}
 */
function buildComparisonSheet(options = {}) {
  const {
    dataset,
    scanDir,
    outputDir,
    compilePdf = true
  } = options;

  const verification = verifyNoteDataset(dataset, { stepwise: options.stepwise });
  const validation = validateExercises(dataset);
  if (!validation.valid) {
    throw new Error(`Invalid dataset:\n${validation.errors.join('\n')}`);
  }

  fs.mkdirSync(outputDir, { recursive: true });

  const scriptExercises = validation.sanitized.map(ex => ({
    id: ex.id,
    clef: ex.clef,
    finger: ex.finger || null,
    leftLabel: ex.leftLabel || null,
    endBarType: ex.endBarType || 'single',
    keys: ex.notes.map(n => n.key),
    letters: ex.notes.map(n => n.letter || n.key.split('/')[0].toUpperCase())
  }));

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  ${getVexFlowInlineScript()}
  <style>
    @page { size: A4 landscape; margin: 6mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, sans-serif; background: #fff; color: #0f172a; }
    .pair {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 6px 8px;
      margin-bottom: 10px;
      page-break-inside: avoid;
    }
    .pair-title { font-size: 12px; font-weight: bold; margin-bottom: 4px; }
    .scan-img {
      width: 100%;
      height: auto;
      display: block;
      border-bottom: 1px dashed #94a3b8;
      margin-bottom: 2px;
    }
    .missing-scan {
      padding: 8px;
      font-size: 11px;
      color: #b45309;
      background: #fef3c7;
      border-radius: 4px;
      margin-bottom: 4px;
    }
    .svg-wrap { width: 100%; }
    .svg-wrap svg { width: 100%; height: 122px; display: block; overflow: visible; }
    .idx-label { font-size: 9px; font-weight: bold; fill: #dc2626; text-anchor: middle; }
    .finger-number { font-family: "Times New Roman", Georgia, serif; font-size: 14px; font-weight: 400; fill: #1f2937; text-anchor: middle; }
    .stave-label { font-family: "Times New Roman", Georgia, serif; font-size: 12px; font-weight: 400; fill: #1f2937; text-anchor: start; }
    .note-name { font-size: 11px; font-weight: bold; fill: #2563eb; text-anchor: middle; }
  </style>
</head>
<body>
  ${scriptExercises.map(s => {
    const imgPath = scanDir ? path.resolve(scanDir, `stave_${s.id}_full.png`) : null;
    const hasImg = imgPath && fs.existsSync(imgPath);
    const metaDesc = [
      `Stave ${s.id}`,
      s.clef.toUpperCase(),
      `${s.keys.length} notes`,
      s.finger ? `finger ${s.finger}` : null,
      s.leftLabel ? `label ${s.leftLabel}` : null,
      s.endBarType === 'end' ? 'end barline' : null
    ].filter(Boolean).join(', ');
    return `
    <div class="pair">
      <div class="pair-title">${escapeHtml(metaDesc)} — Raw Scan Top vs Generated VexFlow Bottom</div>
      ${hasImg
        ? `<img class="scan-img" src="file:///${imgPath.replace(/\\/g, '/')}" />`
        : '<div class="missing-scan">No raw stave strip provided in scan directory; showing VexFlow verification only.</div>'}
      <div class="svg-wrap" id="cmp-${s.id}"></div>
    </div>`;
  }).join('')}
  <script>
    const stavesData = ${JSON.stringify(scriptExercises).replace(/</g, '\\u003c')};
    const { Renderer, Stave, StaveNote, Formatter, Barline } = VexFlow;
    stavesData.forEach(s => {
      const div = document.getElementById('cmp-' + s.id);
      if (!div) return;
      const w = 820;
      const renderer = new Renderer(div, Renderer.Backends.SVG);
      renderer.resize(w, 122);
      const ctx = renderer.getContext();
      const stave = new Stave(0, 8, w);
      stave.addClef(s.clef);
      if (s.endBarType === 'end') stave.setEndBarType(Barline.type.END);
      stave.setContext(ctx).draw();
      const notes = s.keys.map(k => new StaveNote({ clef: s.clef, keys: [k], duration: 'w' }));
      Formatter.FormatAndDraw(ctx, stave, notes);
      const svg = div.querySelector('svg');
      if (s.leftLabel) {
        const tLbl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tLbl.setAttribute('x', -1);
        tLbl.setAttribute('y', stave.getYForLine(0) - 12);
        tLbl.setAttribute('class', 'stave-label');
        tLbl.textContent = s.leftLabel;
        svg.appendChild(tLbl);
      }
      if (s.finger && notes.length > 0) {
        const n1 = notes[0];
        const bx = n1.getNoteHeadBeginX ? n1.getNoteHeadBeginX() : n1.getAbsoluteX();
        const ex = n1.getNoteHeadEndX ? n1.getNoteHeadEndX() : (bx + 16.88);
        const tFin = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tFin.setAttribute('x', (bx + ex) / 2);
        tFin.setAttribute('y', Math.max(stave.getYForLine(4) + 14, n1.getYs()[0] + 16));
        tFin.setAttribute('class', 'finger-number');
        tFin.textContent = s.finger;
        svg.appendChild(tFin);
      }
      notes.forEach((sn, idx) => {
        const bx = sn.getNoteHeadBeginX ? sn.getNoteHeadBeginX() : sn.getAbsoluteX();
        const ex = sn.getNoteHeadEndX ? sn.getNoteHeadEndX() : (bx + 16.88);
        const cx = (bx + ex) / 2;

        const tIdx = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tIdx.setAttribute('x', cx);
        tIdx.setAttribute('y', 18);
        tIdx.setAttribute('class', 'idx-label');
        tIdx.textContent = String(idx + 1);
        svg.appendChild(tIdx);

        const tLet = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tLet.setAttribute('x', cx);
        tLet.setAttribute('y', 114);
        tLet.setAttribute('class', 'note-name');
        tLet.textContent = s.letters[idx];
        svg.appendChild(tLet);
      });
    });
  </script>
</body>
</html>`;

  const htmlPath = path.join(outputDir, 'compare_all.html');
  fs.writeFileSync(htmlPath, html, 'utf8');

  let pdfPath;
  if (compilePdf) {
    pdfPath = path.join(outputDir, 'compare_all.pdf');
    const res = renderHtmlToPdf(htmlPath, pdfPath);
    if (!res.success) {
      throw new Error(`Comparison PDF compilation failed: ${res.error}`);
    }
  }

  return { htmlPath, pdfPath, verification };
}

/**
 * Clean up temporary verification directory safely
 * @param {string} targetDir
 */
function cleanupTempDir(targetDir) {
  if (!targetDir) return;
  const resolved = path.resolve(targetDir);
  if (fs.existsSync(resolved)) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}

module.exports = {
  diatonicValue,
  verifyNoteDataset,
  extractRawScanFromPdf,
  detectStaveBands,
  cropAndGridScanImage,
  buildComparisonSheet,
  cleanupTempDir
};
