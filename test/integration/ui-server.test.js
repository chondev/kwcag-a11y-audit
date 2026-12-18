'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startUiServer, runSuite } = require('../../src');

const FIXTURE_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <title>UI Target Fixture</title>
</head>
<body>
  <a href="#main-area">본문 바로가기</a>
  <main id="main-area" tabindex="-1">
    <h1>테스트 페이지</h1>
    <a href="/sub">하위 페이지</a>
    <button id="dismiss-banner" type="button">배너 닫기</button>
    <p id="banner-state">열림</p>
  </main>
  <script>
    document.getElementById('dismiss-banner').addEventListener('click', function () {
      document.getElementById('banner-state').textContent = '닫힘';
      document.title = '배너 닫힘 | UI Target Fixture';
    });
  </script>
</body>
</html>`;

describe('Local Web UI server integration', () => {
  let targetServer;
  let targetBaseUrl;
  let ui;
  let tmpOutDir;

  before(async () => {
    tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-ui-test-'));

    targetServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(FIXTURE_HTML);
    });
    await new Promise((resolve) => {
      targetServer.listen(0, '127.0.0.1', () => {
        targetBaseUrl = `http://127.0.0.1:${targetServer.address().port}`;
        resolve();
      });
    });

    ui = await startUiServer({
      host: '127.0.0.1',
      port: 0,
      outputDir: tmpOutDir,
    });
  });

  after(async () => {
    if (ui) await ui.close();
    if (targetServer) {
      targetServer.closeAllConnections?.();
      await new Promise((resolve) => targetServer.close(resolve));
    }
    if (tmpOutDir && fs.existsSync(tmpOutDir)) {
      fs.rmSync(tmpOutDir, { recursive: true, force: true });
    }
  });

  it('serves UI page, metadata, discover API, SSE audit execution, and safe report files', async () => {
    const homeRes = await fetch(`${ui.url}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /KWCAG 2\.2 웹 접근성 점검 도구/);

    const metaRes = await fetch(`${ui.url}/api/meta`);
    assert.equal(metaRes.status, 200);
    const meta = await metaRes.json();
    assert.equal(meta.auditors.some((a) => a.id === 'axe'), true);
    assert.equal(meta.standards.some((s) => s.id === 'kwcag22'), true);
    assert.equal(meta.profiles.some((p) => p.id === 'thorough'), true);

    const discRes = await fetch(`${ui.url}/api/discover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: `${targetBaseUrl}/`, depth: 1, maxUrls: 10 }),
    });
    assert.equal(discRes.status, 200);
    const discovered = await discRes.json();
    assert.equal(discovered.urls.some((u) => u.url === `${targetBaseUrl}/sub`), true);

    const auditRes = await fetch(`${ui.url}/api/audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        urls: [`${targetBaseUrl}/`],
        viewports: ['desktop'],
        standard: 'wcag22aa',
        profile: 'quick',
        checks: ['heading-title', 'kwcag-dom'],
        preAuditSteps: [{ action: 'click', selector: '#dismiss-banner', optional: true }],
      }),
    });
    assert.equal(auditRes.status, 202);
    const startedJob = await auditRes.json();
    assert.ok(startedJob.id);

    // Subscribe to SSE stream until completion
    const sseRes = await fetch(`${ui.url}/api/jobs/${startedJob.id}/events`);
    assert.equal(sseRes.status, 200);
    const sseBody = await sseRes.text();
    assert.match(sseBody, /event: started/);
    assert.match(sseBody, /event: done/);

    const finalJobRes = await fetch(`${ui.url}/api/jobs/${startedJob.id}`);
    const finalJob = await finalJobRes.json();
    assert.equal(finalJob.status, 'completed');
    assert.ok(finalJob.reports.html);
    assert.ok(finalJob.reports.json);
    assert.ok(finalJob.reports.markdown);

    // Verify preAuditSteps click ran before audit
    const reportJsonRes = await fetch(`${ui.url}/api/reports/${encodeURIComponent(finalJob.reports.json)}`);
    assert.equal(reportJsonRes.status, 200);
    const reportJson = await reportJsonRes.json();
    assert.equal(reportJson.pages[0].title, '배너 닫힘 | UI Target Fixture');
    assert.equal(reportJson.meta.standard, 'wcag22aa');
    assert.equal(reportJson.meta.profile, 'quick');

    // Verify history listing & report HTML serving
    const listRes = await fetch(`${ui.url}/api/reports`);
    const listData = await listRes.json();
    assert.equal(listData.reports.length, 1);
    assert.equal(listData.reports[0].files.html, finalJob.reports.html);

    const reportHtmlRes = await fetch(`${ui.url}/api/reports/${encodeURIComponent(finalJob.reports.html)}`);
    assert.equal(reportHtmlRes.status, 200);
    assert.match(await reportHtmlRes.text(), /KWCAG 2\.2/);

    // Verify path traversal is blocked
    const traversalRes = await fetch(`${ui.url}/api/reports/..%2Fpackage.json`);
    assert.equal(traversalRes.status, 400);
  });

  it('passes KWCAG 2.2 self-accessibility audit with 0 defects on the Web UI page itself', async () => {
    const selfAudit = await runSuite({
      urls: [`${ui.url}/`],
      viewports: { desktop: { width: 1400, height: 900 } },
      checks: ['markup', 'axe', 'heading-title', 'target-size', 'kwcag-dom', 'keyboard-focus'],
    });

    const defects = selfAudit.pages[0].issues.filter((i) => i.severity === 'defect');
    assert.deepEqual(
      defects,
      [],
      `Expected Web UI itself to have 0 KWCAG defects, got: ${JSON.stringify(defects, null, 2)}`
    );
  });
});
