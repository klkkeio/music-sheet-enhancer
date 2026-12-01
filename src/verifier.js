/**
 * verifier.js - Verification & Visual Self-Check Engine for Music Sheet Enhancer
 * Implements the 5-Hop closed verification loop:
 *   Hop 0: Multi-page high-DPI PDF scan rasterisation (native pdftoppm / WSL fallback / embedded JPEG),
 *          deskewing, full-width (x=0) stave slicing, and 300-DPI Head-4 / Tail-4 boundary zoom crops
 *   Hop 1: Schema, note count, pitch range, staff-slot coordinates, and stepwise/maxInterval checks
 *   Hop 2: Quick Boundary Audit Sheet (First 4 + Last 4 notes + Clef + End Barline + Staff-Slot codes)
 *   Hop 3: Full 1:1 stacked comparison sheet (raw scan top vs numbered VexFlow + staff-slot bottom)
 *          + vertical ink centroid transposition detector
 *   Ledger: Machine-checked verification state file (.verify-tmp/ledger.json) tracking Hops 0-5
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { validateExercises, escapeHtml } = require('./validator');
const { renderHtmlToPdf } = require('./pdf-renderer');

const STEP_INDEX = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 };
const STAFF_BASE_STEP = {
  treble: 4 * 7 + STEP_INDEX.e, // E4 = Line 1
  bass: 2 * 7 + STEP_INDEX.g    // G2 = Line 1
};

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
 * Map a pitch key + clef to its exact staff-line / staff-space slot code.
 * Examples:
 *   treble: e/4 -> L1, f/4 -> S1, g/4 -> L2, c/5 -> S3, f/5 -> L5, c/4 -> Led-1, g/5 -> Sp+1
 *   bass:   g/2 -> L1, a/2 -> S1, b/2 -> L2, c/3 -> S2, d/3 -> L3, a/3 -> L5, c/4 -> Led+1
 * @param {string} key
 * @param {string} clef - 'treble' | 'bass'
 * @returns {string}
 */
function staffSlotLabel(key, clef = 'treble') {
  const val = diatonicValue(key);
  const base = STAFF_BASE_STEP[String(clef || 'treble').toLowerCase()];
  if (Number.isNaN(val) || base === undefined) return '?';
  const offset = val - base;

  if (offset >= 0 && offset <= 8) {
    return offset % 2 === 0 ? `L${offset / 2 + 1}` : `S${(offset + 1) / 2}`;
  }
  if (offset < 0) {
    const abs = Math.abs(offset);
    return abs % 2 === 0 ? `Led-${abs / 2}` : `Sp-${(abs + 1) / 2}`;
  }
  const above = offset - 8;
  return above % 2 === 0 ? `Led+${above / 2}` : `Sp+${(above + 1) / 2}`;
}

/**
 * Extract First-N and Last-N boundary anchor fingerprints for quick validation (Hop 2)
 * @param {string[]} keys
 * @param {string} clef
 * @param {number} [count=4]
 * @returns {{ count: number, first: Array, last: Array, firstSummary: string, lastSummary: string }}
 */
function extractBoundaryAnchors(keys, clef = 'treble', count = 4) {
  const list = Array.isArray(keys) ? keys : [];
  const n = Math.max(1, Math.min(count, list.length));
  const first = list.slice(0, n).map((key, idx) => ({
    index: idx + 1,
    key,
    slot: staffSlotLabel(key, clef)
  }));
  const tailStart = Math.max(0, list.length - n);
  const last = list.slice(tailStart).map((key, idx) => ({
    index: tailStart + idx + 1,
    key,
    slot: staffSlotLabel(key, clef)
  }));

  const fmt = item => `${item.slot}(${item.key})`;
  return {
    count: list.length,
    first,
    last,
    firstSummary: first.map(fmt).join(' '),
    lastSummary: last.map(fmt).join(' ')
  };
}

/**
 * Normalize either a single-sheet dataset (array or { exercises }) or a multi-page tutorial
 * dataset ({ pages: [...] }) into a flat list of verifiable staves with page & stave metadata.
 * @param {Array|object} data
 * @param {string} [dataDir] - Base directory for resolving page.sourceFile references
 * @returns {{ mode: 'single'|'tutorial', title: string, pages: Array, staves: Array }}
 */
function normalizeDatasetStaves(data, dataDir = process.cwd()) {
  if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray(data.pages)) {
    const staves = [];
    const pages = [];

    for (const rawPage of data.pages) {
      const page = JSON.parse(JSON.stringify(rawPage));
      const pageNum = page.pageNumber || (pages.length + 1);
      const pageStaves = [];

      if (page.sourceFile) {
        const srcPath = path.resolve(dataDir, page.sourceFile);
        if (fs.existsSync(srcPath)) {
          const srcRaw = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
          const list = Array.isArray(srcRaw) ? srcRaw : (srcRaw.exercises || []);
          page.staves = list.map((ex, idx) => ({
            clef: ex.clef,
            category: ex.category || 'mixed',
            finger: ex.finger || null,
            leftLabel: (page.leftLabels && page.leftLabels[idx] !== undefined)
              ? page.leftLabels[idx]
              : (ex.leftLabel || null),
            endBarType: ex.endBarType || 'single',
            expectedCount: ex.expectedCount,
            keys: (ex.notes || []).map(n => n.key)
          }));
        }
      }

      const pushStave = (staveObj, localIdx) => {
        const keys = Array.isArray(staveObj.keys)
          ? staveObj.keys
          : (Array.isArray(staveObj.notes) ? staveObj.notes.map(n => n.key) : []);
        if (keys.length === 0) return;
        const clef = String(staveObj.clef || 'treble').toLowerCase();
        const entry = {
          uid: `p${String(pageNum).padStart(2, '0')}-s${localIdx}`,
          pageNumber: pageNum,
          pageSlug: page.slug || `page-${pageNum}`,
          pageTitle: page.title || `Page ${pageNum}`,
          pageType: page.type || 'whole-note-drills',
          staveIndex: localIdx,
          clef,
          category: staveObj.category || 'mixed',
          finger: staveObj.finger || null,
          leftLabel: staveObj.leftLabel || null,
          endBarType: staveObj.endBarType || 'single',
          expectedCount: staveObj.expectedCount,
          stepwise: Boolean(page.stepwise),
          maxInterval: Number.isInteger(page.maxInterval) ? page.maxInterval : null,
          keys,
          letters: keys.map(k => String(k).split('/')[0].toUpperCase()),
          anchors: extractBoundaryAnchors(keys, clef, 4)
        };
        pageStaves.push(entry);
        staves.push(entry);
      };

      if (page.type === 'interval-intro' && Array.isArray(page.sections)) {
        let sIdx = 1;
        for (const sec of page.sections) {
          for (const st of (sec.staves || [])) {
            pushStave(st, sIdx++);
          }
        }
      } else if (Array.isArray(page.staves)) {
        page.staves.forEach((st, idx) => pushStave(st, idx + 1));
      } else if (page.type === 'grand-staff-drills' && Array.isArray(page.systems)) {
        page.systems.forEach((sys, sIdx) => {
          const rhKeys = [];
          const lhKeys = [];
          for (const bar of (sys.bars || [])) {
            for (const tok of (bar.rh || [])) rhKeys.push(String(tok).split(':')[0]);
            for (const tok of (bar.lh || [])) lhKeys.push(String(tok).split(':')[0]);
          }
          if (rhKeys.length > 0) {
            pushStave({ clef: 'treble', keys: rhKeys, endBarType: sys.endBarType || 'single' }, sIdx * 2 + 1);
          }
          if (lhKeys.length > 0) {
            pushStave({ clef: 'bass', keys: lhKeys, endBarType: sys.endBarType || 'single' }, sIdx * 2 + 2);
          }
        });
      } else if (page.type === 'singing-exercise' && Array.isArray(page.systems)) {
        page.systems.forEach((sys, sIdx) => {
          const keys = [];
          for (const bar of (sys.bars || [])) {
            for (const tok of (bar.notes || [])) keys.push(String(tok).split(':')[0]);
          }
          if (keys.length > 0) {
            pushStave({ clef: page.clef || 'treble', keys, endBarType: sys.endBarType || 'single' }, sIdx + 1);
          }
        });
      }

      pages.push({
        pageNumber: pageNum,
        slug: page.slug || `page-${pageNum}`,
        title: page.title || `Page ${pageNum}`,
        type: page.type || 'unknown',
        orientation: page.orientation || 'portrait',
        staveCount: pageStaves.length
      });
    }

    return {
      mode: 'tutorial',
      title: data.title || 'Music Sheet Tutorial',
      pages,
      staves
    };
  }

  // Single-sheet dataset
  const validation = validateExercises(data);
  const list = validation.sanitized || [];
  const staves = list.map((ex, idx) => {
    const keys = ex.notes.map(n => n.key);
    return {
      uid: `p01-s${ex.id || (idx + 1)}`,
      pageNumber: 1,
      pageSlug: 'page-01',
      pageTitle: (validation.meta && validation.meta.title) || 'Music Sheet',
      pageType: 'whole-note-drills',
      staveIndex: ex.id || (idx + 1),
      clef: ex.clef,
      category: ex.category || 'mixed',
      finger: ex.finger || null,
      leftLabel: ex.leftLabel || null,
      endBarType: ex.endBarType || 'single',
      expectedCount: ex.expectedCount,
      stepwise: Boolean(validation.meta && validation.meta.stepwise),
      maxInterval: null,
      keys,
      letters: ex.notes.map(n => n.letter || n.key.split('/')[0].toUpperCase()),
      anchors: extractBoundaryAnchors(keys, ex.clef, 4)
    };
  });

  return {
    mode: 'single',
    title: (validation.meta && validation.meta.title) || 'Music Sheet',
    pages: [{ pageNumber: 1, slug: 'page-01', title: (validation.meta && validation.meta.title) || 'Music Sheet', type: 'whole-note-drills', orientation: 'portrait', staveCount: staves.length }],
    staves
  };
}

/**
 * Validate schema, note counts, pitch bounds, staff-slot anchors, and stepwise/maxInterval continuity
 * @param {Array|object} data
 * @param {object} [options]
 * @param {boolean} [options.stepwise] - Force enable/disable stepwise (+/-1) check
 * @param {number} [options.maxInterval] - Optional maximum allowed diatonic interval (e.g. 2 for 3rd, 3 for 4th)
 * @param {object} [options.expectedCounts] - Optional map { [staveId]: count }
 * @returns {object} Verification report
 */
function verifyNoteDataset(data, options = {}) {
  const validation = validateExercises(data);
  const checkStepwise = options.stepwise !== undefined
    ? Boolean(options.stepwise)
    : Boolean(validation.meta && validation.meta.stepwise);
  const maxInterval = Number.isInteger(options.maxInterval) && options.maxInterval > 0
    ? options.maxInterval
    : null;

  const stepwiseViolations = [];
  const intervalViolations = [];
  const countMismatches = [];
  const staveSummaries = [];
  let totalNotes = 0;

  if (!validation.valid) {
    return {
      valid: false,
      schemaValid: false,
      schemaErrors: validation.errors,
      stepwiseViolations,
      intervalViolations,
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

      if (i > 0) {
        const prevKey = ex.notes[i - 1].key;
        const diff = v - diatonicValue(prevKey);
        if (checkStepwise && Math.abs(diff) !== 1) {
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
        } else if (maxInterval !== null && (Math.abs(diff) === 0 || Math.abs(diff) > maxInterval)) {
          const mismatch = {
            staveId: ex.id,
            fromIndex: i,
            toIndex: i + 1,
            fromKey: prevKey,
            toKey: k,
            diff,
            maxInterval
          };
          badTransitions.push(mismatch);
          intervalViolations.push(mismatch);
        }
      }
    }

    const keys = ex.notes.map(n => n.key);
    const anchors = extractBoundaryAnchors(keys, ex.clef, 4);

    staveSummaries.push({
      id: ex.id,
      clef: ex.clef,
      count: ex.notes.length,
      minPitch,
      maxPitch,
      minSlot: staffSlotLabel(minPitch, ex.clef),
      maxSlot: staffSlotLabel(maxPitch, ex.clef),
      finger: ex.finger || null,
      leftLabel: ex.leftLabel || null,
      endBarType: ex.endBarType || 'single',
      stepwiseErrors: badTransitions.length,
      anchors,
      letters: ex.notes.map(n => n.letter || n.key.split('/')[0].toUpperCase())
    });
  }

  const valid = validation.valid
    && countMismatches.length === 0
    && stepwiseViolations.length === 0
    && intervalViolations.length === 0;

  return {
    valid,
    schemaValid: true,
    schemaErrors: [],
    checkStepwise,
    maxInterval,
    stepwiseViolations,
    intervalViolations,
    countMismatches,
    staveSummaries,
    totalNotes,
    meta: validation.meta
  };
}

/**
 * Convert a Windows absolute path (e.g. D:\Workspaces\foo) to a WSL path (/mnt/d/Workspaces/foo)
 * Works identically on both Windows and POSIX (Linux/macOS) runtimes.
 * @param {string} winPath
 * @returns {string}
 */
function toWslPath(winPath) {
  const raw = String(winPath || '');
  const normalized = /^[A-Za-z]:(?:[\\/]|$)/.test(raw)
    ? path.win32.normalize(raw)
    : path.resolve(raw);
  const match = /^([A-Za-z]):(?:[\\/](.*))?$/.exec(normalized);
  if (!match) return normalized.replace(/\\/g, '/');
  const rest = (match[2] || '').replace(/\\/g, '/').replace(/^\/+/, '');
  return rest ? `/mnt/${match[1].toLowerCase()}/${rest}` : `/mnt/${match[1].toLowerCase()}`;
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
 * Rasterise one or all pages of a PDF to high-DPI PNG files.
 * Tries native `pdftoppm`, then Windows `wsl.exe --exec pdftoppm`, then falls back
 * to embedded JPEG extraction (`extractRawScanFromPdf`) for single-page scans.
 * @param {string} pdfPath
 * @param {string} outputDir
 * @param {object} [options]
 * @param {number} [options.dpi=240]
 * @param {number} [options.firstPage]
 * @param {number} [options.lastPage]
 * @param {string} [options.prefix='page']
 * @returns {Promise<{ pages: Array<{ pageNumber: number, imagePath: string }>, method: string }>}
 */
async function rasterizePdfPages(pdfPath, outputDir, options = {}) {
  const resolvedPdf = path.resolve(pdfPath);
  const resolvedOut = path.resolve(outputDir);
  const dpi = Number(options.dpi) || 240;
  const prefix = options.prefix || 'page';

  if (!fs.existsSync(resolvedPdf)) {
    throw new Error(`PDF file not found: ${resolvedPdf}`);
  }
  fs.mkdirSync(resolvedOut, { recursive: true });

  const outPrefix = path.join(resolvedOut, prefix);
  const collectRenderedPages = () => {
    const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)\\.png$`);
    return fs.readdirSync(resolvedOut)
      .map(name => {
        const m = re.exec(name);
        return m ? { pageNumber: Number(m[1]), imagePath: path.join(resolvedOut, name) } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.pageNumber - b.pageNumber);
  };

  // Remove stale page PNGs with the same prefix first
  for (const existing of collectRenderedPages()) {
    try { fs.unlinkSync(existing.imagePath); } catch (_) {}
  }

  const baseArgs = ['-png', '-r', String(dpi)];
  if (Number.isInteger(options.firstPage) && options.firstPage > 0) {
    baseArgs.push('-f', String(options.firstPage));
  }
  if (Number.isInteger(options.lastPage) && options.lastPage > 0) {
    baseArgs.push('-l', String(options.lastPage));
  }

  // 1. Try native pdftoppm
  const nativeRes = spawnSync('pdftoppm', [...baseArgs, resolvedPdf, outPrefix], {
    stdio: 'pipe',
    timeout: options.timeout || 120000
  });
  if (!nativeRes.error && nativeRes.status === 0) {
    const pages = collectRenderedPages();
    if (pages.length > 0) {
      return { pages, method: 'pdftoppm' };
    }
  }

  // 2. Try WSL pdftoppm on Windows (direct argv execution, zero shell interpolation)
  if (process.platform === 'win32') {
    const wslArgs = ['--exec', 'pdftoppm', ...baseArgs, toWslPath(resolvedPdf), toWslPath(outPrefix)];
    const wslRes = spawnSync('wsl.exe', wslArgs, {
      stdio: 'pipe',
      timeout: options.timeout || 120000
    });
    if (!wslRes.error && wslRes.status === 0) {
      const pages = collectRenderedPages();
      if (pages.length > 0) {
        return { pages, method: 'wsl-pdftoppm' };
      }
    }
  }

  // 3. Fallback: embedded JPEG stream extraction (single-page scanned PDFs)
  const fallbackImg = path.join(resolvedOut, `${prefix}-1.jpg`);
  await extractRawScanFromPdf(resolvedPdf, fallbackImg);
  return {
    pages: [{ pageNumber: 1, imagePath: fallbackImg }],
    method: 'embedded-jpeg-fallback'
  };
}

/**
 * Auto-detect stave vertical bands using dark horizontal ink projection
 * @param {Buffer} rawGray - 1-channel or multi-channel greyscale buffer
 * @param {number} width
 * @param {number} height
 * @param {number} [channels=1]
 * @returns {Array<{ top: number, bottom: number, lineYs?: number[] }>}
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
        bottom: Math.min(height, g[g.length - 1] + pad),
        lineYs: g
      };
    });
}

/**
 * Deskew scan image and crop full-width stave strips starting at cropLeft (default 0),
 * plus zoomed Head-4 (left clef + first ~4 notes) and Tail-4 (last ~4 notes + end barline) strips.
 * Never clips clefs, left margin labels, Note 1, or end barlines.
 * @param {string} imagePath
 * @param {string} outputDir
 * @param {object} [options]
 * @returns {Promise<{ deskewedPath: string, strips: Array<string>, boundaryCrops: Array<{ headPath: string, tailPath: string }>, width: number, height: number, bands: Array }>}
 */
async function cropAndGridScanImage(imagePath, outputDir, options = {}) {
  const sharp = getSharp();
  const angle = Number(options.angle) || 0;
  const cropLeft = Number.isInteger(options.cropLeft) ? Math.max(0, options.cropLeft) : 0;
  const prefix = options.prefix || '';
  const emitBoundaryCrops = options.boundaryCrops !== false;

  fs.mkdirSync(outputDir, { recursive: true });
  const deskewedPath = path.join(outputDir, `${prefix}deskewed_page.png`);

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
  const boundaryCrops = [];

  for (let i = 0; i < bands.length; i++) {
    const band = bands[i];
    const stripHeight = Math.max(1, band.bottom - band.top);
    const outStrip = path.join(outputDir, `${prefix}stave_${i + 1}_full.png`);

    await sharp(deskewedPath)
      .extract({ left: cropLeft, top: band.top, width: cropWidth, height: stripHeight })
      .png()
      .toFile(outStrip);
    strips.push(outStrip);

    if (emitBoundaryCrops) {
      const headWidth = Math.max(1, Math.min(cropWidth, Math.round(cropWidth * 0.36)));
      const tailWidth = Math.max(1, Math.min(cropWidth, Math.round(cropWidth * 0.34)));
      const tailLeft = Math.max(cropLeft, width - tailWidth);

      const headPath = path.join(outputDir, `${prefix}stave_${i + 1}_head4.png`);
      const tailPath = path.join(outputDir, `${prefix}stave_${i + 1}_tail4.png`);

      await sharp(deskewedPath)
        .extract({ left: cropLeft, top: band.top, width: headWidth, height: stripHeight })
        .png()
        .toFile(headPath);

      await sharp(deskewedPath)
        .extract({ left: tailLeft, top: band.top, width: Math.max(1, width - tailLeft), height: stripHeight })
        .png()
        .toFile(tailPath);

      boundaryCrops.push({ staveIndex: i + 1, headPath, tailPath });
    }
  }

  return { deskewedPath, strips, boundaryCrops, width, height, bands };
}

/**
 * Compute normalized vertical ink centroid (in staff-space units relative to top line L5 = 0, bottom line L1 = 4)
 * for a single stave strip image. Used to programmatically flag whole-stave off-by-a-third transpositions.
 * @param {string} stripPath
 * @returns {Promise<{ valid: boolean, lineCount: number, lineSpacing?: number, centroidSpaces?: number }>}
 */
async function measureStaveInkCentroid(stripPath) {
  const sharp = getSharp();
  const { data, info } = await sharp(stripPath)
    .grayscale()
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const xStart = Math.floor(width * 0.16);
  const xEnd = Math.floor(width * 0.94);
  const span = Math.max(1, xEnd - xStart);

  // Locate horizontal staff lines
  const rowDensity = new Float32Array(height);
  for (let y = 0; y < height; y++) {
    let dark = 0;
    const rowOff = y * width * channels;
    for (let x = xStart; x < xEnd; x++) {
      if (data[rowOff + x * channels] < 185) dark++;
    }
    rowDensity[y] = dark / span;
  }

  const lineYs = [];
  for (let y = 1; y < height - 1; y++) {
    if (rowDensity[y] > 0.25 && rowDensity[y] >= rowDensity[y - 1] && rowDensity[y] >= rowDensity[y + 1]) {
      if (lineYs.length === 0 || y - lineYs[lineYs.length - 1] > 4) {
        lineYs.push(y);
      }
    }
  }

  if (lineYs.length < 5) {
    return { valid: false, lineCount: lineYs.length };
  }

  // Pick the 5 most evenly spaced consecutive peaks
  const topLine = lineYs[0];
  const bottomLine = lineYs[4];
  const lineSpacing = (bottomLine - topLine) / 4;
  if (lineSpacing <= 1) {
    return { valid: false, lineCount: lineYs.length };
  }

  // Mask out +/-1px around each staff line and measure remaining dark ink (noteheads)
  const isStaffLineRow = new Uint8Array(height);
  for (let idx = 0; idx < 5; idx++) {
    const ly = lineYs[idx];
    for (let dy = -1; dy <= 1; dy++) {
      if (ly + dy >= 0 && ly + dy < height) isStaffLineRow[ly + dy] = 1;
    }
  }

  const yMin = Math.max(0, Math.round(topLine - lineSpacing * 2.5));
  const yMax = Math.min(height - 1, Math.round(bottomLine + lineSpacing * 2.5));
  let weightedY = 0;
  let totalInk = 0;

  for (let y = yMin; y <= yMax; y++) {
    if (isStaffLineRow[y]) continue;
    const rowOff = y * width * channels;
    for (let x = xStart; x < xEnd; x++) {
      const lum = data[rowOff + x * channels];
      if (lum < 160) {
        const w = (255 - lum) / 255;
        weightedY += y * w;
        totalInk += w;
      }
    }
  }

  if (totalInk < 10) {
    return { valid: false, lineCount: lineYs.length, lineSpacing };
  }

  const meanY = weightedY / totalInk;
  const centroidSpaces = (meanY - topLine) / lineSpacing;
  return {
    valid: true,
    lineCount: 5,
    lineSpacing: Number(lineSpacing.toFixed(2)),
    centroidSpaces: Number(centroidSpaces.toFixed(3))
  };
}

/**
 * Compare vertical ink centroid between raw scan strip and rendered VexFlow strip.
 * A delta >= 0.45 staff spaces strongly indicates a whole-stave line/space shift (e.g. off by a 3rd).
 * @param {string} rawStripPath
 * @param {string} renderedStripPath
 * @param {number} [thresholdSpaces=0.45]
 */
async function analyzeStaveInkShift(rawStripPath, renderedStripPath, thresholdSpaces = 0.45) {
  const [raw, rendered] = await Promise.all([
    measureStaveInkCentroid(rawStripPath),
    measureStaveInkCentroid(renderedStripPath)
  ]);

  if (!raw.valid || !rendered.valid) {
    return {
      comparable: false,
      raw,
      rendered,
      deltaSpaces: null,
      suspectTransposition: false
    };
  }

  const deltaSpaces = Number((rendered.centroidSpaces - raw.centroidSpaces).toFixed(3));
  return {
    comparable: true,
    raw,
    rendered,
    deltaSpaces,
    suspectTransposition: Math.abs(deltaSpaces) >= thresholdSpaces
  };
}

/**
 * Build Hop 2 Quick Boundary Audit Sheet (First 4 notes + Last 4 notes + Staff-Slot codes).
 * Works on both single-page exercises[] datasets and multi-page tutorial datasets.
 * @param {object} options
 * @param {Array|object} options.dataset
 * @param {string} [options.dataDir]
 * @param {string} [options.scanDir]
 * @param {string} options.outputDir
 * @param {number} [options.boundaryCount=4]
 * @param {boolean} [options.compilePdf=true]
 * @returns {{ htmlPath: string, pdfPath?: string, staves: Array }}
 */
function buildBoundaryAuditSheet(options = {}) {
  const {
    dataset,
    dataDir = process.cwd(),
    scanDir,
    outputDir,
    boundaryCount = 4,
    compilePdf = true
  } = options;

  const normalized = normalizeDatasetStaves(dataset, dataDir);
  if (normalized.staves.length === 0) {
    throw new Error('No verifiable staves found in dataset for boundary audit');
  }

  fs.mkdirSync(outputDir, { recursive: true });

  const items = normalized.staves.map(st => {
    const anchors = extractBoundaryAnchors(st.keys, st.clef, boundaryCount);
    const pagePrefix = normalized.mode === 'tutorial'
      ? `p${String(st.pageNumber).padStart(2, '0')}_`
      : '';
    const headCandidates = scanDir ? [
      path.resolve(scanDir, `${pagePrefix}stave_${st.staveIndex}_head4.png`),
      path.resolve(scanDir, `stave_${st.staveIndex}_head4.png`)
    ] : [];
    const tailCandidates = scanDir ? [
      path.resolve(scanDir, `${pagePrefix}stave_${st.staveIndex}_tail4.png`),
      path.resolve(scanDir, `stave_${st.staveIndex}_tail4.png`)
    ] : [];

    const headImg = headCandidates.find(p => fs.existsSync(p)) || null;
    const tailImg = tailCandidates.find(p => fs.existsSync(p)) || null;

    return {
      uid: st.uid,
      pageNumber: st.pageNumber,
      pageTitle: st.pageTitle,
      staveIndex: st.staveIndex,
      clef: st.clef,
      finger: st.finger,
      leftLabel: st.leftLabel,
      endBarType: st.endBarType,
      totalCount: st.keys.length,
      first: anchors.first,
      last: anchors.last,
      firstSummary: anchors.firstSummary,
      lastSummary: anchors.lastSummary,
      headImg,
      tailImg
    };
  });

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Hop 2 Boundary Audit — ${escapeHtml(normalized.title)}</title>
  ${getVexFlowInlineScript()}
  <style>
    @page { size: A4 landscape; margin: 6mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, sans-serif; background: #fff; color: #0f172a; }
    .banner { font-size: 14px; font-weight: bold; padding: 6px 8px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px; margin-bottom: 8px; }
    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; margin-bottom: 8px; page-break-inside: avoid; }
    .card-head { font-size: 12px; font-weight: bold; margin-bottom: 6px; display: flex; justify-content: space-between; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .col { border: 1px solid #e2e8f0; border-radius: 4px; padding: 4px 6px; }
    .col-title { font-size: 11px; font-weight: bold; color: #1e3a8a; margin-bottom: 4px; }
    .scan-crop { width: 100%; max-height: 92px; object-fit: contain; display: block; border-bottom: 1px dashed #94a3b8; margin-bottom: 2px; background: #fafafa; }
    .no-crop { font-size: 10px; color: #92400e; background: #fef3c7; padding: 4px 6px; border-radius: 3px; margin-bottom: 4px; }
    .vf-box svg { width: 100%; height: 126px; display: block; overflow: visible; }
    .idx-label { font-size: 9px; font-weight: bold; fill: #dc2626; text-anchor: middle; }
    .slot-label { font-size: 10px; font-weight: bold; fill: #7c3aed; text-anchor: middle; }
    .pitch-label { font-size: 10px; font-weight: bold; fill: #2563eb; text-anchor: middle; }
    .finger-number { font-family: "Times New Roman", Georgia, serif; font-size: 13px; fill: #1f2937; text-anchor: middle; }
    .stave-label { font-family: "Times New Roman", Georgia, serif; font-size: 12px; fill: #1f2937; text-anchor: start; }
  </style>
</head>
<body>
  <div class="banner">Hop 2 Quick Boundary Gate (First ${boundaryCount} &amp; Last ${boundaryCount} Notes + Staff-Slot Proof) — ${escapeHtml(normalized.title)} (${items.length} staves)</div>
  ${items.map(it => `
    <div class="card">
      <div class="card-head">
        <span>${escapeHtml(it.uid.toUpperCase())} · P${it.pageNumber} (${escapeHtml(it.pageTitle)}) · Stave ${it.staveIndex} · ${it.clef.toUpperCase()} · ${it.totalCount} notes${it.endBarType === 'end' ? ' · END BAR' : ''}</span>
        <span>Start: ${escapeHtml(it.firstSummary)} | End: ${escapeHtml(it.lastSummary)}</span>
      </div>
      <div class="grid">
        <div class="col">
          <div class="col-title">START — Clef + First ${it.first.length} Notes</div>
          ${it.headImg
            ? `<img class="scan-crop" src="file:///${it.headImg.replace(/\\/g, '/')}" />`
            : '<div class="no-crop">No head4 scan crop found in scanDir (showing VexFlow anchor proof only).</div>'}
          <div class="vf-box" id="head-${escapeHtml(it.uid)}"></div>
        </div>
        <div class="col">
          <div class="col-title">END — Last ${it.last.length} Notes + End Barline</div>
          ${it.tailImg
            ? `<img class="scan-crop" src="file:///${it.tailImg.replace(/\\/g, '/')}" />`
            : '<div class="no-crop">No tail4 scan crop found in scanDir (showing VexFlow anchor proof only).</div>'}
          <div class="vf-box" id="tail-${escapeHtml(it.uid)}"></div>
        </div>
      </div>
    </div>
  `).join('')}
  <script>
    const boundaryItems = ${JSON.stringify(items).replace(/</g, '\\u003c')};
    const { Renderer, Stave, StaveNote, Formatter, Barline } = VexFlow;

    function drawMiniStave(elId, clef, anchorNotes, opts) {
      const div = document.getElementById(elId);
      if (!div || !anchorNotes.length) return;
      const w = 380;
      const renderer = new Renderer(div, Renderer.Backends.SVG);
      renderer.resize(w, 126);
      const ctx = renderer.getContext();
      const stave = new Stave(8, 10, w - 16);
      if (opts.showClef) stave.addClef(clef);
      if (opts.endBarType === 'end') stave.setEndBarType(Barline.type.END);
      stave.setContext(ctx).draw();

      const notes = anchorNotes.map(a => new StaveNote({ clef, keys: [a.key], duration: 'w' }));
      Formatter.FormatAndDraw(ctx, stave, notes);
      const svg = div.querySelector('svg');

      if (opts.leftLabel) {
        const tLbl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tLbl.setAttribute('x', 8);
        tLbl.setAttribute('y', stave.getYForLine(0) - 10);
        tLbl.setAttribute('class', 'stave-label');
        tLbl.textContent = opts.leftLabel;
        svg.appendChild(tLbl);
      }

      notes.forEach((sn, i) => {
        const bx = sn.getNoteHeadBeginX ? sn.getNoteHeadBeginX() : sn.getAbsoluteX();
        const ex = sn.getNoteHeadEndX ? sn.getNoteHeadEndX() : (bx + 16.88);
        const cx = (bx + ex) / 2;

        const tIdx = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tIdx.setAttribute('x', cx);
        tIdx.setAttribute('y', 14);
        tIdx.setAttribute('class', 'idx-label');
        tIdx.textContent = '#' + anchorNotes[i].index;
        svg.appendChild(tIdx);

        const tSlot = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tSlot.setAttribute('x', cx);
        tSlot.setAttribute('y', 106);
        tSlot.setAttribute('class', 'slot-label');
        tSlot.textContent = anchorNotes[i].slot;
        svg.appendChild(tSlot);

        const tPitch = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tPitch.setAttribute('x', cx);
        tPitch.setAttribute('y', 120);
        tPitch.setAttribute('class', 'pitch-label');
        tPitch.textContent = anchorNotes[i].key.toUpperCase();
        svg.appendChild(tPitch);
      });
    }

    boundaryItems.forEach(it => {
      drawMiniStave('head-' + it.uid, it.clef, it.first, { showClef: true, leftLabel: it.leftLabel, endBarType: 'single' });
      drawMiniStave('tail-' + it.uid, it.clef, it.last, { showClef: false, endBarType: it.endBarType });
    });
  </script>
</body>
</html>`;

  const htmlPath = path.join(outputDir, 'boundary_audit.html');
  fs.writeFileSync(htmlPath, html, 'utf8');

  let pdfPath;
  if (compilePdf) {
    pdfPath = path.join(outputDir, 'boundary_audit.pdf');
    const res = renderHtmlToPdf(htmlPath, pdfPath, { timeout: 60000 });
    if (!res.success) {
      throw new Error(`Boundary audit PDF compilation failed: ${res.error}`);
    }
  }

  return { htmlPath, pdfPath, staves: items };
}

/**
 * Build a stacked 1:1 visual comparison HTML + PDF (raw scan on top, numbered VexFlow + staff-slot SVG below)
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

  const verification = verifyNoteDataset(dataset, {
    stepwise: options.stepwise,
    maxInterval: options.maxInterval
  });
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
    slots: ex.notes.map(n => staffSlotLabel(n.key, ex.clef)),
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
    .svg-wrap svg { width: 100%; height: 134px; display: block; overflow: visible; }
    .idx-label { font-size: 9px; font-weight: bold; fill: #dc2626; text-anchor: middle; }
    .slot-label { font-size: 9px; font-weight: bold; fill: #7c3aed; text-anchor: middle; }
    .finger-number { font-family: "Times New Roman", Georgia, serif; font-size: 14px; font-weight: 400; fill: #1f2937; text-anchor: middle; }
    .stave-label { font-family: "Times New Roman", Georgia, serif; font-size: 12px; font-weight: 400; fill: #1f2937; text-anchor: start; }
    .note-name { font-size: 11px; font-weight: bold; fill: #2563eb; text-anchor: middle; }
  </style>
</head>
<body>
  ${scriptExercises.map(s => {
    const imgPath = scanDir ? path.resolve(scanDir, `stave_${s.id}_full.png`) : null;
    const hasImg = imgPath && fs.existsSync(imgPath);
    const anchors = extractBoundaryAnchors(s.keys, s.clef, 4);
    const metaDesc = [
      `Stave ${s.id}`,
      s.clef.toUpperCase(),
      `${s.keys.length} notes`,
      s.finger ? `finger ${s.finger}` : null,
      s.leftLabel ? `label ${s.leftLabel}` : null,
      s.endBarType === 'end' ? 'end barline' : null,
      `First4: ${anchors.firstSummary}`,
      `Last4: ${anchors.lastSummary}`
    ].filter(Boolean).join(' · ');
    return `
    <div class="pair">
      <div class="pair-title">${escapeHtml(metaDesc)}</div>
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
      renderer.resize(w, 134);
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

        const tSlot = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tSlot.setAttribute('x', cx);
        tSlot.setAttribute('y', 112);
        tSlot.setAttribute('class', 'slot-label');
        tSlot.textContent = s.slots[idx];
        svg.appendChild(tSlot);

        const tLet = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tLet.setAttribute('x', cx);
        tLet.setAttribute('y', 126);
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
 * Initialize or load a machine-checked Hop 0-5 verification ledger (.verify-tmp/ledger.json)
 * @param {object} options
 * @param {Array|object} options.dataset
 * @param {string} [options.datasetPath]
 * @param {string} [options.dataDir]
 * @param {string} options.ledgerPath
 * @returns {object}
 */
function initVerificationLedger(options = {}) {
  const { dataset, datasetPath = '', dataDir = process.cwd(), ledgerPath } = options;
  const normalized = normalizeDatasetStaves(dataset, dataDir);

  const staveEntries = {};
  for (const st of normalized.staves) {
    staveEntries[st.uid] = {
      pageNumber: st.pageNumber,
      staveIndex: st.staveIndex,
      clef: st.clef,
      noteCount: st.keys.length,
      first4: st.anchors.firstSummary,
      last4: st.anchors.lastSummary,
      status: 'PENDING',
      attempts: 0,
      lastFailure: null
    };
  }

  const pageEntries = {};
  for (const p of normalized.pages) {
    pageEntries[`p${String(p.pageNumber).padStart(2, '0')}`] = {
      pageNumber: p.pageNumber,
      slug: p.slug,
      title: p.title,
      type: p.type,
      orientation: p.orientation,
      staveCount: p.staveCount,
      status: 'PENDING',
      attempts: 0,
      lastFailure: null
    };
  }

  const ledger = {
    version: 1,
    title: normalized.title,
    mode: normalized.mode,
    datasetPath,
    updatedAt: new Date().toISOString(),
    hops: {
      hop0_ingest: { status: 'PENDING', pagesExtracted: 0, method: null },
      hop1_musicLint: { status: 'PENDING', errors: 0, warnings: 0 },
      hop2_boundary: { status: 'PENDING', staves: staveEntries },
      hop3_fullAudit: { status: 'PENDING', pages: pageEntries },
      hop4_layoutLint: { status: 'PENDING', errors: 0, warnings: 0 },
      hop5_evaluator: { status: 'PENDING', verdict: null, notes: '' }
    }
  };

  if (ledgerPath) {
    fs.mkdirSync(path.dirname(path.resolve(ledgerPath)), { recursive: true });
    fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2), 'utf8');
  }
  return ledger;
}

/**
 * Update a hop or stave/page status inside a verification ledger with bounded retry tracking.
 * @param {string} ledgerPath
 * @param {object} update
 * @returns {object}
 */
function updateVerificationLedger(ledgerPath, update = {}) {
  const resolved = path.resolve(ledgerPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Verification ledger not found: ${resolved}`);
  }
  const ledger = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  const { hop, target, status, reason, meta } = update;

  if (!ledger.hops || !ledger.hops[hop]) {
    throw new Error(`Unknown verification hop: ${hop}`);
  }

  const hopObj = ledger.hops[hop];
  const normStatus = String(status || '').toUpperCase();

  if (hop === 'hop2_boundary' && target) {
    if (!hopObj.staves[target]) {
      throw new Error(`Unknown stave target "${target}" in hop2_boundary`);
    }
    const st = hopObj.staves[target];
    st.attempts = (st.attempts || 0) + 1;
    st.status = normStatus;
    st.lastFailure = normStatus === 'FAIL' ? (reason || 'Boundary mismatch') : null;
    const allStaves = Object.values(hopObj.staves);
    hopObj.status = allStaves.every(s => s.status === 'PASS')
      ? 'PASS'
      : (allStaves.some(s => s.status === 'FAIL') ? 'FAIL' : 'PENDING');
  } else if (hop === 'hop3_fullAudit' && target) {
    if (!hopObj.pages[target]) {
      throw new Error(`Unknown page target "${target}" in hop3_fullAudit`);
    }
    const pg = hopObj.pages[target];
    pg.attempts = (pg.attempts || 0) + 1;
    pg.status = normStatus;
    pg.lastFailure = normStatus === 'FAIL' ? (reason || 'Visual mismatch') : null;
    const allPages = Object.values(hopObj.pages);
    hopObj.status = allPages.every(p => p.status === 'PASS')
      ? 'PASS'
      : (allPages.some(p => p.status === 'FAIL') ? 'FAIL' : 'PENDING');
  } else {
    hopObj.status = normStatus;
    if (reason !== undefined) hopObj.notes = reason;
    if (meta && typeof meta === 'object') Object.assign(hopObj, meta);
  }

  ledger.updatedAt = new Date().toISOString();
  fs.writeFileSync(resolved, JSON.stringify(ledger, null, 2), 'utf8');
  return ledger;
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
  staffSlotLabel,
  extractBoundaryAnchors,
  normalizeDatasetStaves,
  verifyNoteDataset,
  toWslPath,
  extractRawScanFromPdf,
  rasterizePdfPages,
  detectStaveBands,
  cropAndGridScanImage,
  measureStaveInkCentroid,
  analyzeStaveInkShift,
  buildBoundaryAuditSheet,
  buildComparisonSheet,
  initVerificationLedger,
  updateVerificationLedger,
  cleanupTempDir
};
