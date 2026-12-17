'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const execFileAsync = promisify(execFile);

describe('Phase 4 CI features (sitemap, plugins, baseline gate)', () => {
  let server;
  let baseUrl;
  let mode = 'baseline';

  before(async () => {
    server = http.createServer((req, res) => {
      const p = (req.url || '/').split('?')[0];
      if (p === '/sitemap.xml') {
        res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
        res.end(`<?xml version="1.0" encoding="UTF-8"?>
          <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            <url><loc>${baseUrl}/page-one</loc></url>
            <url><loc>${baseUrl}/page-two</loc></url>
          </urlset>`);
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      const extraDefect = mode === 'regressed' && p === '/page-two'
        ? '<a id="new-reg" href="https://example.org" target="_blank">New External</a>'
        : '';
      // Both runs have an existing defect (#legacy-tiny button)
      res.end(`<!DOCTYPE html>
        <html lang="ko">
        <head><meta charset="utf-8"><title>Page ${p}</title></head>
        <body>
          <main>
            <h1>Page ${p}</h1>
            <button id="legacy-tiny" style="width:10px;height:10px;padding:0;border:0;" type="button">x</button>
            ${extraDefect}
          </main>
        </body>
        </html>`);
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

  it('loads URLs via HTTP sitemap, runs a config plugin, and enforces baseline new-defect CI gate', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-p4-'));
    const binPath = path.resolve(__dirname, '..', '..', 'bin', 'kwcag-audit.js');

    try {
      const pluginPath = path.join(tmpDir, 'custom-plugin.js');
      fs.writeFileSync(
        pluginPath,
        `module.exports = {
          id: 'custom-meta-plugin',
          order: 60,
          async auditPage({ url, viewport }) {
            return {
              issues: [{
                ruleId: 'plugin-ping',
                kwcag: ['18-1'],
                severity: 'info',
                viewport,
                url,
                message: 'Custom plugin executed.',
              }],
            };
          },
        };\n`,
        'utf8'
      );

      const baseOut = path.join(tmpDir, 'base-run');
      const cfgPath = path.join(tmpDir, 'a11y.config.js');
      fs.writeFileSync(
        cfgPath,
        `module.exports = {
          sitemap: ${JSON.stringify(`${baseUrl}/sitemap.xml`)},
          plugins: ['./custom-plugin.js'],
          checks: ['target-size', 'kwcag-dom'],
          viewports: { desktop: { width: 1280, height: 800 } },
          outputDir: ${JSON.stringify(baseOut)},
          options: { failOn: 'none', formats: ['json'] },
        };\n`,
        'utf8'
      );

      // 1) Baseline run (2 pages from sitemap + custom plugin + existing defect)
      mode = 'baseline';
      await execFileAsync(process.execPath, [binPath, '--config', cfgPath], { encoding: 'utf8' });
      const baseJsonName = fs.readdirSync(baseOut).find((f) => f.endsWith('.json'));
      assert.ok(baseJsonName, 'Expected baseline JSON report');
      const baseJsonPath = path.join(baseOut, baseJsonName);
      const baseReport = JSON.parse(fs.readFileSync(baseJsonPath, 'utf8'));
      assert.equal(baseReport.pages.length, 2);
      assert.equal(baseReport.pages[0].issues.some((i) => i.auditor === 'custom-meta-plugin'), true);
      assert.equal(baseReport.summary.defect >= 2, true);

      // 2) Same state with --baseline and --fail-on=defect -> MUST EXIT 0 (no new defects!)
      const checkOut1 = path.join(tmpDir, 'check-unchanged');
      const { stdout: out1 } = await execFileAsync(
        process.execPath,
        [binPath, '--config', cfgPath, '--baseline', baseJsonPath, '--fail-on', 'defect', '--out', checkOut1],
        { encoding: 'utf8' }
      );
      assert.match(out1, /Baseline diff: newDefects=0/);

      // 3) Regressed state with a newly introduced defect -> MUST EXIT 1!
      mode = 'regressed';
      const checkOut2 = path.join(tmpDir, 'check-regressed');
      let regressedExitCode = 0;
      let regressedStdout = '';
      try {
        await execFileAsync(
          process.execPath,
          [binPath, '--config', cfgPath, '--baseline', baseJsonPath, '--fail-on', 'defect', '--out', checkOut2],
          { encoding: 'utf8' }
        );
      } catch (err) {
        regressedExitCode = err.code;
        regressedStdout = err.stdout || '';
      }
      assert.equal(regressedExitCode, 1);
      assert.match(regressedStdout, /Baseline diff: newDefects=1/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
