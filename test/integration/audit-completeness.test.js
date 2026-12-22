'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');

function html(body, title = '같은 제목', lang = ' lang="ko"') {
  return `<!DOCTYPE html><html${lang}><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
}

const HEADING = '<h1>같은 제목</h1>';
const tabs = (onclick) => `<main>${HEADING}<div role="tablist">
  <button role="tab" aria-selected="true" aria-controls="p">하나</button>
  <button role="tab" aria-selected="false" aria-controls="p" onclick="${onclick}">둘</button>
</div><div id="p">내용</div></main>`;

const PAGES = {
  '/a': html(`<main>${HEADING}</main>`),
  '/b': html(`<main>${HEADING}</main>`),
  '/no-lang': html(`<main>${HEADING}</main>`, '같은 제목', ''),
  '/ajax': html(`<main>${HEADING}<div id="list"></div></main>`),
  '/spa': html(`${HEADING}<div><span>x</div>`),
  '/tabs': html(tabs('')),
  '/popup-tabs': html(tabs("window.open('/popup')")),
  '/popup': html('<h1>popup</h1><script>fetch("/write", { method: "POST", body: "x" }).catch(() => {}).finally(() => fetch("/popup-done"))</script>', 'popup'),
  '/contrast': html(`<main>${HEADING}<p id="p3" style="-webkit-text-fill-color:color(display-p3 0.5 0.5 0.5)">측정 불가 글자</p></main>`),
  '/media': html(`<main>${HEADING}<a href="/files/guide.pdf">안내서</a></main>`),
};

describe('audit completeness and pre-login isolation', { concurrency: 3 }, () => {
  let server;
  let baseUrl;
  let writes = 0;
  let signalPopupDone;
  const popupDone = new Promise((resolve) => { signalPopupDone = resolve; });

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.method === 'POST') writes += 1;
      if (req.url === '/popup-done') signalPopupDone();
      if (req.url === '/me' || req.url === '/login') {
        const state = /sid=1/.test(req.headers.cookie || '') ? 'member' : 'guest';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html(`<h1>${state}</h1>`, state));
        return;
      }
      const body = PAGES[req.url];
      res.writeHead(body ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(body || '');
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

  const run = (input) => runSuite({
    baseUrl,
    viewports: { desktop: { width: 1280, height: 800 } },
    ...input,
  });

  it('still reports duplicate titles when another auditor makes the pages partial', async () => {
    const result = await run({
      urls: ['/a', '/b'],
      checks: ['heading-title', 'markup'],
      rules: { javaCmd: 'no-such-java-command' },
    });
    assert.equal(result.executionStatus, 'PARTIAL');
    assert.deepEqual(result.suiteIssues.map((i) => i.ruleId), ['duplicate-title']);
  });

  it('marks the page partial when a configured ajax container never loads', async () => {
    const result = await run({
      urls: ['/ajax'],
      checks: ['heading-title'],
      rules: { ajaxContainers: ['#list'] },
    });
    assert.equal(result.executionStatus, 'PARTIAL');
    assert.match(result.pages[0].error, /Ajax content not loaded: #list/);
  });

  it('marks the page partial when an auditor fails after expanding a tab', async () => {
    let calls = 0;
    const result = await run({
      urls: ['/tabs'],
      checks: ['kwcag-dom'],
      options: { expandTabs: true },
      plugins: [{
        id: 'kwcag-dom',
        async auditPage() {
          calls += 1;
          if (calls > 1) throw new Error('tab boom');
          return { issues: [] };
        },
      }],
    });
    assert.equal(result.executionStatus, 'PARTIAL');
    assert.match(result.pages[0].error, /tab "둘": tab boom/);
  });

  it('reports contrast targets that could not be measured', async () => {
    const result = await run({
      urls: ['/contrast'],
      checks: ['contrast'],
      rules: { contrastSelectors: ['#p3', '#missing'] },
    });
    const reasons = result.pages[0].issues
      .filter((i) => i.ruleId === 'contrast-unmeasured')
      .map((i) => [i.selector, i.severity, i.evidence.reason]);
    assert.deepEqual(reasons, [
      ['#p3', 'review', 'unsupported-text-color'],
      ['#missing', 'review', 'element-not-found'],
    ]);
  });

  it('checks original server markup for every hash route of the same document', async () => {
    const result = await run({ urls: ['/spa#/one', '/spa#/two'], checks: ['markup'] });
    const [first, second] = result.pages.map((p) => p.issues.map((i) => i.ruleId));
    assert.ok(first.includes('markup-unclosed'));
    assert.deepEqual(second, first);
    assert.equal(result.pages[1].httpStatus, 200);
  });

  it('blocks write requests sent from popups opened by the audited page', async () => {
    await run({
      urls: ['/popup-tabs'],
      checks: ['kwcag-dom'],
      options: { expandTabs: true },
      // Keep the browser open until the popup has actually attempted its write.
      afterAudit: () => popupDone,
    });
    assert.equal(writes, 0);
  });

  it('audits pre-login pages first and without the stored session', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-state-'));
    const storageStatePath = path.join(dir, 'state.json');
    fs.writeFileSync(storageStatePath, JSON.stringify({
      cookies: [{
        name: 'sid', value: '1', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax',
      }],
      origins: [],
    }));
    try {
      const result = await run({
        urls: ['/me', { url: '/login', phase: 'pre-login' }],
        checks: ['heading-title'],
        auth: {
          type: 'storageState',
          storageStatePath,
          isLoggedOut: (url) => url.endsWith('/login'),
        },
      });
      assert.equal(result.executionStatus, 'COMPLETED');
      assert.deepEqual(result.pages.map((p) => [p.phase, p.title]), [['pre-login', 'guest'], ['main', 'member']]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('maps a missing page language to KWCAG 25-1 and keeps the manual inventory in the result', async () => {
    const result = await run({ urls: ['/no-lang', '/media'], checks: ['axe', 'kwcag-dom'] });
    const lang = result.pages[0].issues.find((i) => i.ruleId === 'html-has-lang');
    assert.deepEqual(lang.kwcag, ['25-1']);
    assert.deepEqual(
      result.pages[1].auditorMeta['kwcag-dom'].inventory.attachments,
      [{ href: '/files/guide.pdf', name: '안내서' }]
    );
  });
});
