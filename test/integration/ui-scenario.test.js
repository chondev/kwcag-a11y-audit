'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startUiServer, runSuite } = require('../../src');
const { runCli } = require('../../bin/kwcag-audit');

const PERSON = 'Fake Ui Tester';
const html = (title, body) => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`;

describe('Web UI scenarios', () => {
  const writes = [];
  let dir;
  let site;
  let baseUrl;
  let configPath;
  let ui;
  let browser;

  const writeConfig = (extra = {}, stepsBeforeLast = []) => fs.writeFileSync(configPath, JSON.stringify({
    baseUrl,
    checks: ['heading-title'],
    ...extra,
    scenarios: [{
      id: 'apply',
      name: '신청서 작성',
      steps: [
        { goto: '/' },
        { fill: { '#name': { env: 'KWCAG_UI_TEST_PERSON' } } },
        { click: '#next', allow: [{ method: 'POST', path: '/form' }] },
        ...stepsBeforeLast,
        { audit: 'form', name: '작성 화면', expect: { selector: '#done' } },
      ],
    }, {
      id: 'broken',
      name: '도착 실패',
      steps: [{ goto: '/' }, { audit: 'missing', name: '없는 화면', expect: { selector: '#never' } }],
    }],
  }));

  const send = (method, urlPath, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request(`${ui.url}${urlPath}`, { method, headers }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  const getPlan = async (id = 'apply') => (await send('GET', '/api/scenarios')).json().scenarios.find((s) => s.id === id);

  before(async () => {
    process.env.KWCAG_UI_TEST_PERSON = PERSON;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-ui-scenario-'));
    configPath = path.join(dir, 'a11y.config.json');
    site = http.createServer((req, res) => {
      if (req.method !== 'GET') writes.push(`${req.method} ${req.url}`);
      req.resume();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(req.url === '/form'
        ? html('작성', '<p id="done">완료</p>')
        : html('시작', '<form method="post" action="/form"><label>이름 <input id="name" name="name"></label><button id="next">다음</button></form>'));
    });
    await new Promise((resolve) => { site.listen(0, '127.0.0.1', resolve); });
    baseUrl = `http://127.0.0.1:${site.address().port}`;
    writeConfig();
    ui = await startUiServer({ port: 0, outputDir: path.join(dir, 'out'), configPath });
    browser = await chromium.launch();
  });

  beforeEach(() => {
    writes.length = 0;
    writeConfig();
  });

  after(async () => {
    delete process.env.KWCAG_UI_TEST_PERSON;
    await browser?.close();
    await ui?.close();
    site.closeAllConnections?.();
    await new Promise((resolve) => { site.close(resolve); });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('runs a scenario from the page only after the plan is confirmed', async () => {
    const page = await browser.newPage();
    await page.goto(ui.url);
    const plan = page.locator('#scenario-plan');
    await plan.getByText('POST /form').waitFor();
    assert.match(await plan.innerText(), /KWCAG_UI_TEST_PERSON: 설정됨/);
    assert.equal((await page.content()).includes(PERSON), false);

    await page.click('#btn-run-scenario');
    assert.match(await page.innerText('#scenario-error'), /확인란을 선택/);
    assert.deepEqual(writes, []);

    await page.check('#scenario-confirm');
    await page.click('#btn-run-scenario');
    await page.getByText('점검 완료!').waitFor();
    assert.deepEqual(writes, ['POST /form']);
    assert.equal(await page.isChecked('#scenario-confirm'), false);
    await page.locator('#reports-tbody').getByText('시나리오 apply').waitFor();

    for (const file of fs.readdirSync(path.join(dir, 'out'))) {
      assert.equal(fs.readFileSync(path.join(dir, 'out', file), 'utf8').includes(PERSON), false, file);
    }
    await page.close();
  });

  it('does not show an unfinished run as complete', async () => {
    const page = await browser.newPage();
    await page.goto(ui.url);
    await page.locator('#scenario-select option[value="broken"]').waitFor({ state: 'attached' });
    writeConfig({ options: { timeoutMs: 1000 } });
    await page.click('#btn-reload-scenarios');
    await page.waitForLoadState('networkidle');
    await page.selectOption('#scenario-select', 'broken');
    await page.check('#scenario-confirm');
    await page.click('#btn-run-scenario');
    const notice = page.locator('#run-notice');
    await notice.waitFor();
    assert.match(await notice.innerText(), /없는 화면: /);
    assert.match(await page.innerText('#progress-label'), /모두 마치지 못했습니다/);
    await page.close();
  });

  it('refuses a plan that changed after it was confirmed, and unknown or unconfirmed runs', async () => {
    const { planId } = await getPlan();
    writeConfig({}, [{ click: '#done', allow: [{ method: 'POST', path: '/submit' }] }]);
    const changed = await send('POST', '/api/scenarios', { body: { scenario: 'apply', planId } });
    assert.equal(changed.status, 409);
    assert.equal(changed.json().code, 'PLAN_CHANGED');
    assert.equal((await send('POST', '/api/scenarios', { body: { scenario: 'apply' } })).status, 409);
    assert.equal((await send('POST', '/api/scenarios', { body: { scenario: 'other', planId } })).status, 400);
    assert.deepEqual(writes, []);
  });

  it('refuses to start when an environment variable is missing', async () => {
    delete process.env.KWCAG_UI_TEST_PERSON;
    try {
      const plan = await getPlan();
      assert.deepEqual(plan.env, [{ name: 'KWCAG_UI_TEST_PERSON', set: false }]);
      const res = await send('POST', '/api/scenarios', { body: { scenario: 'apply', planId: plan.planId } });
      assert.equal(res.status, 400);
      assert.match(res.json().error, /Missing environment variable/);
      assert.deepEqual(writes, []);
    } finally {
      process.env.KWCAG_UI_TEST_PERSON = PERSON;
    }
  });

  it('shows why a scenario cannot run', async () => {
    writeConfig({ options: { readOnlyGuard: 'off' } });
    assert.match((await getPlan()).error, /readOnlyGuard "strict"/);
  });

  it('refuses requests from other websites', async () => {
    const { planId } = await getPlan();
    const body = { scenario: 'apply', planId };
    const port = new URL(ui.url).port;
    for (const headers of [
      { Origin: 'https://evil.example' },
      { Origin: 'null' },
      { Origin: `http://127.0.0.1:${Number(port) + 1}` },
      { 'Sec-Fetch-Site': 'cross-site' },
      { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` },
    ]) {
      for (const urlPath of ['/api/scenarios', '/api/audit', '/api/discover']) {
        assert.equal((await send('POST', urlPath, { headers, body })).status, 403, JSON.stringify(headers));
      }
    }
    assert.equal((await send('GET', '/api/reports', { headers: { Host: 'evil.example' } })).status, 403);
    assert.equal((await send('GET', '/', { headers: { Host: `localhost:${port}` } })).status, 200);
    assert.equal((await send('GET', '/')).headers['x-frame-options'], 'DENY');
    assert.deepEqual(writes, []);
  });

  it('is limited to a local host and a config with scenarios', async () => {
    const io = () => {
      const out = [];
      return { out, stdout: { write: (t) => out.push(t) }, stderr: { write: (t) => out.push(t) } };
    };
    const remote = io();
    assert.equal(await runCli(['ui', '--config', configPath, '--host', '0.0.0.0', '--port', '0'], remote), 2);
    assert.match(remote.out.join(''), /non-local --host/);

    const empty = path.join(dir, 'empty.json');
    fs.writeFileSync(empty, '{}');
    const none = io();
    assert.equal(await runCli(['ui', '--config', empty, '--port', '0'], none), 2);
    assert.match(none.out.join(''), /No "scenarios" defined/);

    const plain = await startUiServer({ port: 0, outputDir: path.join(dir, 'out') });
    try {
      assert.equal((await (await fetch(plain.url)).text()).includes('id="scenario-select"'), false);
      const res = await fetch(`${plain.url}/api/scenarios`, { method: 'POST', body: '{"scenario":"apply"}' });
      assert.equal(res.status, 400);
    } finally {
      await plain.close();
    }
  });

  it('has no accessibility defects with a plan and results on screen', async () => {
    const audit = (viewports) => runSuite({
      urls: [`${ui.url}/`],
      viewports,
      checks: ['markup', 'axe', 'heading-title', 'target-size', 'kwcag-dom', 'keyboard-focus', 'contrast'],
      beforeAudit: async (page) => {
        await page.locator('#scenario-plan').getByText('POST /form').waitFor();
        await page.evaluate(() => {
          for (const id of ['run-section', 'progress-wrap', 'run-notice', 'scenario-error']) {
            document.getElementById(id).classList.remove('hidden');
          }
          document.getElementById('run-notice').textContent = '점검하지 못한 화면이 있습니다.';
          document.getElementById('scenario-error').textContent = '확인란을 선택해 주세요.';
          document.getElementById('progress-log').textContent = '[시작]';
        });
      },
    });
    const results = await Promise.all([
      audit({ desktop: { width: 1400, height: 900 } }),
      audit({ mobile: { device: 'iPhone 12' } }),
    ]);
    for (const result of results) {
      assert.equal(result.executionStatus, 'COMPLETED');
      assert.deepEqual(result.pages.flatMap((p) => p.issues).filter((i) => i.severity === 'defect'), []);
    }
  });
});
