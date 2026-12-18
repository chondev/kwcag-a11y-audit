'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');
const keyboardFocus = require('../../src/auditors/keyboard-focus');

describe('keyboard-focus auditor', () => {
  let server;
  let baseUrl;

  before(async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'keyboard-focus.html'), 'utf8');
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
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

  it('detects non-focusable clickables, missing focus ring, select ArrowDown jump, broken skip nav, and dialog focus issues', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['keyboard-focus'],
        rules: {
          skipNavWidths: [1280, 400],
          popupTriggers: ['#open-dlg'],
        },
      },
      { customAuditors: [keyboardFocus.auditor] }
    );

    const issues = result.pages[0].issues;
    const ruleIds = new Set(issues.map((i) => i.ruleId));

    assert.equal(ruleIds.has('anchor-without-href'), true);
    assert.equal(ruleIds.has('noninteractive-onclick'), true);
    assert.equal(ruleIds.has('missing-focus-ring'), true);
    assert.equal(ruleIds.has('low-contrast-focus-ring'), true);
    assert.equal(
      issues.some((i) => i.ruleId === 'low-contrast-focus-ring' && /#dual-ring-btn/.test(i.selector || '')),
      false,
      'Dual-color halo focus ring on dark background should not trigger low-contrast-focus-ring'
    );
    assert.equal(
      issues.some((i) => i.ruleId === 'low-contrast-focus-ring' && /#transition-dual-ring-btn/.test(i.selector || '')),
      false,
      'Transitioned dual-color halo focus ring should finish CSSTransition before contrast evaluation'
    );
    assert.equal(
      issues.some((i) => i.ruleId === 'hidden-focus-target' && /#styled-radio/.test(i.selector || '')),
      false,
      'Visually hidden radio with visible sibling label focus ring should not trigger hidden-focus-target'
    );
    assert.equal(
      issues.some((i) => i.ruleId === 'hidden-focus-target' && /#broken-hidden-radio/.test(i.selector || '')),
      true,
      'Visually hidden radio without any visible focus ring should still trigger hidden-focus-target'
    );
    assert.equal(
      issues.some((i) => i.ruleId === 'low-contrast-focus-ring' && /#low-contrast-ring-btn/.test(i.selector || '')),
      true,
      'Single low-contrast focus ring should still trigger low-contrast-focus-ring'
    );
    assert.equal(
      issues.some((i) => i.ruleId === 'focus-order-jump' && /#col-right-top/.test(i.selector || '')),
      false,
      'Natural left-to-right 2-column transition should not trigger focus-order-jump'
    );
    assert.equal(
      issues.some((i) => i.ruleId === 'focus-order-jump' && /#rev-second-top/.test(i.selector || '')),
      true,
      'Same-column upward focus reversal should still trigger focus-order-jump'
    );
    assert.equal(ruleIds.has('select-arrow-focus-jump'), true);
    assert.equal(ruleIds.has('skip-nav-target-missing'), true);
    assert.equal(
      issues.some((i) => i.ruleId === 'skip-nav-focus-not-moved' && /#content-no-tabindex/.test(i.selector || '')),
      false,
      'Skip link targeting landmark without tabindex="-1" should pass when next Tab enters the target'
    );
    assert.equal(ruleIds.has('dialog-focus-not-entered'), true);
    assert.equal(ruleIds.has('dialog-esc-not-closed'), true);
  });

  it('skips keyboard-focus on mobile viewport cleanly', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { mobile: { device: 'iPhone 12' } },
        checks: ['keyboard-focus'],
      },
      { customAuditors: [keyboardFocus.auditor] }
    );

    assert.equal(result.pages[0].skippedAuditors.some((s) => s.auditor === 'keyboard-focus'), true);
  });
});
