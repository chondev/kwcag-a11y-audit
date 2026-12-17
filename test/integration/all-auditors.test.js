'use strict';

const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite, auditors } = require('../../src');

const TAB_FIXTURE_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <title>All Auditors E2E Fixture</title>
  <style>
    button:focus, a:focus { outline: 2px solid #005fcc; }
    .tab-panel { display: none; }
    .tab-panel.active { display: block; }
  </style>
</head>
<body>
  <main>
    <h1>All Auditors E2E Fixture</h1>
    <div role="tablist">
      <button id="tab-1" role="tab" aria-selected="true" aria-controls="panel-1" type="button">Tab 1</button>
      <button id="tab-2" role="tab" aria-selected="false" aria-controls="panel-2" type="button">Tab 2</button>
    </div>
    <section id="panel-1" class="tab-panel active">
      <p>Initial panel content.</p>
    </section>
    <section id="panel-2" class="tab-panel">
      <a id="tab2-newwin" href="https://example.org" target="_blank">External Info</a>
    </section>
  </main>
  <script>
    document.getElementById('tab-2').addEventListener('click', function () {
      document.getElementById('tab-1').setAttribute('aria-selected', 'false');
      document.getElementById('tab-2').setAttribute('aria-selected', 'true');
      document.getElementById('panel-1').classList.remove('active');
      document.getElementById('panel-2').classList.add('active');
    });
  </script>
</body>
</html>`;

describe('all 6 built-in auditors end-to-end', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(TAB_FIXTURE_HTML);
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

  it('registers all 7 built-in auditors and runs default 6 checks together with --expand-tabs', async () => {
    const registeredIds = auditors.listAuditors().map((a) => a.id);
    assert.deepEqual(registeredIds, [
      'markup',
      'axe',
      'heading-title',
      'target-size',
      'kwcag-dom',
      'contrast',
      'keyboard-focus',
    ]);

    const result = await runSuite({
      baseUrl,
      urls: ['/'],
      viewports: { desktop: { width: 1280, height: 800 } },
      options: { expandTabs: true },
      rules: { skipNavWidths: [] },
    });

    assert.equal(result.executionStatus, 'COMPLETED');
    const page = result.pages[0];

    const defaultIds = ['markup', 'axe', 'heading-title', 'target-size', 'kwcag-dom', 'keyboard-focus'];
    for (const id of defaultIds) {
      assert.equal(page.auditorMeta[id]?.status, 'ok', `Expected built-in auditor "${id}" to run ok`);
    }
    assert.equal(page.auditorMeta.contrast, undefined, 'contrast should be opt-in by default');

    // Tab 2 was hidden initially; --expand-tabs reveals #tab2-newwin and detects missing-new-window-notice
    const tabIssue = page.issues.find((i) => i.ruleId === 'missing-new-window-notice');
    assert.ok(tabIssue, 'Expected expandTabs to discover missing-new-window-notice inside Tab 2');
    assert.equal(tabIssue.evidence?.tab, 'Tab 2');
  });
});
