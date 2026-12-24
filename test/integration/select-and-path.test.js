'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { scanSelectArrowDown } = require('../../src/auditors/keyboard-focus');
const { startUiServer } = require('../../src/ui/server');

describe('platform-dependent layouts and keys', () => {
  let browser;
  before(async () => { browser = await chromium.launch(); });
  after(async () => { await browser.close(); });

  it('finds selects that submit on change, and only those', async () => {
    const page = await browser.newPage();
    const options = '<option>1</option><option>2</option>';
    await page.setContent(`
      <form><select id="submits" onchange="this.form.submit()">${options}</select></form>
      <form><select id="plain">${options}</select></form>
      <form><select id="handled" onkeydown="event.preventDefault()" onchange="this.form.submit()">${options}</select></form>
      <form><select id="no-next" onchange="this.form.submit()"><option selected>1</option><option disabled>2</option></select></form>`);
    const { issues, checked } = await scanSelectArrowDown(page);
    assert.equal(checked, 4);
    assert.deepEqual(issues.map((i) => i.path), ['select#submits']);
    assert.equal(/macOS/.test(issues[0].message), process.platform === 'darwin');
    assert.deepEqual(await page.$$eval('select', (els) => els.map((el) => el.selectedIndex)), [0, 0, 0, 0]);
  });

  it('wraps a long output path in the web UI on a narrow screen', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-ui-path-'));
    const ui = await startUiServer({ port: 0, outputDir: path.join(dir, 'long'.repeat(30)) });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
      await page.goto(ui.url);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

      // The report table scrolls inside its own area, by keyboard and with a visible focus ring.
      const table = page.locator('.table-wrap');
      await page.locator('#btn-refresh-reports').focus();
      await page.keyboard.press('Tab');
      assert.equal(await table.evaluate((el) => el === document.activeElement), true);
      assert.equal(await table.evaluate((el) => getComputedStyle(el).outlineStyle), 'solid');
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.activeElement.scrollLeft > 0);
    } finally {
      await ui.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
