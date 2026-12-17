'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');

describe('contrast auditor', () => {
  let server;
  let baseUrl;

  before(async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'contrast.html'), 'utf8');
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

  it('measures real pixel contrast for axe color-contrast incomplete elements and focus states', async () => {
    const result = await runSuite({
      baseUrl,
      urls: ['/'],
      viewports: { desktop: { width: 1280, height: 800 } },
      checks: ['contrast'], // loadConfig auto-prepends 'axe' dependency
      options: { includeStates: true },
    });

    assert.equal(result.executionStatus, 'COMPLETED');
    const page = result.pages[0];
    assert.equal(page.auditorMeta.axe?.status, 'ok');
    assert.equal(page.auditorMeta.contrast?.status, 'ok');

    const contrastIssues = page.issues.filter((i) => i.auditor === 'contrast');
    const belowBad = contrastIssues.find(
      (i) => i.ruleId === 'contrast-below' && /#bad-grad-text/.test(i.selector || '')
    );
    assert.ok(belowBad, 'Expected pixel contrast defect on #bad-grad-text');
    assert.equal(belowBad.severity, 'defect');
    assert.deepEqual(belowBad.kwcag, ['8-1']);
    assert.equal(belowBad.evidence.ratio < 4.5, true);

    // #good-grad-text has high contrast (#111 on #f5f5f5/#fff) and must not be reported as contrast-below
    const belowGood = contrastIssues.find(
      (i) => i.ruleId === 'contrast-below' && /#good-grad-text/.test(i.selector || '')
    );
    assert.equal(belowGood, undefined);

    // #focus-btn passes default state but drops contrast on :focus
    const focusDefect = contrastIssues.find(
      (i) => i.ruleId === 'contrast-focus-below' && /#focus-btn/.test(i.selector || '')
    );
    assert.ok(focusDefect, 'Expected :focus contrast defect on #focus-btn with includeStates');
  });
});
