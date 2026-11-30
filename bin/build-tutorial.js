#!/usr/bin/env node
/**
 * build-tutorial.js - Build all 14 individual clean tutorial pages + combined booklet PDF
 */

const fs = require('fs');
const path = require('path');
const { resolvePageData, generateTutorialHtml } = require('../src/tutorial-generator');
const { renderHtmlToPdf } = require('../src/pdf-renderer');

const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');
const tutorialPath = path.join(dataDir, 'music-sheet-tutorial.json');
const outDir = path.join(rootDir, 'dist', 'music-sheet-tutorial');

fs.mkdirSync(outDir, { recursive: true });

const tutorial = JSON.parse(fs.readFileSync(tutorialPath, 'utf8'));
const resolvedPages = tutorial.pages.map(p => resolvePageData(p, dataDir));

console.log(`Building ${resolvedPages.length} individual pages + combined booklet in ${outDir}...\n`);

let failures = 0;

for (const page of resolvedPages) {
  const htmlPath = path.join(outDir, `${page.slug}.html`);
  const pdfPath = path.join(outDir, `${page.slug}.pdf`);

  const html = generateTutorialHtml({
    title: page.title,
    pages: [page],
    standalone: true
  });
  fs.writeFileSync(htmlPath, html, 'utf8');

  const res = renderHtmlToPdf(htmlPath, pdfPath, { timeout: 45000 });
  if (res.success) {
    console.log(`  [OK] Page ${String(page.pageNumber).padStart(2, '0')} (${page.orientation}): ${page.slug}.pdf`);
  } else {
    console.error(`  [FAIL] Page ${page.pageNumber}: ${res.error}`);
    failures++;
  }
}

// Combined 14-page mixed-orientation booklet
const combinedHtmlPath = path.join(outDir, 'music-sheet-tutorial-complete.html');
const combinedPdfPath = path.join(outDir, 'music-sheet-tutorial-complete.pdf');
const combinedHtml = generateTutorialHtml({
  title: tutorial.title,
  pages: resolvedPages,
  standalone: true
});
fs.writeFileSync(combinedHtmlPath, combinedHtml, 'utf8');

const combinedRes = renderHtmlToPdf(combinedHtmlPath, combinedPdfPath, { timeout: 60000 });
if (combinedRes.success) {
  console.log(`\n  [OK] Combined 14-page booklet: music-sheet-tutorial-complete.pdf`);
} else {
  console.error(`\n  [FAIL] Combined booklet: ${combinedRes.error}`);
  failures++;
}

if (failures > 0) {
  process.exit(1);
}
console.log('\nAll 15 PDFs generated successfully!');
