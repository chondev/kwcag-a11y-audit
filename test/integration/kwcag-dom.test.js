'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');
const kwcagDom = require('../../src/auditors/kwcag-dom');

describe('kwcag-dom auditor', () => {
  let server;
  let baseUrl;

  before(async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'kwcag-dom.html'), 'utf8');
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });

  it('detects table, state, link/new-window, form, and sensory KWCAG 2.2 DOM issues', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['kwcag-dom'],
      },
      { customAuditors: [kwcagDom.auditor] }
    );

    const issues = result.pages[0].issues;
    const ruleIds = new Set(issues.map((i) => i.ruleId));

    assert.equal(ruleIds.has('table-hidden-caption'), true);
    assert.equal(ruleIds.has('table-th-no-scope'), true);
    assert.equal(ruleIds.has('state-tab-missing'), true);
    assert.equal(ruleIds.has('duplicate-ambiguous-link'), true);
    assert.equal(
      result.pages[0].issues.find((i) => i.ruleId === 'duplicate-ambiguous-link').severity,
      'review',
      'link purpose may be clear from context, so this must not be a confirmed defect'
    );
    assert.equal(ruleIds.has('new-window-notice-hidden-by-css'), true);
    assert.equal(ruleIds.has('placeholder-only-label'), true);
    assert.equal(ruleIds.has('readonly-date-input'), true);
    assert.equal(ruleIds.has('select-onchange-jump'), true);
    assert.equal(ruleIds.has('sensory-instruction'), true);

    const hiddenCaptionIssues = issues.filter((i) => i.ruleId === 'table-hidden-caption');
    assert.equal(hiddenCaptionIssues.length, 1);
    assert.match(hiddenCaptionIssues[0].selector, /#bad-table/);

    assert.equal(result.pages[0].auditorMeta['kwcag-dom'].attachmentCount, 1);
  });
});
