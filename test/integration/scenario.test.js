'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite, reporters } = require('../../src');
const { runCli } = require('../../bin/kwcag-audit');

const PERSON = 'Fake Tester & Son';
const PHONE = '01099998888';
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const page = (title, body) => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`;

/** Every write that reaches the server is recorded, so tests judge by what really arrived. */
async function startSite() {
  const writes = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://localhost');
      const data = Object.fromEntries(new URLSearchParams(body));
      if (req.method !== 'GET') writes.push({ path: url.pathname, data });
      const html = (text, status = 200, headers = {}) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
        res.end(text);
      };
      const route = `${req.method} ${url.pathname}`;
      if (route === 'POST /verify') return html('ok', data.name === PERSON ? 200 : 403, { 'Set-Cookie': 'verified=1; Path=/' });
      if (route === 'GET /apply') {
        if (!/verified=1/.test(req.headers.cookie || '')) return html(page('본인인증 필요', '<p>인증하세요.</p>'));
        return html(page('신청 선택', `<form id="apply-list" method="post" action="/apply/form?seq=1">
          <p><label><input type="checkbox" id="agree" name="agree" value="Y"> 동의</label></p>
          <p><label>지역 <select id="area" name="area"><option value="a">가</option><option value="b">나</option><option value="c">다</option></select></label></p>
          <p><label>연락처 <input id="phone" name="phone" onfocus="fetch('/autosave',{method:'POST'})"></label></p>
          <button id="next">다음</button></form>`));
      }
      if (route === 'POST /apply/form') {
        // The duplicate class attribute exists only in the original source, never in the parsed DOM.
        setTimeout(() => html(page('신청서 작성', `<p class="a" class="b">${esc(PERSON)} (010-9999-8888)</p>
          <img src="${PIXEL}" width="50" height="50" alt="${esc(PERSON)} 로고">
          <form id="apply-form" method="post" action="/submit"><button id="submit">최종 제출</button></form>`)), 400);
        return undefined;
      }
      if (route === 'GET /menu') {
        return html(page('메뉴', `<form method="post" action="/moved"><button id="moved">307</button></form>
          <form method="post" action="/away"><button id="away">외부 이동</button></form>
          <form method="post" action="/saved"><button id="saved">저장</button></form>
          <form method="post" action="/submit"><button id="submit">제출</button></form>
          <button id="twice" onclick="fetch('/count',{method:'POST'}).then(()=>fetch('/count',{method:'POST'})).catch(()=>{}).then(()=>{out.textContent='끝'})">두 번</button>
          <button id="confirm" onclick="out.textContent=confirm('진행할까요?')?'승인':'취소'">확인창</button>
          <a id="external" href="http://external.invalid/">외부</a><p id="out"></p>`));
      }
      if (route === 'GET /error-page') {
        return html(page('에러 페이지', `<p>점검중입니다.</p><script>
          fetch('/log', { method: 'POST' }).catch(() => {});
          fetch('http://analytics.invalid/g/collect?v=2', { method: 'POST', mode: 'no-cors' }).catch(() => {});</script>`));
      }
      if (route === 'POST /moved') return html('', 307, { Location: '/submit' });
      if (route === 'POST /away') return html('', 302, { Location: 'http://external.invalid/' });
      if (route === 'POST /saved') return html('', 302, { Location: '/done', 'Set-Cookie': 'saved=1; Path=/' });
      if (route === 'GET /done') return html(page('저장 완료', `<p id="cookie">${/saved=1/.test(req.headers.cookie || '') ? '저장됨' : '없음'}</p>`));
      if (route === 'POST /submit') return html(page('제출 완료', '<p id="submitted">완료</p>'));
      return html(page('없음', ''), req.method === 'GET' ? 404 : 200);
    });
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return {
    writes,
    paths: () => writes.map((w) => w.path),
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => { server.close(resolve); });
    },
  };
}

const POST = (p, max) => [{ method: 'POST', path: p, ...(max ? { max } : {}) }];
const VERIFY = { request: { url: '/verify', data: { name: { env: 'KWCAG_TEST_PERSON' } } } };
const APPLY_STEPS = [
  VERIFY,
  { goto: '/apply' },
  { check: '#agree' },
  { select: { '#area': 'b' } },
  { fill: { '#phone': { env: 'KWCAG_TEST_PHONE' } }, allow: [] },
  { audit: 'select', name: '1단계 선택', expect: { selector: '#apply-list', path: '/apply' } },
  { click: '#next', allow: POST('/apply/form') },
  { audit: 'form', name: '2단계 작성', expect: { selector: '#apply-form', text: '신청서 작성' } },
];

describe('scenario audit', { concurrency: 3 }, () => {
  before(() => {
    process.env.KWCAG_TEST_PERSON = PERSON;
    process.env.KWCAG_TEST_PHONE = PHONE;
  });
  after(() => {
    delete process.env.KWCAG_TEST_PERSON;
    delete process.env.KWCAG_TEST_PHONE;
  });

  const withSite = async (fn) => {
    const site = await startSite();
    try {
      await fn(site);
    } finally {
      await site.close();
    }
  };
  const run = (site, steps, extra = {}, runtime = {}) => runSuite({
    baseUrl: site.baseUrl,
    scenarios: [{ id: 'flow', name: '신청', steps }],
    scenario: ['flow'],
    checks: ['kwcag-dom'],
    options: { timeoutMs: 4000, networkIdleTimeoutMs: 2000 },
    ...extra,
  }, runtime);
  const menu = (...steps) => [{ goto: '/menu' }, ...steps];

  it('audits each step with the built-in auditors, sends only granted writes and masks personal data', async () => {
    await withSite(async (site) => {
      const progress = [];
      const result = await run(site, APPLY_STEPS, {
        checks: ['markup', 'axe', 'heading-title', 'target-size', 'kwcag-dom', 'contrast', 'keyboard-focus'],
        options: { timeoutMs: 30000, networkIdleTimeoutMs: 2000, expandTabs: true },
      }, { onProgress: (p) => progress.push(p) });

      assert.deepEqual(result.pages.map((p) => [p.status, p.error]), [['ok', null], ['ok', null]]);
      assert.deepEqual(result.pages.map((p) => p.scenario.step), ['select', 'form']);
      assert.deepEqual(result.pages.map((p) => new URL(p.url).pathname), ['/apply', '/apply/form']);
      for (const p of result.pages) {
        assert.equal(Object.values(p.auditorMeta).filter((m) => m.status === 'ok').length, 7);
      }
      assert.match(JSON.stringify(result.pages[1].issues.filter((i) => i.auditor === 'markup')), /[Dd]uplicate attribute/);

      // The final submit and the focus-triggered autosave never arrive.
      assert.deepEqual(site.paths(), ['/verify', '/apply/form']);
      // Dynamic auditors operate the select, yet the entered values are submitted.
      assert.deepEqual(site.writes[1].data, { agree: 'Y', area: 'b', phone: PHONE });

      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-scenario-'));
      try {
        const written = reporters.writeReports(result, { outputDir: dir, formats: ['json', 'markdown', 'html'] });
        const outputs = [...Object.values(written).map((f) => fs.readFileSync(f, 'utf8')), JSON.stringify(progress)];
        for (const output of outputs) {
          assert.doesNotMatch(output, /Fake|Tester|010-?9999-?8888/i);
        }
        assert.match(outputs[0], /\*\*\*/);
        assert.match(outputs[1], /신청 - 2단계 작성/);
        assert.match(outputs[2], /신청 - 2단계 작성/);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  it('stops without repeating writes when a step does not arrive', async () => {
    await withSite(async (site) => {
      const result = await run(site, [
        VERIFY,
        { goto: '/apply' },
        { audit: 'one', expect: { selector: '#apply-list' } },
        { audit: 'two', expect: { selector: '#never' } },
        { click: '#next', allow: POST('/apply/form') },
        { audit: 'three', expect: { selector: '#apply-form' } },
      ], { options: { timeoutMs: 1500, networkIdleTimeoutMs: 1000 } });
      assert.equal(result.executionStatus, 'PARTIAL');
      assert.deepEqual(result.pages.map((p) => p.status), ['ok', 'error', 'error']);
      assert.match(result.pages[1].error, /Step 4 \(audit two\) failed: Expected element "#never"/);
      assert.match(result.pages[2].error, /^Not run because an earlier step failed/);
      assert.match(reporters.formatHtml(result), /Step 4 \(audit two\) failed/);
      assert.deepEqual(site.paths(), ['/verify']);
    });
  });

  it('stops when the preparation request is rejected', async () => {
    await withSite(async (site) => {
      const result = await run(site, [
        { request: { url: '/verify', data: { name: 'someone else' } } },
        { goto: '/apply' },
        { audit: 'one', expect: { selector: '#apply-list' } },
      ]);
      assert.equal(result.executionStatus, 'FAILED');
      assert.match(result.pages[0].error, /Step 1 \(request POST .*\/verify\) failed: HTTP 403/);
    });
  });

  const REFUSED = [
    ['a write that is not granted', { click: '#submit' }, /does not allow: POST .*\/submit/, []],
    ['a write to another path', { click: '#submit', allow: POST('/sub') }, /does not allow/, []],
    ['a 307 redirect that would repeat the write', { click: '#moved', allow: POST('/moved') }, /Refused HTTP 307/, ['/moved']],
    ['a redirect to another host', { click: '#away', allow: POST('/away') }, /Refused HTTP 302/, ['/away']],
    ['navigation to another host', { click: '#external' }, /host that is not allowed/, []],
  ];
  for (const [name, step, pattern, arrived] of REFUSED) {
    it(`refuses ${name}`, async () => {
      await withSite(async (site) => {
        const result = await run(site, menu(step, { audit: 'end', expect: { selector: 'h1' } }));
        assert.equal(result.executionStatus, 'FAILED');
        assert.match(result.pages[0].error, pattern);
        assert.deepEqual(site.paths(), arrived);
      });
    });
  }

  it('limits how often and in which step a grant can be used', async () => {
    await withSite(async (site) => {
      const done = (id) => ({ audit: id, expect: { text: '끝' } });
      const result = await run(site, menu({ click: '#twice', allow: POST('/count') }, done('a'), { click: '#twice' }, done('b')));
      assert.equal(result.executionStatus, 'COMPLETED');
      assert.deepEqual(site.paths(), ['/count']);
    });
  });

  it('follows an ordinary redirect after a granted write and keeps its cookies', async () => {
    await withSite(async (site) => {
      const result = await run(site, menu(
        { click: '#saved', allow: POST('/saved') },
        { audit: 'end', expect: { path: '/done', text: '저장됨' } }
      ));
      assert.equal(result.executionStatus, 'COMPLETED', result.pages[0].error);
      assert.deepEqual(site.paths(), ['/saved']);
    });
  });

  it('rejects an error page served at the expected path and names the host of blocked external requests', async () => {
    await withSite(async (site) => {
      const result = await run(site, [
        { goto: '/error-page' },
        { audit: 'end', expect: { path: '/error-page', selector: '#apply-form' } },
      ]);
      assert.equal(result.executionStatus, 'FAILED');
      const { error } = result.pages[0];
      assert.match(error, /#apply-form/);
      assert.match(error, /Blocked write request\(s\): POST \/log\./);
      assert.match(error, /to other hosts, often unrelated: POST analytics\.invalid\/g\/collect\./);
      assert.deepEqual(site.paths(), []);
    });
  });

  it('opens a page by form post and dismisses dialogs unless accepted', async () => {
    await withSite(async (site) => {
      const result = await run(site, menu(
        { click: '#confirm' },
        { audit: 'dismissed', expect: { text: '취소' } },
        { click: '#confirm', dialog: 'accept' },
        { audit: 'accepted', expect: { text: '승인' } },
        { post: { url: '/apply/form', data: { code: '01' } } },
        { audit: 'posted', expect: { selector: '#apply-form' } }
      ));
      assert.equal(result.executionStatus, 'COMPLETED', result.pages.map((p) => p.error).join());
      assert.deepEqual(site.writes, [{ path: '/apply/form', data: { code: '01' } }]);
    });
  });

  it('refuses to start for unsafe hosts, guard modes or missing values', async () => {
    await withSite(async (site) => {
      const end = { audit: 'end', expect: { selector: 'h1' } };
      await assert.rejects(run(site, [{ goto: '/menu' }, end], { baseUrl: 'http://example.com' }), /neither local nor listed/);
      await assert.rejects(run(site, [VERIFY, end], { options: { readOnlyGuard: 'off' } }), /"strict"/);
      await assert.rejects(run(site, [
        VERIFY,
        { fill: { '#phone': { env: 'KWCAG_TEST_NOT_SET' } } },
        end,
      ]), /Missing environment variable.*KWCAG_TEST_NOT_SET/);
      assert.deepEqual(site.paths(), []);
    });
  });

  it('runs from the CLI only when requested', async () => {
    await withSite(async (site) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-scenario-cli-'));
      const configPath = path.join(dir, 'a11y.config.json');
      fs.writeFileSync(configPath, JSON.stringify({
        baseUrl: site.baseUrl,
        urls: ['/menu'],
        checks: ['kwcag-dom'],
        options: { timeoutMs: 1500, networkIdleTimeoutMs: 1000, failOn: 'none' },
        scenarios: [
          { id: 'ok', steps: [VERIFY, { goto: '/apply' }, { audit: 'end', expect: { selector: '#apply-list' } }] },
          { id: 'broken', steps: [{ goto: '/menu' }, { audit: 'end', expect: { selector: '#never' } }] },
        ],
      }));
      const cli = async (...args) => {
        let out = '';
        const io = { stdout: { write: (s) => { out += s; } }, stderr: { write: (s) => { out += s; } } };
        const code = await runCli(['--config', configPath, '--out', path.join(dir, 'out'), ...args], io);
        return { code, out };
      };
      try {
        const normal = await cli();
        assert.equal(normal.code, 0, normal.out);
        assert.match(normal.out, /Scenarios not run .*: ok, broken/);
        const dry = await cli('--scenario', 'ok', '--dry-run');
        assert.equal(dry.code, 0);
        assert.match(dry.out, /KWCAG_TEST_PERSON \(set\)/);
        assert.deepEqual(site.paths(), []);

        assert.equal((await cli('--scenario', 'missing')).code, 2);
        assert.equal((await cli('--scenario', 'broken')).code, 1);
        assert.deepEqual(site.paths(), []);
        const ok = await cli('--scenario', 'ok');
        assert.equal(ok.code, 0, ok.out);
        assert.deepEqual(site.paths(), ['/verify']);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
