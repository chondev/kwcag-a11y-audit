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

  it('detects WCAG 2.5.8 circle-vs-bounding-box overlap with an adjacent large button in Chromium', async () => {
    const overlapHtml = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>Spacing</title>
      <style>
        body { margin: 20px; }
        .row { display: flex; align-items: flex-start; gap: 1px; }
        #sm { width: 20px; height: 20px; padding: 0; border: 0; }
        #lg { width: 80px; height: 30px; padding: 0; border: 0; }
        #solo { margin-top: 40px; width: 20px; height: 20px; padding: 0; border: 0; display: block; }
      </style>
    </head><body><main><h1>Spacing</h1>
      <div class="row"><button id="sm" type="button">S</button><button id="lg" type="button">Large</button></div>
      <button id="solo" type="button">Solo</button>
    </main></body></html>`;

    const srv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(overlapHtml);
    });
    let overlapUrl;
    await new Promise((resolve) => {
      srv.listen(0, '127.0.0.1', () => {
        overlapUrl = `http://127.0.0.1:${srv.address().port}/`;
        resolve();
      });
    });

    try {
      const result = await runSuite(
        {
          urls: [overlapUrl],
          standard: 'wcag22aa',
          viewports: { desktop: { width: 1280, height: 800 } },
          checks: ['target-size'],
        },
        { customAuditors: [targetSize.auditor] }
      );

      const issues = result.pages[0].issues;
      const smIssue = issues.find((i) => /#sm/.test(i.selector));
      const soloIssue = issues.find((i) => /#solo/.test(i.selector));

      assert.ok(smIssue, 'Expected #sm to be reported');
      assert.equal(smIssue.severity, 'defect');
      assert.deepEqual(smIssue.wcag, ['2.5.8']);
      assert.equal(smIssue.evidence.wcag258ConflictType, 'target-box');

      // #solo (20x20, isolated) passes WCAG 2.5.8 via spacing exception and desktop KWCAG diagonal/reference thresholds
      assert.equal(soloIssue, undefined);
      assert.equal(issues.filter((i) => i.severity === 'defect').length, 1);
    } finally {
      srv.closeAllConnections?.();
      await new Promise((resolve) => srv.close(resolve));
    }
  });
});
