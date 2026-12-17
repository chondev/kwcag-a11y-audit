'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createPageResult, createSuiteResult } = require('../../src/core/schema');
const { formatMarkdown, writeReports } = require('../../src/reporters');

describe('reporters', () => {
  it('formats markdown summary and writes json + markdown files', () => {
    const suite = createSuiteResult({
      meta: { viewports: ['desktop'], checks: ['target-size', 'markup'] },
      preflight: {
        'target-size': { ok: true, status: 'ready', reason: null },
        markup: { ok: false, status: 'skipped', reason: 'Java runtime not available' },
      },
      pages: [
        createPageResult({
          url: 'https://example.com/test',
          viewport: 'desktop',
          title: 'Test | Page',
          httpStatus: 200,
          issues: [
            {
              auditor: 'target-size',
              ruleId: 'desktop-diagonal',
              kwcag: ['12-1'],
              severity: 'defect',
              selector: 'button.small',
              message: 'Button diagonal | below threshold',
            },
          ],
        }),
      ],
      suiteIssues: [
        {
          auditor: 'heading-title',
          ruleId: 'duplicate-title',
          kwcag: ['18-1'],
          severity: 'review',
          viewport: 'all',
          message: 'Duplicate title found',
        },
      ],
    });

    const md = formatMarkdown(suite);
    assert.match(md, /# KWCAG 2\.2 Accessibility Audit Report/);
    assert.match(md, /Java runtime not available/);
    assert.match(md, /Button diagonal \\\| below threshold/);
    assert.match(md, /Duplicate title found/);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-rep-'));
    try {
      const written = writeReports(suite, { outputDir: tmpDir, formats: ['json', 'markdown'] });
      assert.equal(fs.existsSync(written.json), true);
      assert.equal(fs.existsSync(written.markdown), true);
      const parsed = JSON.parse(fs.readFileSync(written.json, 'utf8'));
      assert.equal(parsed.summary.defect, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
