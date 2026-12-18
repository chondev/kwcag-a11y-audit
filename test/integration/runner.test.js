'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');

function startFixtureServer() {
  const state = {
    loginPosts: 0,
    mutatePosts: 0,
  };

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (req.method === 'POST' && urlPath === '/login') {
      state.loginPosts += 1;
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'session=ok; Path=/',
      });
      res.end('<html><head><title>Logged In</title></head><body>OK</body></html>');
      return;
    }

    if (req.method === 'POST' && urlPath === '/mutate') {
      state.mutatePosts += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"mutated":true}');
      return;
    }

    if (urlPath === '/login-page') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html><head><title>Login</title></head><body>'
        + '<form method="post" action="/login"><button id="do-login" type="submit">Login</button></form>'
        + '</body></html>'
      );
      return;
    }

    const fileName = urlPath === '/second' ? 'second-page.html' : 'sample-page.html';
    const html = fs.readFileSync(path.join(FIXTURES_DIR, fileName), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        server,
        state,
        baseUrl: `http://127.0.0.1:${port}`,
      });
    });
  });
}

describe('page-runner & CLI integration', () => {
  let fixture;

  before(async () => {
    fixture = await startFixtureServer();
  });

  after(async () => {
    if (typeof fixture.server.closeAllConnections === 'function') {
      fixture.server.closeAllConnections();
    }
    await new Promise((resolve) => fixture.server.close(resolve));
  });

  it('runs custom auditors in lifecycle order, enforces read-only guard after auth, and runs postSuite', async () => {
    const executionOrder = [];

    const baseAuditor = {
      id: 'base-check',
      order: 10,
      supportedViewports: ['desktop', 'mobile'],
      async preflight() {
        return { ok: true };
      },
      async auditPage({ page, rawHtml }) {
        executionOrder.push('base-check');
        const title = await page.title();
        return {
          issues: [],
          data: { title, hasDoctype: /<!DOCTYPE html>/i.test(rawHtml || '') },
        };
      },
      async postSuite({ auditorDataByPage }) {
        const titleCounts = new Map();
        for (const entry of auditorDataByPage) {
          const title = entry.data['base-check']?.title;
          if (!title) continue;
          titleCounts.set(title, (titleCounts.get(title) || 0) + 1);
        }
        const issues = [];
        for (const [title, count] of titleCounts.entries()) {
          if (count > 1) {
            issues.push({
              ruleId: 'duplicate-title',
              kwcag: ['18-1'],
              severity: 'defect',
              message: `Duplicate title "${title}" across ${count} pages.`,
            });
          }
        }
        return { issues };
      },
    };

    const dependentMutatingAuditor = {
      id: 'mutating-check',
      order: 20,
      dependsOn: ['base-check'],
      supportedViewports: ['desktop'],
      mutatesPage: true,
      async auditPage({ page, previousResults }) {
        executionOrder.push('mutating-check');
        assert.equal(previousResults['base-check'].hasDoctype, true);

        // Attempt a form submission and a fetch POST; both must be blocked by Read-Only Guard.
        await page.setViewportSize({ width: 500, height: 500 });
        await page.evaluate(() => {
          document.getElementById('danger-form')?.submit();
        });
        const fetchBlocked = await page.evaluate(async () => {
          try {
            await fetch('/mutate', { method: 'POST', body: 'x=1' });
            return false;
          } catch (_) {
            return true;
          }
        });
        assert.equal(fetchBlocked, true);

        return {
          issues: [
            {
              ruleId: 'sample-review',
              kwcag: ['11-2'],
              severity: 'review',
              selector: '#submit-btn',
              message: 'Sample review item from mutating auditor.',
            },
          ],
        };
      },
    };

    const skippedAuditor = {
      id: 'skipped-check',
      order: 5,
      async preflight() {
        return { ok: false, reason: 'External runtime missing' };
      },
      async auditPage() {
        throw new Error('Should not execute when preflight failed');
      },
    };

    const result = await runSuite(
      {
        baseUrl: fixture.baseUrl,
        urls: ['/first', '/second'],
        viewports: {
          desktop: { width: 1280, height: 800 },
        },
        checks: ['mutating-check', 'base-check', 'skipped-check'],
        auth: {
          type: 'custom',
          async login(page) {
            await page.goto(`${fixture.baseUrl}/login-page`);
            await Promise.all([
              page.waitForNavigation(),
              page.click('#do-login'),
            ]);
            return true;
          },
        },
      },
      {
        customAuditors: [baseAuditor, dependentMutatingAuditor, skippedAuditor],
      }
    );

    assert.equal(fixture.state.loginPosts, 1);
    assert.equal(fixture.state.mutatePosts, 0);
    assert.deepEqual(executionOrder, ['base-check', 'mutating-check', 'base-check', 'mutating-check']);
    assert.equal(result.executionStatus, 'PARTIAL');
    assert.equal(result.evaluationStatus, 'ISSUES_AND_MANUAL_REVIEW');
    assert.equal(result.preflight['skipped-check'].status, 'skipped');
    assert.equal(result.pages[0].status, 'partial');
    assert.match(result.pages[0].error, /skipped-check/);
    assert.equal(result.pages.length, 2);
    assert.equal(result.suiteIssues.length, 1);
    assert.equal(result.suiteIssues[0].ruleId, 'duplicate-title');
    assert.equal(result.summary.defect, 1);
    assert.equal(result.summary.review, 2);
  });

  it('executes CLI single-URL and --config modes and writes JSON + Markdown reports', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-cli-'));
    try {
      const binPath = path.resolve(__dirname, '..', '..', 'bin', 'kwcag-audit.js');
      const outDirSingle = path.join(tmpDir, 'single');

      const { stdout: stdoutSingle } = await execFileAsync(
        process.execPath,
        [binPath, `${fixture.baseUrl}/first`, '--out', outDirSingle, '--format', 'json,markdown,html', '--fail-on', 'none'],
        { encoding: 'utf8' }
      );
      assert.match(stdoutSingle, /Done \(COMPLETED/);
      const singleFiles = fs.readdirSync(outDirSingle);
      assert.equal(singleFiles.some((f) => f.endsWith('.json')), true);
      assert.equal(singleFiles.some((f) => f.endsWith('.md')), true);
      assert.equal(singleFiles.some((f) => f.endsWith('.html')), true);

      const cfgPath = path.join(tmpDir, 'a11y.config.js');
      const outDirCfg = path.join(tmpDir, 'from-config');
      fs.writeFileSync(
        cfgPath,
        `module.exports = { baseUrl: ${JSON.stringify(fixture.baseUrl)}, urls: ['/first'], outputDir: ${JSON.stringify(outDirCfg)}, viewports: { desktop: { width: 1280, height: 720 } }, options: { failOn: 'none' } };\n`,
        'utf8'
      );

      const { stdout: stdoutCfg } = await execFileAsync(
        process.execPath,
        [binPath, '--config', cfgPath],
        { encoding: 'utf8' }
      );
      assert.match(stdoutCfg, /Done \(COMPLETED/);
      const cfgFiles = fs.readdirSync(outDirCfg);
      assert.equal(cfgFiles.some((f) => f.endsWith('.json')), true);
      assert.equal(cfgFiles.some((f) => f.endsWith('.md')), true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
