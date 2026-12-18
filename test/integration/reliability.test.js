'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { runSuite } = require('../../src');
const { runCli } = require('../../bin/kwcag-audit');
const { getRemediationGuide } = require('../../src/reporters/remediation-guides');

describe('execution reliability, CLI exit codes, and interactive remediation examples', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/missing-404') {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>404</title></head><body><main><h1>Not Found</h1></main></body></html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>OK</title></head><body><main><h1>OK</h1></main></body></html>');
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

  it('rejects unknown auditor names (typos) with CLI exit code 2', async () => {
    let stderr = '';
    const code = await runCli(
      [`${baseUrl}/`, '--checks=axee', '--quiet'],
      {
        stdout: { write() {} },
        stderr: { write: (s) => { stderr += s; } },
      }
    );

    assert.equal(code, 2);
    assert.match(stderr, /Unknown auditor\(s\): axee/);
  });

  it('fails CLI with exit code 1 and FAILED/NO_RESULTS on HTTP 404 responses', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-404-'));
    let stdout = '';
    try {
      const code = await runCli(
        [`${baseUrl}/missing-404`, '--checks=heading-title', '-o', tmpDir],
        {
          stdout: { write: (s) => { stdout += s; } },
          stderr: { write() {} },
        }
      );

      assert.equal(code, 1);
      assert.match(stdout, /FAILED \/ NO_RESULTS/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('marks suite as PARTIAL when one auditor throws and fails CLI rather than silently succeeding', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['ok-auditor', 'crash-auditor'],
      },
      {
        customAuditors: [
          {
            id: 'ok-auditor',
            order: 10,
            async auditPage() {
              return { issues: [] };
            },
          },
          {
            id: 'crash-auditor',
            order: 20,
            async auditPage() {
              throw new Error('Synthetic auditor boom');
            },
          },
        ],
      }
    );

    assert.equal(result.executionStatus, 'PARTIAL');
    assert.equal(result.pages[0].status, 'partial');
    assert.match(result.pages[0].error, /crash-auditor/);
  });

  it('marks suite PARTIAL and exits with code 1 when one requested auditor is skipped by preflight (e.g. markup without Java)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-partial-skip-'));
    const cfgPath = path.join(tmpDir, 'a11y.config.js');
    fs.writeFileSync(
      cfgPath,
      `module.exports = {
        baseUrl: ${JSON.stringify(baseUrl)},
        urls: ['/'],
        outputDir: ${JSON.stringify(tmpDir)},
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['markup', 'axe'],
        rules: { javaCmd: 'nonexistent-java-binary-xyz' },
      };\n`,
      'utf8'
    );
    let stdout = '';
    try {
      const code = await runCli(['--config', cfgPath], {
        stdout: { write: (s) => { stdout += s; } },
        stderr: { write() {} },
      });

      assert.equal(code, 1);
      assert.match(stdout, /PARTIAL \/ /);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('marks suite FAILED / NO_RESULTS and exits with code 1 when zero auditors can run on requested viewport', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-mobile-markup-'));
    let stdout = '';
    try {
      const code = await runCli(
        [`${baseUrl}/`, '--mobile', '--checks=markup', '-o', tmpDir],
        {
          stdout: { write: (s) => { stdout += s; } },
          stderr: { write() {} },
        }
      );

      assert.equal(code, 1);
      assert.match(stdout, /FAILED \/ NO_RESULTS/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('stays COMPLETED on multi-viewport runs when desktop-only auditor skips mobile while other auditors run', async () => {
    const result = await runSuite({
      baseUrl,
      urls: ['/'],
      viewports: {
        desktop: { width: 1280, height: 800 },
        mobile: { width: 375, height: 812, isMobile: true, hasTouch: true },
      },
      checks: ['markup', 'heading-title'],
    });

    assert.equal(result.executionStatus, 'COMPLETED');
    assert.equal(result.pages.length, 2);
    assert.equal(result.pages.every((p) => p.status === 'ok'), true);
  });

  it('provides a keyboard-operable native checkbox in the aria-required-attr remediation example', async () => {
    const guide = getRemediationGuide({ ruleId: 'aria-required-attr' });
    assert.ok(guide && guide.after);
    assert.match(guide.after, /<input type="checkbox"/);

    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent(`<!DOCTYPE html><html lang="ko"><body>${guide.after}</body></html>`);
      const checkbox = page.locator('input[type="checkbox"]');
      await checkbox.focus();
      assert.equal(await checkbox.isChecked(), false);
      await page.keyboard.press('Space');
      assert.equal(await checkbox.isChecked(), true);
    } finally {
      await browser.close();
    }
  });
});
