'use strict';

const http = require('node:http');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { runSuite } = require('../../src');
const { createPageResult, createSuiteResult } = require('../../src/core/schema');
const { formatHtml } = require('../../src/reporters');
const { VISUALLY_HIDDEN_SAMPLE } = require('../../src/reporters/remediation-guides');

function report(...ruleIds) {
  return formatHtml(createSuiteResult({
    pages: [createPageResult({
      url: 'https://example.com/',
      issues: ruleIds.map((ruleId) => ({ auditor: 'kwcag-dom', ruleId, severity: 'review', message: ruleId })),
    })],
  }));
}

describe('visually-hidden sample in the HTML report', () => {
  it('appears once, only when a remediation guide uses the class', () => {
    const count = (html) => html.split('id="visually-hidden-sample"').length - 1;
    assert.equal(count(report('duplicate-ambiguous-link', 'table-missing-caption')), 1);
    assert.equal(count(report('slider-aria-live')), 0);
  });

  it('is collapsed, copies the CSS by keyboard, and has no accessibility defects', async () => {
    const html = report('duplicate-ambiguous-link');
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      // Audit the expanded state as well as the default one.
      res.end(req.url === '/open' ? html.replaceAll('<details', '<details open') : html);
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await context.newPage();
      await page.goto(baseUrl);
      const button = page.locator('#btn-copy-sample');
      assert.equal(await button.isVisible(), false);
      await page.locator('#visually-hidden-sample > summary').press('Enter');
      await button.press('Enter');
      await page.locator('#btn-copy-sample.copied').waitFor();
      assert.match(await page.locator('#copy-status').textContent(), /visually-hidden CSS/);
      const clipboard = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(clipboard.replace(/\r\n/g, '\n'), VISUALLY_HIDDEN_SAMPLE.css);

      await page.setViewportSize({ width: 390, height: 800 });
      const table = page.locator('.table-wrap[tabindex="0"]').first();
      await table.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.activeElement.scrollLeft > 0);

      const result = await runSuite({
        baseUrl,
        urls: ['/open'],
        checks: ['axe', 'kwcag-dom', 'target-size', 'keyboard-focus'],
        viewports: { desktop: { width: 1280, height: 800 }, mobile: { device: 'iPhone 12' } },
      });
      assert.equal(result.executionStatus, 'COMPLETED');
      const defects = result.pages.flatMap((p) => p.issues).filter((i) => i.severity === 'defect');
      assert.deepEqual(defects.map((i) => `${i.viewport} ${i.ruleId} ${i.selector}`), []);
    } finally {
      await browser.close();
      server.closeAllConnections?.();
      await new Promise((resolve) => { server.close(resolve); });
    }
  });
});
