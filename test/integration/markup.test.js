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

  it('marks run as FAILED / NO_RESULTS when only markup is requested and java is unavailable', async () => {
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

    assert.equal(result.executionStatus, 'FAILED');
    assert.equal(result.evaluationStatus, 'NO_RESULTS');
    assert.equal(result.preflight.markup.ok, false);
    assert.equal(result.preflight.markup.status, 'skipped');
  });

  it('preserves server rawHtml for vnu when beforeAudit does not navigate away', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['markup'],
        async beforeAudit() {
          // No-op hook on the same page
        },
      },
      { customAuditors: [markupAuditor.auditor] }
    );

    assert.equal(result.executionStatus, 'COMPLETED');
    const ruleIds = new Set(result.pages[0].issues.map((i) => i.ruleId));
    assert.equal(ruleIds.has('markup-duplicate-attr'), true);
    assert.equal(ruleIds.has('markup-unclosed'), true);
  });

  it('preserves server rawHtml for vnu when beforeAudit only changes URL hash (e.g. #dialog)', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['markup'],
        async beforeAudit(page) {
          await page.evaluate(() => {
            window.location.hash = '#dialog';
          });
        },
      },
      { customAuditors: [markupAuditor.auditor] }
    );

    assert.equal(result.executionStatus, 'COMPLETED');
    const ruleIds = new Set(result.pages[0].issues.map((i) => i.ruleId));
    assert.equal(ruleIds.has('markup-duplicate-attr'), true);
    assert.equal(ruleIds.has('markup-unclosed'), true);
  });

  it('handles prototype-key DOM IDs like id="constructor" without throwing and still detects runtime duplicates', async () => {
    const protoHtml = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>Proto ID</title></head><body>
      <main><h1>Proto Test</h1><div id="constructor">A</div><div id="box">B</div></main>
      <script>
        const d = document.createElement('div');
        d.id = 'box';
        document.body.appendChild(d);
      </script>
    </body></html>`;

    const srv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(protoHtml);
    });
    let protoUrl;
    await new Promise((resolve) => {
      srv.listen(0, '127.0.0.1', () => {
        protoUrl = `http://127.0.0.1:${srv.address().port}/`;
        resolve();
      });
    });

    try {
      const result = await runSuite(
        {
          urls: [protoUrl],
          viewports: { desktop: { width: 1280, height: 800 } },
          checks: ['markup'],
        },
        { customAuditors: [markupAuditor.auditor] }
      );

      assert.equal(result.executionStatus, 'COMPLETED');
      assert.equal(result.pages[0].auditorMeta.markup.status, 'ok');
      const runtimeDups = result.pages[0].issues.filter((i) => i.ruleId === 'markup-runtime-duplicate-id');
      assert.equal(runtimeDups.some((i) => i.selector === '#box'), true);
    } finally {
      srv.closeAllConnections?.();
      await new Promise((resolve) => srv.close(resolve));
    }
  });
});
