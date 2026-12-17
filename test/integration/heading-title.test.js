'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');
const headingTitle = require('../../src/auditors/heading-title');

describe('heading-title auditor', () => {
  let server;
  let baseUrl;

  before(async () => {
    const htmlA = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'heading-a.html'), 'utf8');
    const htmlB = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'heading-b.html'), 'utf8');
    server = http.createServer((req, res) => {
      const p = (req.url || '/').split('?')[0];
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(p.includes('edit') ? htmlB : htmlA);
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

  it('detects heading level skip, empty heading, modify title omission, and cross-page duplicate titles', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/users/list', '/users/edit'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['heading-title'],
      },
      { customAuditors: [headingTitle.auditor] }
    );

    const listIssues = result.pages[0].issues;
    const editIssues = result.pages[1].issues;

    assert.equal(listIssues.some((i) => i.ruleId === 'heading-level-skip' && i.severity === 'defect'), true);
    assert.equal(listIssues.some((i) => i.ruleId === 'empty-heading' && i.severity === 'defect'), true);
    assert.equal(editIssues.some((i) => i.ruleId === 'title-missing-modify' && i.severity === 'defect'), true);

    // Cross-page duplicate <title> detected in postSuite
    assert.equal(result.suiteIssues.length, 1);
    assert.equal(result.suiteIssues[0].ruleId, 'duplicate-title');
    assert.deepEqual(result.suiteIssues[0].kwcag, ['18-2']);
  });

  it('ignores pagination query params when comparing duplicate titles', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/users/list?page=1', '/users/list?page=2'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['heading-title'],
      },
      { customAuditors: [headingTitle.auditor] }
    );

    assert.equal(result.suiteIssues.length, 0);
  });
});
