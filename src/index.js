/**
 * index.js - Music Sheet Enhancer Public API
 */

const { generateCleanSheetHtml, generateWorkbookHtml, generateSinglePageHtml } = require('./generator');
const { createTranslator, resolveLocale, registerLocale, loadLocaleFromFile, getAvailableLocales } = require('./i18n');
const { validateExercises, escapeHtml } = require('./validator');
const { renderHtmlToPdf, findBrowserExecutable } = require('./pdf-renderer');
const {
  verifyNoteDataset,
  diatonicValue,
  staffSlotLabel,
  extractBoundaryAnchors,
  normalizeDatasetStaves,
  rasterizePdfPages,
  measureStaveInkCentroid,
  analyzeStaveInkShift,
  buildBoundaryAuditSheet,
  buildComparisonSheet,
  initVerificationLedger,
  updateVerificationLedger,
  cleanupTempDir
} = require('./verifier');
const {
  lintMusicDataset,
  lintLayoutHtml,
  lintVerificationLedger,
  lintCodebase
} = require('./linter');

module.exports = {
  // Generation
  generateCleanSheetHtml,
  generateWorkbookHtml,
  generateSinglePageHtml,

  // Verification & 5-Hop Self-Check
  verifyNoteDataset,
  diatonicValue,
  staffSlotLabel,
  extractBoundaryAnchors,
  normalizeDatasetStaves,
  rasterizePdfPages,
  measureStaveInkCentroid,
  analyzeStaveInkShift,
  buildBoundaryAuditSheet,
  buildComparisonSheet,
  initVerificationLedger,
  updateVerificationLedger,
  cleanupTempDir,

  // Automated Linting
  lintMusicDataset,
  lintLayoutHtml,
  lintVerificationLedger,
  lintCodebase,

  // PDF Rendering
  renderHtmlToPdf,
  findBrowserExecutable,

  // i18n
  createTranslator,
  resolveLocale,
  registerLocale,
  loadLocaleFromFile,
  getAvailableLocales,

  // Validation & Security
  validateExercises,
  escapeHtml
};
