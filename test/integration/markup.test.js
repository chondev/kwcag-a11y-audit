'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');
const markupAuditor = require('../../src/auditors/markup');

describe('markup auditor', () => {
  let server;
  let baseUrl;

  before(async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'markup.html'), 'utf8')
      .replace('Unclosed span', 'Unclosed\u0007 span');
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

  it('detects duplicate ID, duplicate attr, nesting, unclosed tag, control chars, and runtime duplicate ID', async () => {
    const preflight = await markupAuditor.auditor.preflight({});
    assert.equal(preflight.ok, true, `Expected Java 17+ and vnu.jar to be ready: ${preflight.reason}`);

    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['markup'],
      },
      { customAuditors: [markupAuditor.auditor] }
    );

    const issues = result.pages[0].issues;
    const ruleIds = new Set(issues.map((i) => i.ruleId));

    assert.equal(ruleIds.has('markup-duplicate-id'), true);
    assert.equal(ruleIds.has('markup-duplicate-attr'), true);
    assert.equal(ruleIds.has('markup-nesting'), true);
    assert.equal(ruleIds.has('markup-unclosed'), true);
    assert.equal(ruleIds.has('markup-control-char'), true);
    assert.equal(ruleIds.has('markup-runtime-duplicate-id'), true);
  });

  it('gracefully skips when java executable is unavailable', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['markup'],
        rules: { javaCmd: 'nonexistent-java-binary-xyz' },
      },
      { customAuditors: [markupAuditor.auditor] }
    );

    assert.equal(result.executionStatus, 'COMPLETED');
    assert.equal(result.preflight.markup.ok, false);
    assert.equal(result.preflight.markup.status, 'skipped');
  });
});
