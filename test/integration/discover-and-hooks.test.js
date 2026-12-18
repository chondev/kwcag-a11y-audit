'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite, discoverUrls, loadConfig } = require('../../src');
const { runCli } = require('../../bin/kwcag-audit');

const VUE_SPA_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <title>Vue SPA Fixture</title>
  <style>
    .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.4); }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div id="app">
    <div id="main-view" aria-hidden="true">
      <main>
        <h1>SPA 메인 제목</h1>
        <a href="#/contact">문의하기</a>
        <a href="/files/manual.pdf">안내서 PDF</a>
        <div id="revealed-box">
          <table>
            <tr><th>구분</th></tr>
            <tr><td>항목</td></tr>
          </table>
        </div>
      </main>
    </div>
    <div id="intro-modal" role="dialog" aria-modal="true" class="modal-backdrop">
      <button id="close-modal-btn" type="button">안내 닫기</button>
    </div>
  </div>
  <script>
    if (!location.hash) location.hash = '#/';
    const appEl = document.getElementById('app');
    appEl.__vue_app__ = {
      config: {
        globalProperties: {
          $router: {
            options: { history: { base: '/spa/index.html#' } },
            getRoutes() {
              return [
                { path: '/', name: 'home' },
                { path: '/about', name: 'about' },
                { path: '/items/:id', name: 'item-detail' },
              ];
            },
          },
        },
      },
    };
    document.getElementById('close-modal-btn').addEventListener('click', () => {
      document.getElementById('intro-modal').classList.add('hidden');
      document.getElementById('main-view').removeAttribute('aria-hidden');
      document.title = '모달 닫힘 | Vue SPA Fixture';
    });
  </script>
</body>
</html>`;

const REACT_CSR_HTML = `<!DOCTYPE html>
<html lang="ko">
<head><meta charset="utf-8"><title>React CSR Fixture</title></head>
<body>
  <div id="root">
    <main>
      <h1>React App</h1>
      <button type="button">다음 화면</button>
      <button type="button">설정</button>
    </main>
  </div>
  <script>
    document.getElementById('root')['__reactContainer$fixture'] = {};
  </script>
</body>
</html>`;

describe('discover and beforeAudit/afterAudit hooks', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url.startsWith('/react-app')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(REACT_CSR_HTML);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(VUE_SPA_HTML);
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

  it('discovers Vue 3 hash routes + links, skips dynamic params/assets, and writes reusable urls.txt via CLI', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-cli-discover-'));
    const outFile = path.join(tmpDir, 'urls.txt');
    let stdout = '';
    let stderr = '';

    try {
      const code = await runCli(
        ['discover', `${baseUrl}/spa/index.html`, '-o', outFile],
        {
          stdout: { write: (s) => { stdout += s; } },
          stderr: { write: (s) => { stderr += s; } },
        }
      );

      assert.equal(code, 0, stderr);
      assert.match(stdout, /Vue 3/);
      assert.match(stdout, /#\/about/);
      assert.match(stdout, /#\/contact/);
      assert.match(stdout, /동적 파라미터 경로/);
      assert.equal(fs.existsSync(outFile), true);

      const loadedConfig = await loadConfig({ cliOptions: { urls: [outFile] }, cwd: tmpDir });
      const urls = loadedConfig.urls.map((u) => u.url);
      assert.deepEqual(urls, [
        `${baseUrl}/spa/index.html#/`,
        `${baseUrl}/spa/index.html#/about`,
        `${baseUrl}/spa/index.html#/contact`,
      ]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('detects React CSR apps and emits guidance notices for button-driven routes', async () => {
    const res = await discoverUrls(`${baseUrl}/react-app/`);
    assert.equal(res.framework, 'react');
    assert.equal(res.urls.length, 1);
    assert.equal(res.notices.some((n) => /React CSR/.test(n)), true);
  });

  it('runs global and per-URL beforeAudit/afterAudit hooks in order and audits post-hook DOM state', async () => {
    const events = [];

    const result = await runSuite({
      baseUrl,
      urls: [
        {
          url: '/spa/index.html#/',
          name: '모달 닫힘 상태',
          async beforeAudit(page, ctx) {
            events.push(`entry-before:${ctx.entry.name}`);
            await page.click('#close-modal-btn');
          },
          async afterAudit() {
            events.push('entry-after');
          },
        },
      ],
      viewports: { desktop: { width: 1280, height: 800 } },
      checks: ['kwcag-dom'],
      async beforeAudit() {
        events.push('global-before');
      },
      async afterAudit() {
        events.push('global-after');
      },
    });

    assert.deepEqual(events, [
      'global-before',
      'entry-before:모달 닫힘 상태',
      'entry-after',
      'global-after',
    ]);
    assert.equal(result.pages[0].title, '모달 닫힘 | Vue SPA Fixture');
    // Closing the modal removed aria-hidden from #main-view, revealing the caption-less table
    assert.equal(
      result.pages[0].issues.some((i) => i.ruleId === 'table-missing-caption'),
      true
    );
  });
});
