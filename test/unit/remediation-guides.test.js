'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  getRemediationGuide,
  RULE_BUILDERS,
  KWCAG_FALLBACKS,
} = require('../../src/reporters/remediation-guides');

describe('remediation-guides', () => {
  it('produces valid summary and recommended code for every registered rule builder', () => {
    const keys = Object.keys(RULE_BUILDERS);
    assert.ok(keys.length >= 60, `Expected >= 60 rule builders, got ${keys.length}`);

    for (const ruleId of keys) {
      const guide = getRemediationGuide({ ruleId, selector: '.sample', evidence: {} });
      assert.ok(guide, `Expected guide for ruleId "${ruleId}"`);
      assert.ok(guide.summary && guide.summary.length > 5, `Empty summary for "${ruleId}"`);
      assert.ok(guide.after && guide.after.length > 5, `Empty after code for "${ruleId}"`);
    }
  });

  it('interpolates real evidence into dynamic remediation examples', () => {
    const nesting = getRemediationGuide({
      ruleId: 'markup-nesting',
      evidence: { rawMessage: 'Element “div” not allowed as child of element “label” in this context.' },
    });
    assert.match(nesting.summary, /<label>.*<span>/);
    assert.match(nesting.after, /<span>/);

    const obsolete = getRemediationGuide({
      ruleId: 'markup-obsolete',
      evidence: { rawMessage: 'The “frameborder” attribute on the “iframe” element is obsolete.' },
    });
    assert.match(obsolete.after, /style="border: 0;"/);

    const cssUnit = getRemediationGuide({
      ruleId: 'markup-other-error',
      evidence: { rawMessage: 'CSS: “right”: only “0” can be a “unit”. You must put a unit after your number.' },
    });
    assert.match(cssUnit.before, /right: 12;/);
    assert.match(cssUnit.after, /right: 12px;/);

    const ambLink = getRemediationGuide({
      ruleId: 'duplicate-ambiguous-link',
      evidence: { name: '바로가기' },
    });
    assert.match(ambLink.after, /바로가기/);
    assert.match(ambLink.after, /visually-hidden/);

    const skipHidden = getRemediationGuide({
      ruleId: 'skip-nav-target-hidden',
      evidence: { href: '#gnb', width: 768 },
    });
    assert.match(skipHidden.after, /max-width: 768px/);
    assert.match(skipHidden.after, /a\[href="#gnb"\]/);

    const mobileSize = getRemediationGuide({
      ruleId: 'mobile-target-size',
      selector: 'button.tiny',
      evidence: { width: 16, height: 16 },
    });
    assert.match(mobileSize.summary, /16×16px/);
    assert.match(mobileSize.after, /min-width: 24px/);

    const focusRing = getRemediationGuide({
      ruleId: 'low-contrast-focus-ring',
      selector: 'button.header-btn',
      evidence: { outlineContrast: 1.46 },
    });
    assert.match(focusRing.summary, /1\.46:1/);
    assert.match(focusRing.after, /box-shadow: 0 0 0 3px #ffffff/);
  });

  it('falls back to KWCAG guide for unknown ruleIds with known KWCAG codes, and returns null otherwise', () => {
    for (const code of Object.keys(KWCAG_FALLBACKS)) {
      const fb = getRemediationGuide({ ruleId: 'custom-unknown-rule', kwcag: [code] });
      assert.ok(fb && fb.summary && fb.after, `Expected fallback for KWCAG ${code}`);
    }

    assert.equal(getRemediationGuide({ ruleId: 'unknown-without-kwcag', kwcag: [] }), null);
    assert.equal(getRemediationGuide(null), null);
  });
});
