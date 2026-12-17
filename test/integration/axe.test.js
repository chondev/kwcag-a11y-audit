'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');
const axeAuditor = require('../../src/auditors/axe');

describe('axe auditor', () => {
  let server;
  let baseUrl;

  before(async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'axe.html'), 'utf8');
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

  it('detects WCAG 2.1 AA violations and honors rule and selector exclusions', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['axe'],
        rules: {
          axeExclusions: ['html-has-lang', '.excluded-zone'],
        },
      },
      { customAuditors: [axeAuditor.auditor] }
    );

    const defects = result.pages[0].issues.filter((i) => i.severity === 'defect');
    const ruleIds = new Set(defects.map((i) => i.ruleId));

    assert.equal(ruleIds.has('image-alt'), true);
    assert.equal(ruleIds.has('color-contrast'), true);
    assert.equal(ruleIds.has('html-has-lang'), false);
    assert.equal(ruleIds.has('button-name'), false);

    const imgIssue = defects.find((i) => i.ruleId === 'image-alt');
    assert.deepEqual(imgIssue.wcag, ['1.1.1']);
    assert.deepEqual(imgIssue.kwcag, ['1-1']);
  });
});
