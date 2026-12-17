'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  SCHEMA_VERSION,
  createIssue,
  createPageResult,
  createSuiteResult,
  summarizeIssues,
  shouldFail,
} = require('../../src/core/schema');

describe('schema', () => {
  it('normalizes valid issues and defaults optional fields', () => {
    const issue = createIssue({
      auditor: 'target-size',
      ruleId: 'mobile-target-size',
      kwcag: '12-1',
      wcag: ['2.5.8'],
      severity: 'defect',
      viewport: 'mobile',
      url: 'https://example.com/form',
      selector: 'input[name="score"]',
      message: 'Target size is below 24x24px.',
      evidence: { width: 20, height: 20 },
    });

    assert.equal(issue.auditor, 'target-size');
    assert.deepEqual(issue.kwcag, ['12-1']);
    assert.deepEqual(issue.wcag, ['2.5.8']);
    assert.equal(issue.severity, 'defect');
    assert.equal(issue.selector, 'input[name="score"]');
    assert.deepEqual(issue.evidence, { width: 20, height: 20 });
  });

  it('rejects invalid severity or missing required fields', () => {
    assert.throws(
      () => createIssue({ auditor: 'axe', ruleId: 'r1', message: 'msg', severity: 'critical' }),
      /Invalid issue severity/
    );
    assert.throws(
      () => createIssue({ auditor: '', ruleId: 'r1', message: 'msg', severity: 'defect' }),
      /auditor/
    );
  });

  it('aggregates page and suite issues accurately and computes statuses', () => {
    const page1 = createPageResult({
      url: 'https://example.com/',
      viewport: 'desktop',
      title: 'Home',
      httpStatus: 200,
      issues: [
        {
          auditor: 'target-size',
          ruleId: 'desktop-diagonal',
          kwcag: ['12-1'],
          severity: 'defect',
          message: 'Small button',
        },
        {
          auditor: 'kwcag-dom',
          ruleId: 'manual-media',
          kwcag: ['2-1'],
          severity: 'review',
          message: 'Check video captions',
        },
      ],
    });

    const suite = createSuiteResult({
      meta: { viewports: ['desktop'], checks: ['target-size', 'kwcag-dom'] },
      pages: [page1],
      suiteIssues: [
        {
          auditor: 'heading-title',
          ruleId: 'duplicate-title',
          kwcag: ['18-1'],
          severity: 'info',
          viewport: 'all',
          message: 'Shared title notice',
        },
      ],
    });

    assert.equal(suite.schemaVersion, SCHEMA_VERSION);
    assert.equal(suite.executionStatus, 'COMPLETED');
    assert.equal(suite.evaluationStatus, 'ISSUES_AND_MANUAL_REVIEW');
    assert.equal(suite.summary.total, 3);
    assert.equal(suite.summary.defect, 1);
    assert.equal(suite.summary.review, 1);
    assert.equal(suite.summary.info, 1);
    assert.equal(suite.summary.byKwcag['12-1'].defect, 1);
    assert.equal(suite.summary.byAuditor['heading-title'].info, 1);

    assert.equal(shouldFail(suite, 'defect'), true);
    assert.equal(shouldFail(suite, 'review'), true);
    assert.equal(shouldFail(suite, 'none'), false);
  });

  it('summarizes empty issue list cleanly', () => {
    const summary = summarizeIssues([]);
    assert.equal(summary.total, 0);
    assert.equal(summary.defect, 0);
  });
});
