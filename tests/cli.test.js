const test = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs, toSafeFileBase } = require('../bin/cli');

test('cli: parseArgs defaults to clean faithful restoration format', () => {
  const opts = parseArgs([]);
  assert.equal(opts.format, 'clean');
  assert.equal(opts.lang, 'en');
  assert.equal(opts.title, null);
  assert.equal(opts.pdf, false);
  assert.equal(opts.html, true);
  assert.equal(opts.standalone, true);
});

test('cli: parseArgs handles custom flags including kids and title', () => {
  const args = [
    '--format', 'workbook',
    '--lang', 'zh-HK',
    '--out', './custom-dist',
    '--title', 'My Custom Sheet',
    '--pdf',
    '--no-html'
  ];
  const opts = parseArgs(args);
  assert.equal(opts.format, 'workbook');
  assert.equal(opts.lang, 'zh-HK');
  assert.equal(opts.title, 'My Custom Sheet');
  assert.ok(opts.out.endsWith('custom-dist'));
  assert.equal(opts.pdf, true);
  assert.equal(opts.html, false);
});

test('cli: toSafeFileBase produces filesystem-safe underscore slug', () => {
  assert.equal(toSafeFileBase('Note Step On the Staff'), 'Note_Step_On_the_Staff');
  assert.equal(toSafeFileBase('  Test: Sheet / #1?  '), 'Test_Sheet_#1');
});
