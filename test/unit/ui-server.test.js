'use strict';

const vm = require('node:vm');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseCliArgs } = require('../../bin/kwcag-audit');
const { renderUiHtml } = require('../../src/ui/render-ui');
const {
  isSafeReportFileName,
  validatePreAuditSteps,
  validateAuditPayload,
} = require('../../src/ui/job-manager');

describe('Web UI unit helpers', () => {
  it('parses kwcag-audit ui CLI options and rejects invalid ports', () => {
    const def = parseCliArgs(['ui']);
    assert.equal(def.command, 'ui');
    assert.equal(def.host, '127.0.0.1');
    assert.equal(def.port, 3100);
    assert.equal(def.open, false);

    const custom = parseCliArgs(['ui', '-p', '4200', '--host', '0.0.0.0', '-o', './reports', '--open']);
    assert.equal(custom.port, 4200);
    assert.equal(custom.host, '0.0.0.0');
    assert.equal(custom.outputDir, './reports');
    assert.equal(custom.open, true);

    assert.throws(() => parseCliArgs(['ui', '--port', '99999']), /Invalid --port/);
    assert.throws(() => parseCliArgs(['ui', '--port', 'abc']), /Invalid --port/);
  });

  it('renders accessible Web UI HTML with syntactically valid inline JavaScript', () => {
    const html = renderUiHtml({ version: '0.1.0', outputDir: './a11y-results' });
    assert.match(html, /<html lang="ko">/);
    assert.match(html, /href="#main-content"/);
    assert.match(html, /id="opt-standard"/);
    assert.match(html, /id="opt-profile"/);
    assert.match(html, /aria-live="polite"/);

    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, 'Expected inline script block in UI HTML');
    assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), 'Inline UI script must be valid JS');
  });

  it('enforces safe report filenames and rejects path traversal attempts', () => {
    assert.equal(isSafeReportFileName('a11y-report-20261218-150000.html'), true);
    assert.equal(isSafeReportFileName('a11y-report-20261218-150000.json'), true);
    assert.equal(isSafeReportFileName('a11y-report-20261218-150000.md'), true);

    assert.equal(isSafeReportFileName('../package.json'), false);
    assert.equal(isSafeReportFileName('sub/a11y-report.html'), false);
    assert.equal(isSafeReportFileName('a11y-report.js'), false);
    assert.equal(isSafeReportFileName('..'), false);
  });

  it('validates declarative preAuditSteps and audit payload constraints', () => {
    const steps = validatePreAuditSteps([
      { action: 'click', selector: '.modal-close' },
      { action: 'wait', ms: 300 },
    ]);
    assert.equal(steps.length, 2);
    assert.equal(steps[0].optional, true);

    assert.throws(() => validatePreAuditSteps([{ action: 'eval', code: 'alert(1)' }]), /Unsupported/);
    assert.throws(() => validatePreAuditSteps([{ action: 'wait', ms: 99999 }]), /between 50 and 10000/);
    assert.throws(() => validateAuditPayload({ urls: ['file:///etc/passwd'] }), /Only http/);
    assert.throws(() => validateAuditPayload({ urls: [] }), /At least one valid/);
    assert.throws(() => validateAuditPayload({ urls: ['https://example.com'], standard: 'bad' }), /Invalid standard/);
    assert.throws(() => validateAuditPayload({ urls: ['https://example.com'], profile: 'bad' }), /Invalid profile/);
    const okPayload = validateAuditPayload({ urls: ['https://example.com'], standard: 'strict', profile: 'thorough' });
    assert.equal(okPayload.standard, 'strict');
    assert.equal(okPayload.profile, 'thorough');
    assert.equal(okPayload.options.expandTabs, true);
  });
});
