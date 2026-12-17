'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createPageResult, createSuiteResult } = require('../../src/core/schema');
const { compareWithBaseline, shouldFailOnDiff } = require('../../src/core/baseline');
const { formatMarkdown, formatHtml } = require('../../src/reporters');

function makeSuite(baseOrigin, issues) {
  return createSuiteResult({
    meta: { viewports: ['desktop'], checks: ['target-size', 'kwcag-dom'] },
    pages: [
      createPageResult({
        url: `${baseOrigin}/form`,
        viewport: 'desktop',
        title: 'Form',
        httpStatus: 200,
        issues,
      }),
    ],
  });
}

describe('baseline diff', () => {
  it('matches unchanged issues across different origins and separates new vs resolved issues', () => {
    const existingDefect = {
      auditor: 'target-size',
      ruleId: 'desktop-target-diagonal',
      kwcag: ['12-1'],
      severity: 'defect',
      selector: 'button#old',
      message: 'Small button',
    };
    const resolvedDefect = {
      auditor: 'kwcag-dom',
      ruleId: 'table-missing-caption',
      kwcag: ['3-1'],
      severity: 'defect',
      selector: 'table#t1',
      message: 'Missing caption',
    };
    const newDefect = {
      auditor: 'kwcag-dom',
      ruleId: 'missing-new-window-notice',
      kwcag: ['26-1'],
      severity: 'defect',
      selector: 'a#ext',
      message: 'Missing new window notice',
    };

    const baseline = makeSuite('http://localhost:3000', [existingDefect, resolvedDefect]);
    const currentUnchanged = makeSuite('https://staging.example.com', [existingDefect]);
    const currentRegressed = makeSuite('https://staging.example.com', [existingDefect, newDefect]);

    const diffOk = compareWithBaseline(currentUnchanged, baseline);
    assert.equal(diffOk.summary.unchangedTotal, 1);
    assert.equal(diffOk.summary.newDefects, 0);
    assert.equal(diffOk.summary.resolvedDefects, 1);
    assert.equal(shouldFailOnDiff(diffOk, 'defect'), false);

    const diffFail = compareWithBaseline(currentRegressed, baseline);
    assert.equal(diffFail.summary.unchangedTotal, 1);
    assert.equal(diffFail.summary.newDefects, 1);
    assert.equal(diffFail.summary.resolvedDefects, 1);
    assert.equal(shouldFailOnDiff(diffFail, 'defect'), true);
    assert.equal(shouldFailOnDiff(diffFail, 'none'), false);

    currentRegressed.baselineDiff = diffFail;
    const md = formatMarkdown(currentRegressed);
    const html = formatHtml(currentRegressed);
    assert.match(md, /## 기준선 비교 \(Baseline Diff\)/);
    assert.match(md, /### 신규 확정 결함 목록/);
    assert.match(html, /기준선 비교 \(Baseline Diff\)/);
    assert.match(html, /신규 확정 결함/);
  });
});
