'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');
const targetSize = require('../../src/auditors/target-size');

describe('target-size auditor', () => {
  let server;
  let baseUrl;

  before(async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'target-size.html'), 'utf8');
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

  it('detects PC diagonal defects, hidden checkbox label pseudo-box notes, inline exemptions, and external rules', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
        checks: ['target-size'],
        rules: {
          externalTargetRules: [
            { id: 'example-map', hostPattern: /maps\.example\.net/i },
          ],
        },
      },
      { customAuditors: [targetSize.auditor] }
    );

    const page = result.pages[0];
    const defects = page.issues.filter((i) => i.severity === 'defect');
    const reviews = page.issues.filter((i) => i.severity === 'review');
    const infos = page.issues.filter((i) => i.severity === 'info');

    // #tiny-btn (12x12, diag 17.0 < 22.68) fails; #mobile-fail-btn (20x20, diag 28.3 >= 22.68) passes desktop
    assert.equal(defects.length, 1);
    assert.equal(defects[0].ruleId, 'desktop-target-diagonal');
    assert.match(defects[0].selector, /#tiny-btn/);
    assert.deepEqual(defects[0].kwcag, ['12-1']);

    // External map widget classified as review rather than defect
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0].ruleId, 'external-target-size');

    // Hidden checkbox measured via label with small ::before pseudo-box emits info note
    assert.equal(infos.some((i) => i.evidence?.viaLabel === true && i.evidence?.pseudoBox), true);
  });

  it('enforces 24x24px minimum box size on mobile viewport', async () => {
    const result = await runSuite(
      {
        baseUrl,
        urls: ['/'],
        viewports: { mobile: { device: 'iPhone 12' } },
        checks: ['target-size'],
      },
      { customAuditors: [targetSize.auditor] }
    );

    const defects = result.pages[0].issues.filter((i) => i.severity === 'defect');
    // Both #tiny-btn (12x12) and #mobile-fail-btn (20x20) and #ext-link (12x12) fail 24x24
    assert.equal(defects.some((i) => /#mobile-fail-btn/.test(i.selector)), true);
    assert.equal(defects.every((i) => i.ruleId === 'mobile-target-size'), true);
  });
});
