/**
 * tutorial-generator.js - Multi-Type Clean 1:1 Music Sheet Tutorial Renderer
 * Renders all 14 pages of the Music Sheet Tutorial (note values, note names,
 * whole-note drills, time signatures & rhythm clapping, step/skip intros,
 * grand-staff finger drills, singing exercises, and landscape solfa drills)
 * using VexFlow 5 vector engraving.
 */

const fs = require('fs');
const path = require('path');
const { escapeHtml } = require('./validator');

const VEXFLOW_CDN = 'https://cdn.jsdelivr.net/npm/vexflow@5.0.0/build/cjs/vexflow.js';

function getVexFlowScript(standalone = true) {
  if (standalone) {
    const localPaths = [
      path.resolve(__dirname, '..', 'node_modules', 'vexflow', 'build', 'cjs', 'vexflow.js'),
      path.resolve(__dirname, '..', 'vendor', 'vexflow.js')
    ];
    for (const p of localPaths) {
      if (fs.existsSync(p)) {
        try {
          return `<script>${fs.readFileSync(p, 'utf8')}</script>`;
        } catch (_) {}
      }
    }
  }
  return `<script src="node_modules/vexflow/build/cjs/vexflow.js" onerror="this.onerror=null;this.src='${VEXFLOW_CDN}'"></script>`;
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/**
 * Resolve external sourceFile references (e.g. note-exercises.json, note-step-on-staff.json)
 * into a uniform `staves` array on the page object.
 */
function resolvePageData(page, dataDir) {
  const resolved = JSON.parse(JSON.stringify(page));
  if (resolved.sourceFile) {
    const srcPath = path.resolve(dataDir, resolved.sourceFile);
    const raw = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
    const list = Array.isArray(raw) ? raw : raw.exercises;
    resolved.staves = list.map((ex, idx) => ({
      clef: ex.clef,
      finger: ex.finger || null,
      leftLabel: (resolved.leftLabels && resolved.leftLabels[idx] !== undefined)
        ? resolved.leftLabels[idx]
        : (ex.leftLabel || null),
      endBarType: ex.endBarType || 'single',
      keys: ex.notes.map(n => n.key)
    }));
  }
  return resolved;
}

/**
 * Build crisp SVG pie chart for Page 1 Note Values.
 */
function renderPieSvg(slices, shaded) {
  const cx = 84;
  const cy = 84;
  const r = 74;
  const shadedSet = new Set(shaded);
  const paths = [];

  for (let i = 0; i < slices; i++) {
    const startAngle = -Math.PI / 2 + (i * 2 * Math.PI) / slices;
    const endAngle = -Math.PI / 2 + ((i + 1) * 2 * Math.PI) / slices;
    const x1 = cx + r * Math.cos(startAngle);
    const y1 = cy + r * Math.sin(startAngle);
    const x2 = cx + r * Math.cos(endAngle);
    const y2 = cy + r * Math.sin(endAngle);
    const largeArc = (endAngle - startAngle) > Math.PI ? 1 : 0;
    const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
    const fill = shadedSet.has(i) ? '#cbd5e1' : '#ffffff';
    paths.push(`<path d="${d}" fill="${fill}" stroke="#111827" stroke-width="1.6"/>`);
  }

  return `<svg viewBox="0 0 168 168" width="168" height="168" aria-hidden="true">
    ${paths.join('\n    ')}
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#111827" stroke-width="2"/>
  </svg>`;
}

/**
 * Render the HTML body markup for a single tutorial page.
 */
function renderPageMarkup(page, pageId) {
  const isLandscape = page.orientation === 'landscape';
  const pageClass = isLandscape ? 'page page-landscape' : 'page page-portrait';

  if (page.type === 'note-values') {
    const rowsHtml = page.rows.map((row, idx) => `
      <tr>
        <td class="nv-pie-cell">${renderPieSvg(row.slices, row.shaded)}</td>
        <td class="nv-info-cell">
          <div class="nv-name">${escapeHtml(row.name)}</div>
          <div class="nv-formula">
            <span class="nv-glyph" id="${pageId}-glyph-${idx}"></span>
            <span class="nv-beats">${escapeHtml(row.beatsText)}</span>
          </div>
        </td>
      </tr>
    `).join('');

    return `
    <div class="${pageClass}" data-page="${page.pageNumber}">
      <div class="header">
        <div class="title">${escapeHtml(page.title)}</div>
      </div>
      <table class="nv-table">
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
  }

  if (page.type === 'note-names') {
    const itemsHtml = page.staves.map((st, idx) => `
      <div class="nn-block">
        <div class="nn-heading">${escapeHtml(st.heading)}</div>
        <div class="stave-canvas nn-canvas" id="${pageId}-stave-${idx}"></div>
      </div>
    `).join('');

    return `
    <div class="${pageClass}" data-page="${page.pageNumber}">
      <div class="header">
        <div class="title">${escapeHtml(page.title)}</div>
      </div>
      <div class="nn-container">${itemsHtml}</div>
    </div>`;
  }

  if (page.type === 'time-signatures') {
    const hw = page.howItWorks;
    const rhythmsHtml = page.rhythms.map((_, idx) => `
      <div class="ts-rhythm-row">
        <div class="stave-canvas ts-canvas" id="${pageId}-rhythm-${idx}"></div>
      </div>
    `).join('');

    return `
    <div class="${pageClass}" data-page="${page.pageNumber}">
      <div class="header" style="margin-bottom: 10px;">
        <div class="title">${escapeHtml(page.title)}</div>
      </div>
      <div class="ts-intro">
        <div class="ts-definition">${escapeHtml(page.definition)}</div>
        <div class="ts-line">${escapeHtml(page.simpleTime)}</div>
        <div class="ts-line" style="margin-top: 8px;">${escapeHtml(hw.heading)}</div>

        <div class="ts-fraction-box">
          <div class="ts-frac-text">
            <div class="ts-frac-top">${escapeHtml(hw.topRule)}</div>
            <div class="ts-frac-bottom">${escapeHtml(hw.bottomRule)}</div>
          </div>
        </div>

        <div class="ts-example-row">
          <span class="ts-eg-label">${escapeHtml(hw.exampleLabel)}</span>
          <span class="ts-eg-num">
            <span>${escapeHtml(hw.exampleTopNum)}</span>
            <span class="ts-eg-bar"></span>
            <span>${escapeHtml(hw.exampleBottomNum)}</span>
          </span>
          <div class="ts-frac-text ts-frac-text-sm">
            <div class="ts-frac-top">${escapeHtml(hw.exampleTopText)}</div>
            <div class="ts-frac-bottom">${escapeHtml(hw.exampleBottomText)}</div>
          </div>
        </div>

        <div class="ts-rhythm-heading">${escapeHtml(page.rhythmHeading)}</div>
      </div>
      <div class="ts-rhythms">${rhythmsHtml}</div>
    </div>`;
  }

  if (page.type === 'interval-intro') {
    let staveIdx = 0;
    const sectionsHtml = page.sections.map(sec => {
      const stavesHtml = sec.staves.map(() => {
        const id = `${pageId}-stave-${staveIdx++}`;
        return `<div class="stave-row interval-stave-row"><div class="stave-canvas interval-canvas" id="${id}"></div></div>`;
      }).join('');
      return `
        <div class="interval-section">
          <div class="interval-heading">${escapeHtml(sec.heading)}</div>
          ${stavesHtml}
        </div>`;
    }).join('');

    return `
    <div class="${pageClass}" data-page="${page.pageNumber}">
      <div class="header" style="margin-bottom: 12px;">
        <div class="title">${escapeHtml(page.title)}</div>
      </div>
      <div class="interval-container">${sectionsHtml}</div>
    </div>`;
  }

  if (page.type === 'whole-note-drills') {
    const subtitleHtml = page.subtitle
      ? `<div class="subtitle">${page.subtitle.map(l => `<div>${escapeHtml(l)}</div>`).join('')}</div>`
      : '';
    const gap = page.subtitle ? 18 : 28;
    const stavesHtml = page.staves.map((_, idx) => `
      <div class="stave-row">
        <div class="stave-canvas" id="${pageId}-stave-${idx}"></div>
      </div>
    `).join('');

    return `
    <div class="${pageClass}" data-page="${page.pageNumber}">
      <div class="header" style="margin-bottom: ${page.subtitle ? 10 : 20}px;">
        <div class="title">${escapeHtml(page.title)}</div>
        ${subtitleHtml}
      </div>
      <div class="staves-container" style="gap: ${gap}px;">${stavesHtml}</div>
    </div>`;
  }

  if (page.type === 'grand-staff-drills') {
    const subtitleHtml = page.subtitle
      ? `<div class="subtitle">${page.subtitle.map(l => `<div>${escapeHtml(l)}</div>`).join('')}</div>`
      : '';
    const isCompact = Boolean(page.compact);
    const systemsHtml = page.systems.map((_, idx) => `
      <div class="grand-system ${isCompact ? 'grand-system-compact' : ''} ${isLandscape ? 'grand-system-landscape' : ''}">
        <div class="stave-canvas" id="${pageId}-sys-${idx}"></div>
      </div>
    `).join('');

    return `
    <div class="${pageClass}" data-page="${page.pageNumber}">
      <div class="header" style="margin-bottom: ${isCompact ? 12 : (isLandscape ? 26 : 16)}px;">
        <div class="title">${escapeHtml(page.title)}</div>
        ${subtitleHtml}
      </div>
      <div class="grand-container ${isCompact ? 'grand-container-compact' : ''} ${isLandscape ? 'grand-container-landscape' : ''}">${systemsHtml}</div>
    </div>`;
  }

  if (page.type === 'singing-exercise') {
    const subtitleHtml = page.subtitle
      ? `<div class="subtitle singing-subtitle">${page.subtitle.map((l, i) => `<div class="${i === 1 ? 'subtitle-small' : ''}">${escapeHtml(l)}</div>`).join('')}</div>`
      : '';
    const systemsHtml = page.systems.map((_, idx) => `
      <div class="singing-system ${idx === 0 ? 'singing-system-first' : ''}">
        <div class="stave-canvas" id="${pageId}-sys-${idx}"></div>
      </div>
    `).join('');

    return `
    <div class="${pageClass}" data-page="${page.pageNumber}">
      <div class="header" style="margin-bottom: 14px;">
        <div class="title">${escapeHtml(page.title)}</div>
        ${subtitleHtml}
      </div>
      <div class="singing-container">${systemsHtml}</div>
    </div>`;
  }

  if (page.type === 'singing-notes') {
    const subtitleHtml = page.subtitle
      ? `<div class="subtitle">${page.subtitle.map(l => `<div>${escapeHtml(l)}</div>`).join('')}</div>`
      : '';
    const stavesHtml = page.staves.map((_, idx) => `
      <div class="sn-row">
        <div class="stave-canvas sn-canvas" id="${pageId}-stave-${idx}"></div>
      </div>
    `).join('');

    return `
    <div class="${pageClass}" data-page="${page.pageNumber}">
      <div class="header" style="margin-bottom: 36px;">
        <div class="title">${escapeHtml(page.title)}</div>
        ${subtitleHtml}
      </div>
      <div class="sn-container">${stavesHtml}</div>
    </div>`;
  }

  throw new Error(`Unsupported tutorial page type: ${page.type}`);
}

const SHARED_CSS = `
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111827;
    font-family: "Times New Roman", Georgia, serif;
  }
  .page {
    background: #ffffff;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    overflow: hidden;
    break-after: page;
    page-break-after: always;
  }
  .page:last-child {
    break-after: auto;
    page-break-after: auto;
  }
  .page-portrait {
    page: portrait-page;
    width: 210mm;
    height: 297mm;
    padding: 13mm 13mm 11mm 13mm;
    margin: 0 auto;
  }
  .page-landscape {
    page: landscape-page;
    width: 297mm;
    height: 210mm;
    padding: 14mm 15mm 12mm 15mm;
    margin: 0 auto;
  }
  .header {
    text-align: center;
    margin-bottom: 18px;
  }
  .title {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 30px;
    font-weight: 700;
    letter-spacing: 0.3px;
    color: #111827;
    line-height: 1.2;
  }
  .subtitle {
    margin-top: 8px;
    font-family: "Times New Roman", Georgia, serif;
    font-size: 16.5px;
    line-height: 1.4;
    color: #111827;
  }
  .subtitle-small {
    font-size: 14px;
    margin-top: 2px;
  }

  /* Page 1: Note Values */
  .nv-table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 8px;
    table-layout: fixed;
  }
  .nv-table td {
    border: 1.2px solid #374151;
    height: 218px;
    vertical-align: middle;
  }
  .nv-pie-cell {
    width: 48%;
    text-align: center;
  }
  .nv-info-cell {
    width: 52%;
    vertical-align: top !important;
    padding: 14px 20px;
    position: relative;
  }
  .nv-name {
    text-align: center;
    font-size: 20px;
    font-weight: 700;
    margin-bottom: 34px;
  }
  .nv-formula {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    margin-top: 18px;
  }
  .nv-glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 52px;
    height: 76px;
  }
  .nv-glyph svg {
    overflow: visible;
  }
  .nv-beats {
    font-size: 20px;
    font-weight: 400;
  }

  /* Page 2: Note Names */
  .nn-container {
    display: flex;
    flex-direction: column;
    gap: 44px;
    margin-top: 18px;
  }
  .nn-block {
    display: flex;
    flex-direction: column;
  }
  .nn-heading {
    font-size: 21px;
    font-weight: 400;
    margin-left: 52px;
    margin-bottom: -24px;
    position: relative;
    z-index: 2;
  }
  .nn-canvas {
    width: 100%;
    height: 146px;
  }

  /* Whole note drills */
  .staves-container {
    display: flex;
    flex-direction: column;
  }
  .stave-row {
    display: flex;
    align-items: center;
    width: 100%;
    height: 112px;
  }
  .stave-canvas {
    width: 100%;
    height: 100%;
  }
  .stave-canvas svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  /* Page 4: Time Signatures */
  .ts-intro {
    font-size: 17px;
    line-height: 1.5;
    margin-bottom: 6px;
  }
  .ts-definition {
    text-align: center;
    font-size: 18px;
    margin-bottom: 10px;
  }
  .ts-line {
    margin-left: 4px;
  }
  .ts-fraction-box {
    margin: 10px 0 12px 12px;
  }
  .ts-frac-text {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    font-style: italic;
    font-size: 17px;
  }
  .ts-frac-top {
    border-bottom: 1.4px solid #111827;
    padding: 0 10px 3px 10px;
  }
  .ts-frac-bottom {
    padding: 3px 10px 0 10px;
  }
  .ts-example-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 8px 0 18px 12px;
  }
  .ts-eg-label {
    font-size: 17px;
  }
  .ts-eg-num {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    font-size: 16px;
    line-height: 1.1;
    margin-right: 4px;
  }
  .ts-eg-bar {
    width: 14px;
    border-bottom: 1.3px solid #111827;
    margin: 1px 0;
  }
  .ts-frac-text-sm {
    font-size: 16px;
  }
  .ts-rhythm-heading {
    font-size: 18px;
    margin-top: 32px;
    margin-bottom: -42px;
    position: relative;
    z-index: 2;
  }
  .ts-rhythms {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .ts-rhythm-row {
    width: 100%;
    height: 118px;
  }

  /* Page 5: Interval Intro */
  .interval-container {
    display: flex;
    flex-direction: column;
    gap: 38px;
    margin-top: 28px;
  }
  .interval-section {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .interval-heading {
    font-size: 21px;
    margin-left: 36px;
    margin-top: 12px;
    margin-bottom: -24px;
    position: relative;
    z-index: 2;
  }
  .interval-stave-row {
    height: 92px;
  }

  /* Pages 10-12: Grand Staff Drills */
  .grand-container {
    display: flex;
    flex-direction: column;
    gap: 32px;
    margin-top: 6px;
  }
  .grand-container-compact {
    gap: 10px;
    margin-top: 4px;
  }
  .grand-container-landscape {
    gap: 44px;
    margin-top: 10px;
  }
  .grand-system {
    width: 100%;
    height: 245px;
  }
  .grand-system-compact {
    height: 146px;
  }
  .grand-system-landscape {
    height: 255px;
  }

  /* Page 13: Singing Exercise */
  .singing-container {
    display: flex;
    flex-direction: column;
    gap: 20px;
    margin-top: 6px;
  }
  .singing-system {
    width: 100%;
    height: 112px;
  }
  .singing-system-first {
    height: 152px;
  }

  /* Page 14: Singing Notes on the Staff (Landscape) */
  .sn-container {
    display: flex;
    flex-direction: column;
    gap: 54px;
    margin-top: 12px;
  }
  .sn-row {
    width: 100%;
    height: 190px;
  }

  /* SVG Text Styles */
  .finger-number {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 15px;
    fill: #111827;
    text-anchor: middle;
  }
  .finger-number-sm {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 13px;
    fill: #111827;
    text-anchor: middle;
  }
  .stave-label {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 12.5px;
    fill: #111827;
    text-anchor: start;
  }
  .mnemonic-word {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 21px;
    fill: #111827;
    text-anchor: middle;
  }
  .mnemonic-first {
    font-weight: 700;
    text-decoration: underline;
  }
  .rhythm-count {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 16px;
    fill: #111827;
    text-anchor: middle;
  }
  .annot-text {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 15px;
    fill: #111827;
    text-anchor: middle;
  }
  .solfa-top {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 20px;
    fill: #111827;
    text-anchor: middle;
  }
  .solfa-bottom {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 20px;
    fill: #111827;
    text-anchor: middle;
  }
`;

const CLIENT_RENDER_SCRIPT = `
(function() {
  const { Renderer, Stave, StaveNote, Formatter, Barline, Voice, Beam, Dot, StaveConnector } = VexFlow;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function addSvgEl(svg, tag, attrs, text) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      el.setAttribute(k, String(v));
    }
    if (text !== undefined && text !== null) el.textContent = text;
    svg.appendChild(el);
    return el;
  }

  function noteCenterX(sn) {
    const bx = sn.getNoteHeadBeginX ? sn.getNoteHeadBeginX() : sn.getAbsoluteX();
    const ex = sn.getNoteHeadEndX ? sn.getNoteHeadEndX() : (bx + 14);
    return (bx + ex) / 2;
  }

  function parseNoteSpec(spec, clef, stemDir) {
    const [key, rawDur] = spec.split(':');
    const dotted = rawDur.endsWith('d');
    const dur = dotted ? rawDur.slice(0, -1) : rawDur;
    const opts = { clef, keys: [key], duration: dur };
    if (stemDir !== undefined && stemDir !== null) {
      opts.stemDirection = stemDir;
    } else if (dur !== 'w') {
      opts.autoStem = true;
    }
    const sn = new StaveNote(opts);
    if (dotted) Dot.buildAndAttach([sn], { all: true });
    return sn;
  }

  function renderNoteValues(page, pageId) {
    page.rows.forEach((row, idx) => {
      const el = document.getElementById(pageId + '-glyph-' + idx);
      if (!el) return;
      const w = 54, h = 76;
      const renderer = new Renderer(el, Renderer.Backends.SVG);
      renderer.resize(w, h);
      const ctx = renderer.getContext();

      // Invisible stave positioned so notehead/stem sits vertically centered with text
      const staveY = row.duration === 'w' ? -30 : -18;
      const stave = new Stave(0, staveY, w, { numLines: 0 });
      stave.setContext(ctx);
      const sn = new StaveNote({
        clef: 'treble',
        keys: ['e/4'],
        duration: row.duration,
        stemDirection: 1
      });
      sn.setStave(stave);
      const voice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
      voice.addTickables([sn]);
      new Formatter().joinVoices([voice]).format([voice], 30);
      voice.draw(ctx, stave);
    });
  }

  function renderNoteNames(page, pageId) {
    page.staves.forEach((st, idx) => {
      const div = document.getElementById(pageId + '-stave-' + idx);
      if (!div) return;
      const w = 690, h = 150;
      const renderer = new Renderer(div, Renderer.Backends.SVG);
      renderer.resize(w, h);
      const ctx = renderer.getContext();

      const stave = new Stave(0, 10, w);
      stave.addClef(st.clef);
      stave.setContext(ctx).draw();

      const notes = st.notes.map(n => new StaveNote({
        clef: st.clef,
        keys: [n.key],
        duration: 'w'
      }));
      Formatter.FormatAndDraw(ctx, stave, notes);

      const svg = div.querySelector('svg');
      const labelY = stave.getYForLine(4) + 34;

      notes.forEach((sn, nIdx) => {
        const cx = noteCenterX(sn);
        const word = st.notes[nIdx].word;
        const textEl = addSvgEl(svg, 'text', { x: cx, y: labelY, class: 'mnemonic-word' });
        const t1 = document.createElementNS(SVG_NS, 'tspan');
        t1.setAttribute('class', 'mnemonic-first');
        t1.textContent = word.charAt(0);
        textEl.appendChild(t1);
        if (word.length > 1) {
          const t2 = document.createElementNS(SVG_NS, 'tspan');
          t2.textContent = word.slice(1);
          textEl.appendChild(t2);
        }
      });
    });
  }

  function renderWholeNoteDrills(page, pageId) {
    page.staves.forEach((s, idx) => {
      const div = document.getElementById(pageId + '-stave-' + idx);
      if (!div) return;
      const w = 690, h = 112;
      const renderer = new Renderer(div, Renderer.Backends.SVG);
      renderer.resize(w, h);
      const ctx = renderer.getContext();

      const stave = new Stave(0, 2, w);
      stave.addClef(s.clef);
      if (s.endBarType === 'end') stave.setEndBarType(Barline.type.END);
      stave.setContext(ctx).draw();

      const notes = s.keys.map(k => new StaveNote({
        clef: s.clef,
        keys: [k],
        duration: 'w'
      }));
      Formatter.FormatAndDraw(ctx, stave, notes);

      const svg = div.querySelector('svg');
      if (s.leftLabel) {
        addSvgEl(svg, 'text', {
          x: -1,
          y: stave.getYForLine(0) - 12,
          class: 'stave-label'
        }, s.leftLabel);
      }
      if (s.finger && notes.length > 0) {
        const n1 = notes[0];
        const bottomStaffY = stave.getYForLine(4);
        const noteY = n1.getYs()[0];
        const fingerY = Math.max(bottomStaffY + 18, noteY + 20);
        addSvgEl(svg, 'text', {
          x: noteCenterX(n1),
          y: fingerY,
          class: 'finger-number'
        }, s.finger);
      }
    });
  }

  function renderTimeSignatures(page, pageId) {
    page.rhythms.forEach((r, idx) => {
      const div = document.getElementById(pageId + '-rhythm-' + idx);
      if (!div) return;
      const w = 690, h = 118;
      const renderer = new Renderer(div, Renderer.Backends.SVG);
      renderer.resize(w, h);
      const ctx = renderer.getContext();
      const svg = div.querySelector('svg');

      const numBars = r.bars.length;
      const firstBarExtra = 78;
      const baseBarW = Math.floor((w - firstBarExtra - 12) / numBars);
      let x = 6;
      const staveY = 12;

      r.bars.forEach((bar, bIdx) => {
        const isFirst = bIdx === 0;
        const isLast = bIdx === numBars - 1;
        const barW = isFirst ? (baseBarW + firstBarExtra) : baseBarW;

        const stave = new Stave(x, staveY, barW, { numLines: 5 });
        // Hide lines 0, 1, 3, 4 so only the single middle rhythm line (line 2) renders!
        stave.setConfigForLines([
          { visible: false },
          { visible: false },
          { visible: true },
          { visible: false },
          { visible: false }
        ]);
        if (isFirst) {
          stave.addClef('percussion');
          stave.addTimeSignature(r.timeSig);
        } else {
          stave.setBegBarType(Barline.type.SINGLE);
        }
        if (isLast) {
          stave.setEndBarType(Barline.type.REPEAT_END);
        } else {
          stave.setEndBarType(Barline.type.SINGLE);
        }
        stave.setContext(ctx).draw();

        const notes = bar.map(item => {
          const dotted = item.dur.endsWith('d');
          const dur = dotted ? item.dur.slice(0, -1) : item.dur;
          const sn = new StaveNote({
            clef: 'treble',
            keys: ['b/4'],
            duration: dur,
            stemDirection: dur === 'w' ? undefined : -1
          });
          if (dotted) Dot.buildAndAttach([sn], { all: true });
          return sn;
        });

        const voice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
        voice.addTickables(notes);
        const availW = Math.max(40, stave.getNoteEndX() - stave.getNoteStartX() - 18);
        new Formatter().joinVoices([voice]).format([voice], availW);
        voice.draw(ctx, stave);

        const countY = stave.getYForLine(4) + 30;
        notes.forEach((sn, nIdx) => {
          addSvgEl(svg, 'text', {
            x: noteCenterX(sn),
            y: countY,
            class: 'rhythm-count'
          }, bar[nIdx].count);
        });

        x += barW;
      });
    });
  }

  function renderIntervalIntro(page, pageId) {
    let staveIdx = 0;
    page.sections.forEach(sec => {
      sec.staves.forEach(s => {
        const div = document.getElementById(pageId + '-stave-' + (staveIdx++));
        if (!div) return;
        const w = 690, h = 106;
        const renderer = new Renderer(div, Renderer.Backends.SVG);
        renderer.resize(w, h);
        const ctx = renderer.getContext();

        const stave = new Stave(0, 0, w);
        stave.addClef(s.clef);
        if (s.endBarType === 'end') stave.setEndBarType(Barline.type.END);
        stave.setContext(ctx).draw();

        const notes = s.keys.map(k => new StaveNote({
          clef: s.clef,
          keys: [k],
          duration: 'w'
        }));
        Formatter.FormatAndDraw(ctx, stave, notes);

        const svg = div.querySelector('svg');
        const bottomY = stave.getYForLine(4);

        if (s.annotations && s.annotations.length > 0) {
          const defs = addSvgEl(svg, 'defs', {});
          const endId = pageId + '-arr-end-' + staveIdx;
          const startId = pageId + '-arr-start-' + staveIdx;

          const mEnd = document.createElementNS(SVG_NS, 'marker');
          mEnd.setAttribute('id', endId);
          mEnd.setAttribute('viewBox', '0 0 10 10');
          mEnd.setAttribute('refX', '8');
          mEnd.setAttribute('refY', '5');
          mEnd.setAttribute('markerWidth', '6');
          mEnd.setAttribute('markerHeight', '6');
          mEnd.setAttribute('orient', 'auto');
          const pEnd = document.createElementNS(SVG_NS, 'path');
          pEnd.setAttribute('d', 'M 0 1.5 L 9 5 L 0 8.5 z');
          pEnd.setAttribute('fill', '#111827');
          mEnd.appendChild(pEnd);
          defs.appendChild(mEnd);

          const mStart = document.createElementNS(SVG_NS, 'marker');
          mStart.setAttribute('id', startId);
          mStart.setAttribute('viewBox', '0 0 10 10');
          mStart.setAttribute('refX', '2');
          mStart.setAttribute('refY', '5');
          mStart.setAttribute('markerWidth', '6');
          mStart.setAttribute('markerHeight', '6');
          mStart.setAttribute('orient', 'auto');
          const pStart = document.createElementNS(SVG_NS, 'path');
          pStart.setAttribute('d', 'M 10 1.5 L 1 5 L 10 8.5 z');
          pStart.setAttribute('fill', '#111827');
          mStart.appendChild(pStart);
          defs.appendChild(mStart);

          s.annotations.forEach(a => {
            const n1 = notes[a.from];
            const n2 = notes[a.to];
            if (!n1 || !n2) return;
            const x1 = noteCenterX(n1);
            const x2 = noteCenterX(n2);
            const midX = (x1 + x2) / 2;

            if (a.type === 'step-arrow') {
              addSvgEl(svg, 'text', {
                x: midX - 4,
                y: bottomY + 24,
                class: 'annot-text'
              }, a.label);
              const y1 = n1.getYs()[0];
              if (a.direction === 'up') {
                addSvgEl(svg, 'line', {
                  x1: x1 + 2, y1: y1 - 12,
                  x2: x1 + 17, y2: y1 - 27,
                  stroke: '#111827',
                  'stroke-width': 1.6,
                  'marker-end': 'url(#' + endId + ')'
                });
              } else {
                addSvgEl(svg, 'line', {
                  x1: x1 + 5, y1: y1 + 8,
                  x2: x1 + 20, y2: y1 + 23,
                  stroke: '#111827',
                  'stroke-width': 1.6,
                  'marker-end': 'url(#' + endId + ')'
                });
              }
            } else if (a.type === 'interval-arc') {
              const arcY = bottomY + 6;
              const ctrlY = bottomY + 19;
              addSvgEl(svg, 'path', {
                d: 'M ' + (x1 + 5) + ' ' + arcY + ' Q ' + midX + ' ' + ctrlY + ' ' + (x2 - 5) + ' ' + arcY,
                fill: 'none',
                stroke: '#111827',
                'stroke-width': 1.35,
                'marker-start': 'url(#' + startId + ')',
                'marker-end': 'url(#' + endId + ')'
              });
              addSvgEl(svg, 'text', {
                x: midX,
                y: bottomY + 29,
                class: 'annot-text'
              }, a.label);
            }
          });
        }
      });
    });
  }

  function renderGrandStaffDrills(page, pageId) {
    const isLandscape = page.orientation === 'landscape';
    const isCompact = Boolean(page.compact);
    const scale = isCompact ? 0.78 : 1;
    const viewW = isLandscape ? 1000 : 690;
    const viewH = isCompact ? 146 : (isLandscape ? 255 : 245);
    const totalW = Math.round(viewW / scale);
    const topY = isCompact ? 6 : 12;
    const bassY = isCompact ? 102 : (isLandscape ? 128 : 118);
    const leftPad = 24;

    page.systems.forEach((sys, sIdx) => {
      const div = document.getElementById(pageId + '-sys-' + sIdx);
      if (!div) return;
      const renderer = new Renderer(div, Renderer.Backends.SVG);
      renderer.resize(viewW, viewH);
      const ctx = renderer.getContext();
      if (scale !== 1) ctx.scale(scale, scale);
      const svg = div.querySelector('svg');

      const numBars = sys.bars.length;
      const firstExtra = sys.showTimeSig ? 56 : 36;
      const usableW = totalW - leftPad - 6;
      const baseBarW = Math.floor((usableW - firstExtra) / numBars);
      let x = leftPad;

      sys.bars.forEach((bar, bIdx) => {
        const isFirst = bIdx === 0;
        const isLast = bIdx === numBars - 1;
        const barW = isFirst ? (baseBarW + firstExtra) : baseBarW;

        const treble = new Stave(x, topY, barW);
        const bass = new Stave(x, bassY, barW);

        if (isFirst) {
          treble.addClef('treble');
          bass.addClef('bass');
          if (sys.showTimeSig) {
            treble.addTimeSignature(page.timeSig);
            bass.addTimeSignature(page.timeSig);
          }
        }
        const barEndType = bar.endBarType || (isLast ? sys.endBarType : 'single');
        if (!isFirst && sys.bars[bIdx - 1].endBarType && sys.bars[bIdx - 1].endBarType !== 'single') {
          treble.setBegBarType(Barline.type.NONE);
          bass.setBegBarType(Barline.type.NONE);
        }
        if (barEndType && barEndType !== 'single') {
          const bt = barEndType === 'repeat_end'
            ? Barline.type.REPEAT_END
            : (barEndType === 'end' ? Barline.type.END : (barEndType === 'double' ? Barline.type.DOUBLE : Barline.type.SINGLE));
          treble.setEndBarType(bt);
          bass.setEndBarType(bt);
        }

        treble.setContext(ctx).draw();
        bass.setContext(ctx).draw();

        if (isFirst) {
          new StaveConnector(treble, bass).setType(StaveConnector.type.BRACE).setContext(ctx).draw();
          new StaveConnector(treble, bass).setType(StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
        }
        const connType = (barEndType === 'repeat_end' || barEndType === 'end')
          ? StaveConnector.type.BOLD_DOUBLE_RIGHT
          : (barEndType === 'double' ? StaveConnector.type.THIN_DOUBLE : StaveConnector.type.SINGLE_RIGHT);
        new StaveConnector(treble, bass).setType(connType).setContext(ctx).draw();

        const rhNotes = bar.rh.map(spec => parseNoteSpec(spec, 'treble'));
        const lhNotes = bar.lh.map(spec => parseNoteSpec(spec, 'bass'));

        const rhBeams = [];
        const lhBeams = [];
        if (page.beamGroupSize > 0) {
          for (let i = 0; i < rhNotes.length; i += page.beamGroupSize) {
            rhBeams.push(new Beam(rhNotes.slice(i, i + page.beamGroupSize), true));
            lhBeams.push(new Beam(lhNotes.slice(i, i + page.beamGroupSize), true));
          }
        }

        const rhVoice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
        const lhVoice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
        rhVoice.addTickables(rhNotes);
        lhVoice.addTickables(lhNotes);

        const startX = Math.max(treble.getNoteStartX(), bass.getNoteStartX());
        treble.setNoteStartX(startX);
        bass.setNoteStartX(startX);
        const availW = Math.max(40, treble.getNoteEndX() - startX - 16);

        new Formatter().joinVoices([rhVoice, lhVoice]).format([rhVoice, lhVoice], availW);
        rhVoice.draw(ctx, treble);
        lhVoice.draw(ctx, bass);
        rhBeams.forEach(b => b.setContext(ctx).draw());
        lhBeams.forEach(b => b.setContext(ctx).draw());

        const fClass = isCompact ? 'finger-number-sm' : 'finger-number';
        if (bar.rhFingers) {
          const fy = treble.getYForLine(4) + (isCompact ? 28 : 32);
          bar.rhFingers.forEach((f, nIdx) => {
            if (!f) return;
            addSvgEl(svg, 'text', { x: noteCenterX(rhNotes[nIdx]), y: fy, class: fClass }, f);
          });
        }
        if (bar.lhFingers) {
          const fy = bass.getYForLine(4) + (isCompact ? 34 : 36);
          bar.lhFingers.forEach((f, nIdx) => {
            if (!f) return;
            addSvgEl(svg, 'text', { x: noteCenterX(lhNotes[nIdx]), y: fy, class: fClass }, f);
          });
        }

        x += barW;
      });
    });
  }

  function renderSingingExercise(page, pageId) {
    const totalW = 690;
    page.systems.forEach((sys, sIdx) => {
      const div = document.getElementById(pageId + '-sys-' + sIdx);
      if (!div) return;
      const h = sIdx === 0 ? 152 : 112;
      const renderer = new Renderer(div, Renderer.Backends.SVG);
      renderer.resize(totalW, h);
      const ctx = renderer.getContext();
      const svg = div.querySelector('svg');

      const numBars = sys.bars.length;
      const sysW = sys.narrow ? 230 : totalW;
      const firstExtra = sys.showTimeSig ? 50 : 28;
      const baseBarW = numBars === 1 ? sysW : Math.floor((sysW - firstExtra) / numBars);
      let x = 0;

      sys.bars.forEach((bar, bIdx) => {
        const isFirst = bIdx === 0;
        const isLast = bIdx === numBars - 1;
        const barW = (numBars === 1) ? sysW : (isFirst ? (baseBarW + firstExtra) : baseBarW);

        const stave = new Stave(x, 6, barW);
        if (isFirst) {
          stave.addClef('treble');
          if (sys.showTimeSig) stave.addTimeSignature(page.timeSig);
        }
        if (isLast && sys.endBarType === 'repeat_end') {
          stave.setEndBarType(Barline.type.REPEAT_END);
        }
        stave.setContext(ctx).draw();

        const notes = bar.notes.map(spec => parseNoteSpec(spec, 'treble'));
        // Beam consecutive eighth notes (indices 2 and 3 in each 5-note bar)
        const beams = [];
        const rawDurs = bar.notes.map(s => s.split(':')[1]);
        for (let i = 0; i < rawDurs.length - 1; i++) {
          if (rawDurs[i] === '8' && rawDurs[i + 1] === '8') {
            beams.push(new Beam([notes[i], notes[i + 1]], true));
            i++;
          }
        }

        const voice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false);
        voice.addTickables(notes);
        const availW = Math.max(40, stave.getNoteEndX() - stave.getNoteStartX() - 16);
        new Formatter().joinVoices([voice]).format([voice], availW);
        voice.draw(ctx, stave);
        beams.forEach(b => b.setContext(ctx).draw());

        if (bar.fingerRows) {
          const baseY = stave.getYForLine(4) + 32;
          bar.fingerRows.forEach((row, rIdx) => {
            row.forEach((f, nIdx) => {
              addSvgEl(svg, 'text', {
                x: noteCenterX(notes[nIdx]),
                y: baseY + rIdx * 17,
                class: 'finger-number'
              }, f);
            });
          });
        }

        x += barW;
      });
    });
  }

  function renderSingingNotes(page, pageId) {
    page.staves.forEach((s, idx) => {
      const div = document.getElementById(pageId + '-stave-' + idx);
      if (!div) return;
      const w = 1000, h = 190;
      const renderer = new Renderer(div, Renderer.Backends.SVG);
      renderer.resize(w, h);
      const ctx = renderer.getContext();

      const stave = new Stave(0, 44, w);
      stave.addClef(s.clef);
      if (s.endBarType === 'end') stave.setEndBarType(Barline.type.END);
      stave.setContext(ctx).draw();

      const notes = s.keys.map(k => new StaveNote({
        clef: s.clef,
        keys: [k],
        duration: 'w'
      }));
      Formatter.FormatAndDraw(ctx, stave, notes);

      const svg = div.querySelector('svg');
      const topY = stave.getYForLine(0) - 24;
      const bottomY = stave.getYForLine(4) + 38;

      (s.topLabels || []).forEach((lbl, nIdx) => {
        if (!notes[nIdx]) return;
        addSvgEl(svg, 'text', { x: noteCenterX(notes[nIdx]), y: topY, class: 'solfa-top' }, lbl);
      });
      (s.bottomLabels || []).forEach((lbl, nIdx) => {
        if (!notes[nIdx]) return;
        addSvgEl(svg, 'text', { x: noteCenterX(notes[nIdx]), y: bottomY, class: 'solfa-bottom' }, lbl);
      });
    });
  }

  window.__TUTORIAL_PAGES__.forEach(entry => {
    const { page, pageId } = entry;
    if (page.type === 'note-values') renderNoteValues(page, pageId);
    else if (page.type === 'note-names') renderNoteNames(page, pageId);
    else if (page.type === 'whole-note-drills') renderWholeNoteDrills(page, pageId);
    else if (page.type === 'time-signatures') renderTimeSignatures(page, pageId);
    else if (page.type === 'interval-intro') renderIntervalIntro(page, pageId);
    else if (page.type === 'grand-staff-drills') renderGrandStaffDrills(page, pageId);
    else if (page.type === 'singing-exercise') renderSingingExercise(page, pageId);
    else if (page.type === 'singing-notes') renderSingingNotes(page, pageId);
  });
})();
`;

/**
 * Generate a standalone HTML document for one or more tutorial pages.
 * @param {object} options
 * @param {string} options.title - Document <title>
 * @param {Array<object>} options.pages - Resolved tutorial page objects
 * @param {boolean} [options.standalone=true] - Inline VexFlow 5 JS
 * @returns {string}
 */
function generateTutorialHtml({ title, pages, standalone = true }) {
  const entries = pages.map((page, idx) => ({
    page,
    pageId: `p${page.pageNumber || (idx + 1)}`
  }));

  const isSingleLandscape = pages.length === 1 && pages[0].orientation === 'landscape';
  const pageRulesCss = pages.length === 1
    ? `@page { size: A4 ${isSingleLandscape ? 'landscape' : 'portrait'}; margin: 0; }`
    : `@page { size: A4 portrait; margin: 0; }
       @page portrait-page { size: A4 portrait; margin: 0; }
       @page landscape-page { size: A4 landscape; margin: 0; }`;

  const bodyHtml = entries.map(e => renderPageMarkup(e.page, e.pageId)).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  ${getVexFlowScript(standalone)}
  <style>
    ${pageRulesCss}
    ${SHARED_CSS}
  </style>
</head>
<body>
  ${bodyHtml}
  <script>
    window.__TUTORIAL_PAGES__ = ${safeJson(entries)};
  </script>
  <script>
    ${CLIENT_RENDER_SCRIPT}
  </script>
</body>
</html>`;
}

module.exports = {
  resolvePageData,
  generateTutorialHtml
};
