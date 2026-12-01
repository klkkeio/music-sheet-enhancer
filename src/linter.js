/**
 * linter.js - Automated Music-Theory, Rendered Layout (DOM/SVG), Ledger & Code Linter
 * Zero external dependencies: uses Node built-ins + existing headless Edge/Chrome (--dump-dom)
 * to verify:
 *   1. Music-theory & dataset lint (schema, counts, stepwise/maxInterval, lines/spaces, beat sums,
 *      grand-staff RH/LH sync, 5-finger transposition anchor heuristics, First4/Last4 fingerprints)
 *   2. Rendered HTML DOM/SVG layout lint (heading segmentation Gestalt proximity ratio,
 *      SVG text/graphic collisions, arrowhead markers, A4 page overflow, inline glyph alignment, JS errors)
 *   3. Hop 0-5 verification ledger gate (ensures 100% page/stave coverage & bounded retries)
 *   4. Repository code, JSON, and SKILL.md CLI sync lint
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const { validateExercises, NOTE_KEY_REGEX, VALID_CLEFS } = require('./validator');
const { findBrowserExecutable } = require('./pdf-renderer');
const { diatonicValue, staffSlotLabel, extractBoundaryAnchors } = require('./verifier');

const DURATION_BEATS = {
  w: 4,
  wr: 4,
  hd: 3,
  h: 2,
  hr: 2,
  qd: 1.5,
  q: 1,
  qr: 1,
  '8': 0.5,
  '8r': 0.5,
  '16': 0.25,
  '16r': 0.25
};

// Standard beginner 5-finger hand positions (minPitch..maxPitch) that rarely indicate transposition errors
const STANDARD_FIVE_FINGER_RANGES = new Set([
  'treble:c/4..g/4',
  'treble:g/4..d/5',
  'treble:c/5..g/5',
  'treble:f/4..c/5',
  'treble:d/4..a/4',
  'treble:e/4..b/4',
  'bass:c/3..g/3',
  'bass:g/2..d/3',
  'bass:f/3..c/4',
  'bass:c/2..g/2',
  'bass:d/3..a/3'
]);

function parseTimeSignatureQuarterBeats(timeSig) {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(timeSig || '').trim());
  if (!m) return null;
  const num = Number(m[1]);
  const den = Number(m[2]);
  if (!num || !den) return null;
  return num * (4 / den);
}

function checkFiveFingerAnchorHeuristic(clef, keys, label, warnings) {
  if (!Array.isArray(keys) || keys.length < 8) return;
  const vals = keys.map(diatonicValue).filter(v => !Number.isNaN(v));
  if (vals.length !== keys.length) return;
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  // Only apply to 5-finger span drills (span === 4 diatonic steps = 5th)
  if (maxVal - minVal !== 4) return;

  const minKey = keys[vals.indexOf(minVal)].toLowerCase();
  const maxKey = keys[vals.indexOf(maxVal)].toLowerCase();
  const sig = `${clef}:${minKey}..${maxKey}`;
  if (!STANDARD_FIVE_FINGER_RANGES.has(sig)) {
    warnings.push({
      code: 'SUSPECT_TRANSPOSITION_ANCHOR',
      location: label,
      message: `5-finger span ${minKey}..${maxKey} (${staffSlotLabel(minKey, clef)}..${staffSlotLabel(maxKey, clef)}) is non-standard for ${clef} clef — double-check Hop 2 First-4/Last-4 staff slots for an off-by-a-third shift.`
    });
  }
}

/**
 * Lint a music dataset (either single-sheet exercises[] / { exercises } or multi-page tutorial { pages })
 * @param {Array|object} data
 * @param {object} [options]
 * @param {string} [options.dataDir]
 * @param {boolean} [options.stepwise]
 * @param {number} [options.maxInterval]
 * @returns {{ valid: boolean, mode: string, errors: Array, warnings: Array, staves: Array, totalNotes: number }}
 */
function lintMusicDataset(data, options = {}) {
  const dataDir = options.dataDir || process.cwd();
  const errors = [];
  const warnings = [];
  const staves = [];
  let totalNotes = 0;

  const checkStaveKeys = ({ uid, clef, keys, letters, category, expectedCount, stepwise, maxInterval }) => {
    if (!VALID_CLEFS.has(clef)) {
      errors.push({ code: 'INVALID_CLEF', location: uid, message: `Invalid clef "${clef}"` });
      return;
    }
    if (!Array.isArray(keys) || keys.length === 0) {
      errors.push({ code: 'EMPTY_STAVE', location: uid, message: 'Stave has no notes' });
      return;
    }

    totalNotes += keys.length;

    if (Number.isInteger(expectedCount) && keys.length !== expectedCount) {
      errors.push({
        code: 'NOTE_COUNT_MISMATCH',
        location: uid,
        message: `Expected ${expectedCount} notes, got ${keys.length}`
      });
    }

    for (let i = 0; i < keys.length; i++) {
      const k = String(keys[i] || '').toLowerCase().trim();
      if (!NOTE_KEY_REGEX.test(k)) {
        errors.push({ code: 'INVALID_KEY', location: `${uid}#${i + 1}`, message: `Malformed pitch key "${keys[i]}"` });
        continue;
      }

      if (letters && letters[i]) {
        const expectedLetter = k.split('/')[0].toUpperCase();
        const actualLetter = String(letters[i]).trim().toUpperCase();
        if (expectedLetter !== actualLetter) {
          errors.push({
            code: 'LETTER_KEY_MISMATCH',
            location: `${uid}#${i + 1}`,
            message: `Note letter "${actualLetter}" disagrees with pitch key "${k}" (expected "${expectedLetter}")`
          });
        }
      }

      const slot = staffSlotLabel(k, clef);
      if (category === 'lines' && !(slot.startsWith('L') || slot.startsWith('Led'))) {
        errors.push({
          code: 'CATEGORY_LINES_VIOLATION',
          location: `${uid}#${i + 1}`,
          message: `Lines-only stave contains space note ${k} (${slot})`
        });
      }
      if (category === 'spaces' && !(slot.startsWith('S') || slot.startsWith('Sp'))) {
        errors.push({
          code: 'CATEGORY_SPACES_VIOLATION',
          location: `${uid}#${i + 1}`,
          message: `Spaces-only stave contains line note ${k} (${slot})`
        });
      }

      if (i > 0) {
        const prev = String(keys[i - 1] || '').toLowerCase().trim();
        const diff = diatonicValue(k) - diatonicValue(prev);
        if (!Number.isNaN(diff)) {
          if (stepwise && Math.abs(diff) !== 1) {
            errors.push({
              code: 'STEPWISE_VIOLATION',
              location: `${uid}#${i}->${i + 1}`,
              message: `Non-stepwise leap ${prev} -> ${k} (diff=${diff}, expected ±1)`
            });
          } else if (Number.isInteger(maxInterval) && maxInterval > 0 && (Math.abs(diff) === 0 || Math.abs(diff) > maxInterval)) {
            errors.push({
              code: 'MAX_INTERVAL_VIOLATION',
              location: `${uid}#${i}->${i + 1}`,
              message: `Interval ${prev} -> ${k} has |diff|=${Math.abs(diff)} outside [1..${maxInterval}]`
            });
          }
        }
      }
    }

    checkFiveFingerAnchorHeuristic(clef, keys, uid, warnings);

    const anchors = extractBoundaryAnchors(keys, clef, 4);
    staves.push({
      uid,
      clef,
      count: keys.length,
      first4: anchors.firstSummary,
      last4: anchors.lastSummary
    });
  };

  // Multi-page tutorial dataset
  if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray(data.pages)) {
    for (const rawPage of data.pages) {
      const pageNum = rawPage.pageNumber || 0;
      const pTag = `p${String(pageNum).padStart(2, '0')}`;

      if (!rawPage.type) {
        errors.push({ code: 'MISSING_PAGE_TYPE', location: pTag, message: 'Page missing "type" field' });
        continue;
      }

      if (rawPage.sourceFile) {
        const srcPath = path.resolve(dataDir, rawPage.sourceFile);
        if (!fs.existsSync(srcPath)) {
          errors.push({ code: 'MISSING_SOURCE_FILE', location: pTag, message: `Referenced sourceFile not found: ${rawPage.sourceFile}` });
          continue;
        }
        const srcData = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
        const srcVal = validateExercises(srcData);
        if (!srcVal.valid) {
          for (const err of srcVal.errors) {
            errors.push({ code: 'SOURCE_SCHEMA_ERROR', location: pTag, message: err });
          }
          continue;
        }
        srcVal.sanitized.forEach((ex, idx) => {
          checkStaveKeys({
            uid: `${pTag}-s${idx + 1}`,
            clef: ex.clef,
            keys: ex.notes.map(n => n.key),
            letters: ex.notes.map(n => n.letter),
            category: ex.category,
            expectedCount: ex.expectedCount,
            stepwise: Boolean(rawPage.stepwise || (srcVal.meta && srcVal.meta.stepwise)),
            maxInterval: rawPage.maxInterval
          });
        });
        continue;
      }

      if (rawPage.type === 'whole-note-drills' || rawPage.type === 'note-names' || rawPage.type === 'singing-notes') {
        (rawPage.staves || []).forEach((st, idx) => {
          const keys = Array.isArray(st.keys) ? st.keys : (st.notes || []).map(n => n.key);
          checkStaveKeys({
            uid: `${pTag}-s${idx + 1}`,
            clef: String(st.clef || 'treble').toLowerCase(),
            keys,
            category: st.category || 'mixed',
            expectedCount: st.expectedCount,
            stepwise: Boolean(rawPage.stepwise),
            maxInterval: rawPage.maxInterval
          });
        });
      } else if (rawPage.type === 'interval-intro') {
        let sIdx = 1;
        for (const sec of (rawPage.sections || [])) {
          for (const st of (sec.staves || [])) {
            checkStaveKeys({
              uid: `${pTag}-s${sIdx++}`,
              clef: String(st.clef || 'treble').toLowerCase(),
              keys: st.keys || [],
              category: 'mixed',
              stepwise: false,
              maxInterval: null
            });
          }
        }
      } else if (rawPage.type === 'time-signatures') {
        (rawPage.rhythms || []).forEach((r, rIdx) => {
          const expectedBeats = parseTimeSignatureQuarterBeats(r.timeSig);
          if (expectedBeats === null) {
            errors.push({ code: 'INVALID_TIME_SIG', location: `${pTag}-r${rIdx + 1}`, message: `Invalid time signature "${r.timeSig}"` });
            return;
          }
          (r.bars || []).forEach((bar, bIdx) => {
            let sum = 0;
            for (const note of bar) {
              const beats = DURATION_BEATS[note.dur];
              if (beats === undefined) {
                errors.push({ code: 'INVALID_DURATION', location: `${pTag}-r${rIdx + 1}-b${bIdx + 1}`, message: `Unknown duration "${note.dur}"` });
              } else {
                sum += beats;
              }
            }
            if (Math.abs(sum - expectedBeats) > 1e-6) {
              errors.push({
                code: 'BEAT_SUM_MISMATCH',
                location: `${pTag}-r${rIdx + 1}-b${bIdx + 1}`,
                message: `Bar sums to ${sum} quarter beats, expected ${expectedBeats} for ${r.timeSig}`
              });
            }
          });
        });
      } else if (rawPage.type === 'grand-staff-drills') {
        const expectedBeats = parseTimeSignatureQuarterBeats(rawPage.timeSig);
        if (expectedBeats === null) {
          errors.push({ code: 'INVALID_TIME_SIG', location: pTag, message: `Invalid time signature "${rawPage.timeSig}"` });
        }
        (rawPage.systems || []).forEach((sys, sIdx) => {
          const rhKeys = [];
          const lhKeys = [];
          (sys.bars || []).forEach((bar, bIdx) => {
            for (const hand of ['rh', 'lh']) {
              const list = bar[hand] || [];
              let sum = 0;
              for (const tok of list) {
                const [pitch, dur] = String(tok).split(':');
                if (!NOTE_KEY_REGEX.test(String(pitch || '').toLowerCase())) {
                  errors.push({ code: 'INVALID_KEY', location: `${pTag}-sys${sIdx + 1}-b${bIdx + 1}-${hand}`, message: `Malformed token "${tok}"` });
                }
                const beats = DURATION_BEATS[dur];
                if (beats === undefined) {
                  errors.push({ code: 'INVALID_DURATION', location: `${pTag}-sys${sIdx + 1}-b${bIdx + 1}-${hand}`, message: `Unknown duration in "${tok}"` });
                } else {
                  sum += beats;
                }
                if (hand === 'rh') rhKeys.push(pitch);
                else lhKeys.push(pitch);
              }
              if (expectedBeats !== null && Math.abs(sum - expectedBeats) > 1e-6) {
                errors.push({
                  code: 'BEAT_SUM_MISMATCH',
                  location: `${pTag}-sys${sIdx + 1}-b${bIdx + 1}-${hand}`,
                  message: `${hand.toUpperCase()} bar sums to ${sum} beats, expected ${expectedBeats} (${rawPage.timeSig})`
                });
              }
            }
            if (Array.isArray(bar.rhFingers) && bar.rhFingers.length > (bar.rh || []).length) {
              errors.push({ code: 'FINGER_COUNT_OVERFLOW', location: `${pTag}-sys${sIdx + 1}-b${bIdx + 1}-rh`, message: 'More RH fingerings than notes' });
            }
            if (Array.isArray(bar.lhFingers) && bar.lhFingers.length > (bar.lh || []).length) {
              errors.push({ code: 'FINGER_COUNT_OVERFLOW', location: `${pTag}-sys${sIdx + 1}-b${bIdx + 1}-lh`, message: 'More LH fingerings than notes' });
            }
          });
          if (rhKeys.length > 0) {
            totalNotes += rhKeys.length;
            const a = extractBoundaryAnchors(rhKeys, 'treble', 4);
            staves.push({ uid: `${pTag}-sys${sIdx + 1}-rh`, clef: 'treble', count: rhKeys.length, first4: a.firstSummary, last4: a.lastSummary });
          }
          if (lhKeys.length > 0) {
            totalNotes += lhKeys.length;
            const a = extractBoundaryAnchors(lhKeys, 'bass', 4);
            staves.push({ uid: `${pTag}-sys${sIdx + 1}-lh`, clef: 'bass', count: lhKeys.length, first4: a.firstSummary, last4: a.lastSummary });
          }
        });
      } else if (rawPage.type === 'singing-exercise') {
        const expectedBeats = parseTimeSignatureQuarterBeats(rawPage.timeSig || '4/4');
        const clef = String(rawPage.clef || 'treble').toLowerCase();
        (rawPage.systems || []).forEach((sys, sIdx) => {
          const sysKeys = [];
          (sys.bars || []).forEach((bar, bIdx) => {
            let sum = 0;
            for (const tok of (bar.notes || [])) {
              const [pitch, dur] = String(tok).split(':');
              if (!NOTE_KEY_REGEX.test(String(pitch || '').toLowerCase())) {
                errors.push({ code: 'INVALID_KEY', location: `${pTag}-sys${sIdx + 1}-b${bIdx + 1}`, message: `Malformed token "${tok}"` });
              }
              const beats = DURATION_BEATS[dur];
              if (beats === undefined) {
                errors.push({ code: 'INVALID_DURATION', location: `${pTag}-sys${sIdx + 1}-b${bIdx + 1}`, message: `Unknown duration in "${tok}"` });
              } else {
                sum += beats;
              }
              sysKeys.push(pitch);
            }
            if (expectedBeats !== null && Math.abs(sum - expectedBeats) > 1e-6) {
              errors.push({
                code: 'BEAT_SUM_MISMATCH',
                location: `${pTag}-sys${sIdx + 1}-b${bIdx + 1}`,
                message: `Bar sums to ${sum} beats, expected ${expectedBeats}`
              });
            }
          });
          if (sysKeys.length > 0) {
            totalNotes += sysKeys.length;
            const a = extractBoundaryAnchors(sysKeys, clef, 4);
            staves.push({ uid: `${pTag}-sys${sIdx + 1}`, clef, count: sysKeys.length, first4: a.firstSummary, last4: a.lastSummary });
          }
        });
      }
    }

    return {
      valid: errors.length === 0,
      mode: 'tutorial',
      errors,
      warnings,
      staves,
      totalNotes
    };
  }

  // Single-sheet exercises[] dataset
  const validation = validateExercises(data);
  if (!validation.valid) {
    return {
      valid: false,
      mode: 'single',
      errors: validation.errors.map(msg => ({ code: 'SCHEMA_ERROR', location: 'dataset', message: msg })),
      warnings,
      staves,
      totalNotes: 0
    };
  }

  const checkStepwise = options.stepwise !== undefined
    ? Boolean(options.stepwise)
    : Boolean(validation.meta && validation.meta.stepwise);

  for (const ex of validation.sanitized) {
    checkStaveKeys({
      uid: `p01-s${ex.id}`,
      clef: ex.clef,
      keys: ex.notes.map(n => n.key),
      letters: ex.notes.map(n => n.letter),
      category: ex.category,
      expectedCount: ex.expectedCount,
      stepwise: checkStepwise,
      maxInterval: options.maxInterval
    });
  }

  return {
    valid: errors.length === 0,
    mode: 'single',
    errors,
    warnings,
    staves,
    totalNotes
  };
}

/**
 * Build the client-side DOM/SVG geometry inspection script injected during headless --dump-dom layout lint.
 * @param {object} cfg
 * @returns {string}
 */
function buildLayoutProbeScript(cfg) {
  const safeCfg = JSON.stringify(cfg).replace(/</g, '\\u003c');
  return `
<script id="mse-layout-probe">
(function() {
  const cfg = ${safeCfg};
  const errors = [];
  const warnings = [];
  const metrics = { pages: 0, headingsChecked: 0, svgsChecked: 0 };

  if (Array.isArray(window.__mseErrors) && window.__mseErrors.length > 0) {
    window.__mseErrors.forEach(msg => {
      errors.push({ code: 'JS_RUNTIME_ERROR', location: 'page', message: msg });
    });
  }

  function intersectArea(a, b) {
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ox <= 0 || oy <= 0) return { ox: 0, oy: 0 };
    return { ox, oy };
  }

  function isSmuflGlyphText(str) {
    return /^[\uE000-\uF8FF\s]+$/.test(str || '');
  }

  function getTrueVisualBounds(el) {
    if (!el) return null;
    const svg = el.tagName && el.tagName.toLowerCase() === 'svg' ? el : (el.querySelector ? el.querySelector('svg') : null);
    if (!svg) {
      const r = el.getBoundingClientRect();
      return (r.width > 0 || r.height > 0) ? r : null;
    }
    const nodes = svg.querySelectorAll('text, path, line, rect, circle, ellipse, polygon');
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    let found = false;
    nodes.forEach(n => {
      if (n.closest('defs, marker')) return;
      if (n.tagName.toLowerCase() === 'text') {
        const txt = (n.textContent || '').trim();
        // Bravura/SMuFL music glyphs use Private Use Area codepoints with ~140px empty em-box height;
        // exclude them so visual bounds reflect real staff lines, stems, beams, and readable text.
        if (!txt || isSmuflGlyphText(txt)) return;
      }
      const r = n.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      found = true;
      if (r.top < top) top = r.top;
      if (r.bottom > bottom) bottom = r.bottom;
      if (r.left < left) left = r.left;
      if (r.right > right) right = r.right;
    });
    if (!found) {
      const r = svg.getBoundingClientRect();
      return (r.width > 0 || r.height > 0) ? r : null;
    }
    return { top, bottom, left, right, width: right - left, height: bottom - top };
  }

  const pageEls = Array.from(document.querySelectorAll('.page'));
  const containers = pageEls.length > 0 ? pageEls : [document.body];
  metrics.pages = containers.length;

  containers.forEach((pageEl, pIdx) => {
    const pageLabel = 'page-' + (pageEl.getAttribute('data-page') || (pIdx + 1));
    const pageRect = pageEl.getBoundingClientRect();

    // 1. Page overflow check
    if (pageEl !== document.body && pageEl.clientHeight > 0) {
      const ovY = pageEl.scrollHeight - pageEl.clientHeight;
      const ovX = pageEl.scrollWidth - pageEl.clientWidth;
      if (ovY > cfg.maxOverflowPx) {
        errors.push({ code: 'PAGE_OVERFLOW_Y', location: pageLabel, message: 'Vertical page overflow by ' + Math.round(ovY) + 'px' });
      }
      if (ovX > cfg.maxOverflowPx) {
        errors.push({ code: 'PAGE_OVERFLOW_X', location: pageLabel, message: 'Horizontal page overflow by ' + Math.round(ovX) + 'px' });
      }
    }

    // 2. Heading segmentation (Gestalt Law of Proximity: space above > space below)
    const headings = Array.from(pageEl.querySelectorAll('.interval-heading, .nn-heading, .ts-rhythm-heading, .section-heading, h2, h3'));
    headings.forEach((hEl, hIdx) => {
      const hRect = hEl.getBoundingClientRect();
      if (hRect.height === 0) return;
      metrics.headingsChecked++;
      const hText = (hEl.textContent || '').trim().slice(0, 48);
      const loc = pageLabel + ' heading[' + (hIdx + 1) + '] "' + hText + '"';

      // Find next visual stave element
      let nextEl = hEl.nextElementSibling;
      if (!nextEl && hEl.parentElement) nextEl = hEl.parentElement.nextElementSibling;
      const nextBounds = getTrueVisualBounds(nextEl);

      // Find previous visual element (sibling or previous section block)
      let prevEl = hEl.previousElementSibling;
      let precededByHeader = false;
      if (!prevEl && hEl.parentElement) {
        const parentPrev = hEl.parentElement.previousElementSibling;
        if (parentPrev) {
          prevEl = parentPrev;
          if (parentPrev.classList && parentPrev.classList.contains('header')) precededByHeader = true;
        } else if (hEl.parentElement.parentElement) {
          const grandPrev = hEl.parentElement.parentElement.previousElementSibling;
          if (grandPrev) {
            prevEl = grandPrev;
            if (grandPrev.classList && grandPrev.classList.contains('header')) precededByHeader = true;
          }
        }
      }
      // If prevEl is a section container holding multiple staves, measure from its last stave child
      let prevBounds = null;
      if (prevEl) {
        const innerSvgs = prevEl.querySelectorAll ? prevEl.querySelectorAll('svg') : [];
        if (innerSvgs.length > 0) {
          prevBounds = getTrueVisualBounds(innerSvgs[innerSvgs.length - 1]);
        } else {
          prevBounds = getTrueVisualBounds(prevEl);
        }
      }

      if (nextBounds) {
        const gapBelow = nextBounds.top - hRect.bottom;
        if (gapBelow < cfg.minHeadingGapBelowPx) {
          errors.push({
            code: 'HEADING_STAVE_COLLISION',
            location: loc,
            message: 'Heading too close to its stave below (gapBelow=' + gapBelow.toFixed(1) + 'px, min=' + cfg.minHeadingGapBelowPx + 'px)'
          });
        }
        if (prevBounds) {
          const gapAbove = hRect.top - prevBounds.bottom;
          const minAbove = precededByHeader ? cfg.minHeadingGapAfterHeaderPx : cfg.minHeadingGapAbovePx;
          if (gapAbove < minAbove) {
            errors.push({
              code: 'HEADING_SEGMENTATION_GAP',
              location: loc,
              message: 'Insufficient whitespace above heading (gapAbove=' + gapAbove.toFixed(1) + 'px < min ' + minAbove + 'px; gapBelow=' + gapBelow.toFixed(1) + 'px)'
            });
          } else if (!precededByHeader && gapBelow > 4) {
            const ratio = gapAbove / gapBelow;
            if (ratio < cfg.minProximityRatio) {
              errors.push({
                code: 'HEADING_PROXIMITY_RATIO',
                location: loc,
                message: 'Heading segmentation ratio too low: gapAbove(' + gapAbove.toFixed(1) + 'px) / gapBelow(' + gapBelow.toFixed(1) + 'px) = ' + ratio.toFixed(2) + ' < ' + cfg.minProximityRatio
              });
            } else if (ratio < cfg.warnProximityRatio) {
              warnings.push({
                code: 'HEADING_PROXIMITY_TIGHT',
                location: loc,
                message: 'Heading whitespace above could be more generous: ratio=' + ratio.toFixed(2) + ' (gapAbove=' + gapAbove.toFixed(1) + 'px, gapBelow=' + gapBelow.toFixed(1) + 'px)'
              });
            }
          }
        }
      }
    });

    // 3. SVG text overlap, fingering/beat-count collisions & arrowhead marker checks
    const svgs = Array.from(pageEl.querySelectorAll('svg'));
    svgs.forEach((svg, sIdx) => {
      metrics.svgsChecked++;
      const sLoc = pageLabel + ' svg[' + (sIdx + 1) + ']';
      const texts = Array.from(svg.querySelectorAll('text')).map(t => ({
        el: t,
        text: (t.textContent || '').trim(),
        cls: t.getAttribute('class') || '',
        rect: t.getBoundingClientRect()
      })).filter(t => t.text.length > 0 && !isSmuflGlyphText(t.text) && t.rect.width > 0 && t.rect.height > 0);

      // Pairwise text-vs-text overlap
      for (let i = 0; i < texts.length; i++) {
        for (let j = i + 1; j < texts.length; j++) {
          const { ox, oy } = intersectArea(texts[i].rect, texts[j].rect);
          if (ox > 2.5 && oy > 2.5) {
            errors.push({
              code: 'SVG_TEXT_OVERLAP',
              location: sLoc,
              message: 'Overlapping SVG text "' + texts[i].text + '" and "' + texts[j].text + '" (' + ox.toFixed(1) + 'x' + oy.toFixed(1) + 'px)'
            });
          }
        }
      }

      // Check fingerings & beat counts against non-stave-line graphical ink
      const guardedTexts = texts.filter(t => /(finger-number|beat-count|note-name|ans-letter)/.test(t.cls));
      if (guardedTexts.length > 0) {
        const graphics = Array.from(svg.querySelectorAll('path, line, rect')).map(g => ({
          el: g,
          rect: g.getBoundingClientRect()
        })).filter(g => {
          if (g.el.closest('defs, marker')) return false;
          // Skip full-width stave lines and zero-area primitives
          if (g.rect.width < 1 || g.rect.height < 1) return false;
          if (g.rect.width > 120 && g.rect.height < 4) return false;
          return true;
        });

        guardedTexts.forEach(t => {
          for (const g of graphics) {
            const { ox, oy } = intersectArea(t.rect, g.rect);
            if (ox > 3 && oy > 3) {
              warnings.push({
                code: 'SVG_GRAPHIC_COLLISION',
                location: sLoc,
                message: 'Label "' + t.text + '" (' + t.cls + ') intersects notation glyph/beam (' + ox.toFixed(1) + 'x' + oy.toFixed(1) + 'px)'
              });
              break;
            }
          }
        });
      }

      // Arrowhead marker integrity for step/interval annotations
      const hasIntervalText = texts.some(t => /^(Step up|Step down|3rd|4th|5th)$/i.test(t.text));
      if (hasIntervalText) {
        const hasMarker = Boolean(svg.querySelector('defs marker')) && Boolean(svg.querySelector('[marker-end], [marker-start]'));
        if (!hasMarker) {
          errors.push({
            code: 'MISSING_ARROWHEAD',
            location: sLoc,
            message: 'Interval/step annotation text present without SVG <marker> arrowheads'
          });
        }
      }

      // Check SVG bottom does not clip out of page container
      if (pageEl !== document.body && pageRect.height > 0) {
        const vb = getTrueVisualBounds(svg);
        if (vb && vb.bottom > pageRect.bottom + cfg.maxOverflowPx) {
          errors.push({
            code: 'SVG_CLIPPED_BOTTOM',
            location: sLoc,
            message: 'SVG visual ink extends ' + (vb.bottom - pageRect.bottom).toFixed(1) + 'px past page bottom'
          });
        }
      }
    });

    // 4. Inline glyph vertical alignment (e.g. Page 1 Note Values)
    const formulas = Array.from(pageEl.querySelectorAll('.nv-formula'));
    formulas.forEach((fEl, fIdx) => {
      const glyphSvg = fEl.querySelector('.nv-glyph svg');
      const beatsEl = fEl.querySelector('.nv-beats');
      if (!glyphSvg || !beatsEl) return;
      const svgRect = glyphSvg.getBoundingClientRect();
      const smuflText = Array.from(glyphSvg.querySelectorAll('text')).find(t => isSmuflGlyphText((t.textContent || '').trim()));
      let gTop = Infinity, gBottom = -Infinity;
      // Include stems/flags (<path>/<line>) in visual bounding box
      glyphSvg.querySelectorAll('path, line').forEach(p => {
        if (p.closest('defs, marker')) return;
        const r = p.getBoundingClientRect();
        if (r.height > 0) {
          if (r.top < gTop) gTop = r.top;
          if (r.bottom > gBottom) gBottom = r.bottom;
        }
      });
      if (smuflText) {
        const yAttr = parseFloat(smuflText.getAttribute('y'));
        if (!Number.isNaN(yAttr)) {
          const headY = svgRect.top + yAttr;
          if (headY - 5 < gTop) gTop = headY - 5;
          if (headY + 5 > gBottom) gBottom = headY + 5;
        }
      }
      const gMid = (gTop < gBottom) ? (gTop + gBottom) / 2 : (svgRect.top + svgRect.bottom) / 2;
      const bRect = beatsEl.getBoundingClientRect();
      if (bRect.height === 0) return;
      const bMid = (bRect.top + bRect.bottom) / 2;
      const delta = Math.abs(gMid - bMid);
      if (delta > 22) {
        errors.push({
          code: 'GLYPH_MISALIGNED',
          location: pageLabel + ' formula[' + (fIdx + 1) + ']',
          message: 'Inline note glyph vertically off-center from text by ' + delta.toFixed(1) + 'px'
        });
      } else if (delta > 14) {
        warnings.push({
          code: 'GLYPH_SLIGHT_OFFSET',
          location: pageLabel + ' formula[' + (fIdx + 1) + ']',
          message: 'Inline note glyph offset from text center by ' + delta.toFixed(1) + 'px'
        });
      }
    });
  });

  const out = document.createElement('script');
  out.type = 'application/json';
  out.id = 'mse-layout-lint-result';
  out.textContent = JSON.stringify({ errors, warnings, metrics });
  document.body.appendChild(out);
})();
</script>`;
}

/**
 * Run headless browser DOM/SVG layout & typography lint on a rendered HTML file.
 * @param {string} htmlPath
 * @param {object} [options]
 * @returns {{ valid: boolean, skipped?: boolean, reason?: string, errors: Array, warnings: Array, metrics: object }}
 */
function lintLayoutHtml(htmlPath, options = {}) {
  const resolved = path.resolve(htmlPath);
  if (!fs.existsSync(resolved)) {
    return {
      valid: false,
      errors: [{ code: 'FILE_NOT_FOUND', location: resolved, message: `HTML file not found: ${resolved}` }],
      warnings: [],
      metrics: {}
    };
  }

  const browser = findBrowserExecutable();
  if (!browser) {
    return {
      valid: !options.strictBrowser,
      skipped: true,
      reason: 'No headless browser (Edge/Chrome/Chromium) found; layout lint skipped.',
      errors: options.strictBrowser
        ? [{ code: 'NO_BROWSER', location: resolved, message: 'Headless browser required for --strict-browser layout lint' }]
        : [],
      warnings: options.strictBrowser
        ? []
        : [{ code: 'NO_BROWSER', location: resolved, message: 'Headless browser not found; layout lint skipped.' }],
      metrics: {}
    };
  }

  const cfg = {
    minHeadingGapAbovePx: options.minHeadingGapAbovePx !== undefined ? options.minHeadingGapAbovePx : 18,
    minHeadingGapAfterHeaderPx: options.minHeadingGapAfterHeaderPx !== undefined ? options.minHeadingGapAfterHeaderPx : 12,
    minHeadingGapBelowPx: options.minHeadingGapBelowPx !== undefined ? options.minHeadingGapBelowPx : 4,
    minProximityRatio: options.minProximityRatio !== undefined ? options.minProximityRatio : 1.4,
    warnProximityRatio: options.warnProximityRatio !== undefined ? options.warnProximityRatio : 1.8,
    maxOverflowPx: options.maxOverflowPx !== undefined ? options.maxOverflowPx : 6
  };

  let html = fs.readFileSync(resolved, 'utf8');
  const errorTrap = `<script>window.__mseErrors=[];window.addEventListener('error',function(e){window.__mseErrors.push(String(e.message||e));});</script>`;
  if (html.includes('<head>')) {
    html = html.replace('<head>', `<head>\n${errorTrap}`);
  } else {
    html = errorTrap + html;
  }

  const probe = buildLayoutProbeScript(cfg);
  if (html.includes('</body>')) {
    html = html.replace('</body>', `${probe}\n</body>`);
  } else {
    html += probe;
  }

  // Write temp file in same directory so any relative scripts/assets resolve cleanly
  const tmpFile = path.join(path.dirname(resolved), `.mse-lint-${process.pid}-${Date.now()}.html`);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mse-lint-profile-'));
  fs.writeFileSync(tmpFile, html, 'utf8');

  try {
    const fileUrl = pathToFileURL(tmpFile).href;
    const browserArgs = [
      '--headless',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${profileDir}`,
      '--virtual-time-budget=5000',
      '--dump-dom',
      fileUrl
    ];
    if (process.platform === 'linux') {
      browserArgs.unshift('--no-sandbox');
    }
    const res = spawnSync(browser, browserArgs, {
      encoding: 'utf8',
      timeout: options.timeout || 30000,
      maxBuffer: 25 * 1024 * 1024
    });

    if (res.error) {
      return {
        valid: false,
        errors: [{ code: 'BROWSER_ERROR', location: resolved, message: res.error.message }],
        warnings: [],
        metrics: {}
      };
    }

    const dom = res.stdout || '';
    const m = /<script[^>]*id="mse-layout-lint-result"[^>]*>([\s\S]*?)<\/script>/.exec(dom);
    if (!m) {
      return {
        valid: false,
        errors: [{ code: 'PROBE_MISSING', location: resolved, message: 'Layout lint probe did not emit results in headless browser DOM.' }],
        warnings: [],
        metrics: {}
      };
    }

    const parsed = JSON.parse(m[1]);
    return {
      valid: parsed.errors.length === 0,
      errors: parsed.errors,
      warnings: parsed.warnings,
      metrics: parsed.metrics
    };
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (_) {}
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

/**
 * Validate a Hop 0-5 verification ledger (.verify-tmp/ledger.json) before final delivery.
 * @param {string} ledgerPath
 * @param {object} [options]
 * @param {number} [options.maxAttempts=5]
 * @param {boolean} [options.requireEvaluator=true]
 * @returns {{ valid: boolean, errors: Array, warnings: Array, summary: object }}
 */
function lintVerificationLedger(ledgerPath, options = {}) {
  const maxAttempts = options.maxAttempts || 5;
  const requireEvaluator = options.requireEvaluator !== false;
  const errors = [];
  const warnings = [];
  const resolved = path.resolve(ledgerPath);

  if (!fs.existsSync(resolved)) {
    return {
      valid: false,
      errors: [{ code: 'LEDGER_MISSING', location: resolved, message: `Verification ledger not found: ${resolved}` }],
      warnings: [],
      summary: {}
    };
  }

  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch (err) {
    return {
      valid: false,
      errors: [{ code: 'LEDGER_INVALID_JSON', location: resolved, message: err.message }],
      warnings: [],
      summary: {}
    };
  }

  const hops = ledger.hops || {};
  if (!hops.hop1_musicLint || hops.hop1_musicLint.status !== 'PASS') {
    errors.push({ code: 'HOP1_INCOMPLETE', location: 'hop1_musicLint', message: `Hop 1 music lint status is ${hops.hop1_musicLint ? hops.hop1_musicLint.status : 'MISSING'} (expected PASS)` });
  }

  const staves = (hops.hop2_boundary && hops.hop2_boundary.staves) || {};
  const staveIds = Object.keys(staves);
  let boundaryPassed = 0;
  for (const id of staveIds) {
    const st = staves[id];
    if (st.status === 'PASS') {
      boundaryPassed++;
    } else {
      errors.push({
        code: 'HOP2_STAVE_NOT_PASSED',
        location: id,
        message: `Hop 2 boundary check (First 4 / Last 4) for ${id} is ${st.status}${st.lastFailure ? ` (${st.lastFailure})` : ''}`
      });
    }
    if ((st.attempts || 0) > maxAttempts) {
      errors.push({
        code: 'RETRY_BUDGET_EXCEEDED',
        location: id,
        message: `Stave ${id} exceeded bounded repair limit (${st.attempts} > ${maxAttempts}) — escalate to user`
      });
    }
  }

  const pages = (hops.hop3_fullAudit && hops.hop3_fullAudit.pages) || {};
  const pageIds = Object.keys(pages);
  let pagesPassed = 0;
  for (const pid of pageIds) {
    const pg = pages[pid];
    if (pg.status === 'PASS') {
      pagesPassed++;
    } else {
      errors.push({
        code: 'HOP3_PAGE_NOT_PASSED',
        location: pid,
        message: `Hop 3 full audit for ${pid} (${pg.title}) is ${pg.status}${pg.lastFailure ? ` (${pg.lastFailure})` : ''}`
      });
    }
    if ((pg.attempts || 0) > maxAttempts) {
      errors.push({
        code: 'RETRY_BUDGET_EXCEEDED',
        location: pid,
        message: `Page ${pid} exceeded bounded repair limit (${pg.attempts} > ${maxAttempts}) — escalate to user`
      });
    }
  }

  if (!hops.hop4_layoutLint || hops.hop4_layoutLint.status !== 'PASS') {
    errors.push({ code: 'HOP4_INCOMPLETE', location: 'hop4_layoutLint', message: `Hop 4 layout lint status is ${hops.hop4_layoutLint ? hops.hop4_layoutLint.status : 'MISSING'} (expected PASS)` });
  }

  const evalStatus = hops.hop5_evaluator ? hops.hop5_evaluator.status : 'MISSING';
  if (requireEvaluator && evalStatus !== 'PASS' && !(ledger.mode === 'single' && evalStatus === 'SKIPPED_SINGLE')) {
    errors.push({ code: 'HOP5_INCOMPLETE', location: 'hop5_evaluator', message: `Hop 5 independent pianist evaluator status is ${evalStatus} (expected PASS)` });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: {
      stavesPassed: `${boundaryPassed}/${staveIds.length}`,
      pagesPassed: `${pagesPassed}/${pageIds.length}`,
      hop1: hops.hop1_musicLint ? hops.hop1_musicLint.status : 'MISSING',
      hop4: hops.hop4_layoutLint ? hops.hop4_layoutLint.status : 'MISSING',
      hop5: evalStatus
    }
  };
}

/**
 * Lint repository JS syntax, JSON data/locale files, and SKILL.md CLI reference synchronization.
 * @param {string} [rootDir]
 * @returns {{ valid: boolean, errors: Array, warnings: Array, checkedFiles: number }}
 */
function lintCodebase(rootDir = path.resolve(__dirname, '..')) {
  const errors = [];
  const warnings = [];
  let checkedFiles = 0;

  const collectFiles = (dir, ext) => {
    const abs = path.join(rootDir, dir);
    if (!fs.existsSync(abs)) return [];
    return fs.readdirSync(abs)
      .filter(f => f.endsWith(ext))
      .map(f => path.join(abs, f));
  };

  // 1. Check JS syntax
  const jsFiles = [
    ...collectFiles('src', '.js'),
    ...collectFiles('bin', '.js'),
    ...collectFiles('tests', '.js')
  ];
  for (const f of jsFiles) {
    checkedFiles++;
    const res = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    if (res.status !== 0) {
      errors.push({
        code: 'JS_SYNTAX_ERROR',
        location: path.relative(rootDir, f),
        message: (res.stderr || res.stdout || 'Syntax check failed').trim()
      });
    }
  }

  // 2. Check JSON validity
  const jsonFiles = [
    path.join(rootDir, 'package.json'),
    path.join(rootDir, 'plugin.json'),
    ...collectFiles('data', '.json'),
    ...collectFiles('locales', '.json')
  ].filter(f => fs.existsSync(f));

  for (const f of jsonFiles) {
    checkedFiles++;
    try {
      JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch (err) {
      errors.push({
        code: 'JSON_PARSE_ERROR',
        location: path.relative(rootDir, f),
        message: err.message
      });
    }
  }

  // 3. Check SKILL.md references current CLI tools
  const skillPath = path.join(rootDir, 'skills', 'music-sheet-enhancer', 'SKILL.md');
  if (fs.existsSync(skillPath)) {
    checkedFiles++;
    const skillText = fs.readFileSync(skillPath, 'utf8');
    for (const tool of ['bin/cli.js', 'bin/verify.js', 'bin/lint.js']) {
      if (!skillText.includes(tool)) {
        warnings.push({
          code: 'SKILL_DOC_DRIFT',
          location: 'skills/music-sheet-enhancer/SKILL.md',
          message: `SKILL.md does not reference "${tool}"`
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checkedFiles
  };
}

module.exports = {
  DURATION_BEATS,
  STANDARD_FIVE_FINGER_RANGES,
  lintMusicDataset,
  lintLayoutHtml,
  lintVerificationLedger,
  lintCodebase
};
