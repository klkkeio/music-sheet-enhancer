/**
 * index.js - Music Sheet Enhancer Public API
 */

const { generateCleanSheetHtml, generateWorkbookHtml, generateSinglePageHtml } = require('./generator');
const { createTranslator, resolveLocale, registerLocale, loadLocaleFromFile, getAvailableLocales } = require('./i18n');
const { validateExercises, escapeHtml } = require('./validator');
const { renderHtmlToPdf, findBrowserExecutable } = require('./pdf-renderer');
const { verifyNoteDataset, diatonicValue, buildComparisonSheet, cleanupTempDir } = require('./verifier');

module.exports = {
  // Generation
  generateCleanSheetHtml,
  generateWorkbookHtml,
  generateSinglePageHtml,

  // Verification & Self-Check
  verifyNoteDataset,
  diatonicValue,
  buildComparisonSheet,
  cleanupTempDir,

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
