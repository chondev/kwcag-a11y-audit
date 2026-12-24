'use strict';

const http = require('node:http');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { runSuite } = require('../../src');
const { formatHtml, formatMarkdown } = require('../../src/reporters');

const PAGE = `<!DOCTYPE html><html lang="ko"><head><title>T</title></head><body><main><h1>T</h1>
<p id="t" style="color:#111;background:linear-gradient(#fff,#f5f5f5)">측정할 글자</p></main></body></html>`;

describe('grouped report from a real run', () => {
  it('shows names, measurements and clean errors, and groups rows in the browser', async () => {
    let report = '';
    const server = http.createServer((req, res) => {
      if (req.url === '/broken') { req.socket.destroy(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (req.url === '/report') res.end(report);
      else if (req.url === '/open') res.end(report.replace("'<details class=\"page-list\"", "'<details open class=\"page-list\""));
      else res.end(PAGE);
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
      const result = await runSuite({
        baseUrl,
        urls: [{ url: '/a', name: '첫 화면' }, '/b', { url: '/broken', name: '오류 화면' }],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['axe', 'contrast'],
      });
      const failed = result.pages[2];
      assert.equal(failed.name, '오류 화면');
      assert.match(failed.error, /page\.goto/);
      assert.doesNotMatch(failed.error, /\u001b|\[\d+m/);
      const { axeTargets } = result.pages[0].auditorMeta.contrast;
      assert.ok(axeTargets.measuredTexts > 0);
      assert.equal(axeTargets.passed, axeTargets.measuredTexts);
      assert.match(formatMarkdown(result), /모두 기준 통과/);

      report = formatHtml(result);
      const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/report`);
      const row = page.locator('#issue-tbody tr', { hasText: 'color-contrast' });
      assert.equal(await row.count(), 1);
      assert.match(await row.locator('.contrast-check').textContent(), /모두 기준 통과/);
      const summary = row.locator('.page-list > summary');
      assert.match(await summary.textContent(), /2개 화면/);
      await summary.press('Enter');
      assert.match(await row.locator('.page-list li').first().innerText(), /첫 화면[\s\S]*\/a/);

      await row.locator('.issue-select').check();
      assert.match(await page.locator('#issue-count').textContent(), /2건 선택됨/);
      await page.locator('#f-query').fill('첫 화면');
      assert.equal(await row.locator('.page-list').count(), 0);
      assert.equal(await row.locator('.issue-select').isChecked(), true);
      await row.locator('.issue-select').uncheck();
      await page.locator('#f-query').fill('');
      assert.equal(await row.locator('.issue-select').evaluate((el) => el.indeterminate), true);

      await row.locator('.guide-box > summary').click();
      await row.locator('.btn-copy-prompt').click();
      await row.locator('.btn-copy-prompt.copied').waitFor();
      const prompt = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(prompt, /반복된 화면 \(2개\)[\s\S]*첫 화면: .*\/a[\s\S]*\/b/);
      assert.match(prompt, /픽셀 실측/);

      const own = await runSuite({
        baseUrl,
        urls: ['/open'],
        checks: ['axe', 'kwcag-dom', 'target-size', 'keyboard-focus'],
        viewports: { desktop: { width: 1280, height: 800 }, mobile: { device: 'iPhone 12' } },
      });
      assert.equal(own.executionStatus, 'COMPLETED');
      const defects = own.pages.flatMap((p) => p.issues).filter((i) => i.severity === 'defect');
      assert.deepEqual(defects.map((i) => `${i.viewport} ${i.ruleId} ${i.selector}`), []);
    } finally {
      await browser.close();
      server.closeAllConnections?.();
      await new Promise((resolve) => { server.close(resolve); });
    }
  });
});
