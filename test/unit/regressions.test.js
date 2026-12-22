'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../../src/config/load-config');
const { issueFingerprint } = require('../../src/core/baseline');
const { processVnuMessages, toStandardIssues } = require('../../src/auditors/markup');

describe('config, baseline, and markup regressions', () => {
  it('lets an explicit checks list override the profile contrast preset', async () => {
    const load = (options) => loadConfig({
      cliOptions: { urls: ['https://example.com'], profile: 'thorough', checks: ['axe'], options },
    });
    assert.deepEqual((await load({})).checks, ['axe']);
    assert.deepEqual((await load({ withContrast: true })).checks, ['axe', 'contrast']);
  });

  it('ignores line shifts but still separates different markup defects', () => {
    const make = (selector, extract) => issueFingerprint({
      auditor: 'markup',
      ruleId: 'markup-unclosed',
      url: 'https://example.com/a',
      message: '<span> 태그가 닫히지 않았습니다.',
      selector,
      evidence: { extract },
    });
    assert.equal(make('line:10:5', '<div><span>a'), make('line:11:5', '<div><span>a'));
    assert.notEqual(make('line:10:5', '<div><span>a'), make('line:10:5', '<p><span>b'));
  });

  it('reports a truncated vnu run as a manual review item', () => {
    const vnuResult = processVnuMessages([
      { type: 'error', message: 'Cannot recover after last error. Any further errors will be ignored.' },
    ]);
    const issues = toStandardIssues({ vnuResult, controlChars: [], runtimeDuplicates: [] });
    assert.deepEqual(issues.map((i) => [i.ruleId, i.severity]), [['markup-check-truncated', 'review']]);
  });
});
