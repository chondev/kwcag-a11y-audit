'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createPageResult, createSuiteResult } = require('../../src/core/schema');
const { formatHtml, writeReports } = require('../../src/reporters');

describe('html-reporter', () => {
  it('generates self-contained accessible HTML and safely escapes HTML and script closing tags', () => {
    const suite = createSuiteResult({
      meta: { viewports: ['desktop'], checks: ['axe', 'contrast'] },
      preflight: {
        markup: { ok: false, status: 'skipped', reason: 'Java runtime missing' },
      },
      pages: [
        createPageResult({
          url: 'https://example.com/page',
          viewport: 'desktop',
          title: '<script>alert(1)</script>',
          httpStatus: 200,
          issues: [
            {
              auditor: 'contrast',
              ruleId: 'contrast-below',
              kwcag: ['8-1'],
              wcag: ['1.4.3'],
              severity: 'defect',
              selector: 'p#lead',
              message: 'Low contrast </script><img src=x onerror=alert(1)>',
            },
          ],
        }),
      ],
    });

    const html = formatHtml(suite);
    assert.match(html, /<!DOCTYPE html>/);
    assert.match(html, /<a class="skip-link" href="#main-content">/);
    assert.match(html, /<a class="url-link" href="https:\/\/example\.com\/page" target="_blank" rel="noopener noreferrer" title="새 창 열림">/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    // Embedded JSON must escape '<' to '\u003c' so '</script>' cannot break out of script tag
    assert.equal(html.includes('</script><img'), false);
    assert.match(html, /\\u003c\/script\\u003e/);
    assert.match(html, /해결 가이드 · 예시 코드 보기/);
    assert.match(html, /class="btn-copy"/);
    assert.match(html, /class="btn-copy-prompt"/);
    assert.match(html, /id="btn-copy-batch-prompt"/);
    assert.match(html, /id="select-all-issues"/);
    assert.match(html, /id="copy-status"/);

    // Ensure embedded JSON includes remediation guide for known rules
    const dataMatch = html.match(/<script id="audit-data" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(dataMatch);
    const embeddedIssues = JSON.parse(dataMatch[1]);
    assert.ok(embeddedIssues[0].guide && embeddedIssues[0].guide.after);

    // Ensure inline report <script> parses cleanly as valid JS
    const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.equal(scriptMatches.length, 1);
    assert.doesNotThrow(() => new vm.Script(scriptMatches[0][1]));

    // Ensure non-http(s) URLs are never rendered as clickable links
    const unsafeSuite = createSuiteResult({
      pages: [createPageResult({ url: 'javascript:alert(1)', viewport: 'desktop', issues: [] })],
    });
    assert.equal(formatHtml(unsafeSuite).includes('href="javascript:'), false);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-html-'));
    try {
      const written = writeReports(suite, { outputDir: tmpDir, formats: ['json', 'markdown', 'html'] });
      assert.equal(fs.existsSync(written.json), true);
      assert.equal(fs.existsSync(written.markdown), true);
      assert.equal(fs.existsSync(written.html), true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
