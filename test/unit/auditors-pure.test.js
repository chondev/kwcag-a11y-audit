'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { analyzeTargets, toIssues } = require('../../src/auditors/target-size');
const { analyzeHeadings, analyzePageTitles, normalizeUrlForTitle } = require('../../src/auditors/heading-title');
const { extractWcagCodes, mapWcagToKwcag, sanitizeHtmlSnippet, partitionExclusions } = require('../../src/auditors/axe');
const { classifyMessage, formatMarkupMessage, findControlChars, filterRuntimeDuplicateIds } = require('../../src/auditors/markup');

describe('pure auditor analysis helpers', () => {
  it('evaluates target-size verdicts across desktop and mobile thresholds', () => {
    const sample = [
      { tag: 'button', name: 'A', path: 'button#a', w: 20, h: 20, fullW: 20, fullH: 20, clipped: false, inline: false, viaLabel: false, cx: 10, cy: 10 },
      { tag: 'button', name: 'B', path: 'button#b', w: 12, h: 12, fullW: 12, fullH: 12, clipped: false, inline: false, viaLabel: false, cx: 50, cy: 10 },
    ];
    const pc = analyzeTargets(sample, { viewport: 'desktop' });
    assert.equal(pc.counts.pass, 1);
    assert.equal(pc.counts.fail, 1);

    const mob = analyzeTargets(sample, { viewport: 'mobile' });
    assert.equal(mob.counts.fail, 2);

    // Isolated 20x20px target: spacing exception satisfied for WCAG 2.5.8
    const isolated = analyzeTargets(
      [{ tag: 'button', name: 'Solo', path: 'button#solo', w: 20, h: 20, fullW: 20, fullH: 20, clipped: false, inline: false, viaLabel: false, cx: 100, cy: 100 }],
      { viewport: 'mobile' }
    );
    const kwcagIssues = toIssues(isolated.targets, { viewport: 'mobile', url: 'https://example.com', standard: 'kwcag22' });
    assert.equal(kwcagIssues[0].severity, 'defect');
    assert.deepEqual(kwcagIssues[0].kwcag, ['12-1']);
    assert.deepEqual(kwcagIssues[0].wcag, []);

    const wcag22Isolated = toIssues(isolated.targets, { viewport: 'mobile', url: 'https://example.com', standard: 'wcag22aa' });
    assert.equal(wcag22Isolated[0].severity, 'info');
    assert.deepEqual(wcag22Isolated[0].wcag, []);

    const wcag21aIsolated = toIssues(isolated.targets, { viewport: 'mobile', url: 'https://example.com', standard: 'wcag21a' });
    assert.equal(wcag21aIsolated[0].severity, 'info');
    assert.deepEqual(wcag21aIsolated[0].wcag, []);

    // Crowded 20x20px targets (nearestCenter = 20 < 24): fails WCAG 2.5.8 AA
    const crowded = analyzeTargets(
      [
        { tag: 'button', name: 'A', path: 'button#a', w: 20, h: 20, fullW: 20, fullH: 20, clipped: false, inline: false, viaLabel: false, cx: 10, cy: 10 },
        { tag: 'button', name: 'B', path: 'button#b', w: 20, h: 20, fullW: 20, fullH: 20, clipped: false, inline: false, viaLabel: false, cx: 30, cy: 10 },
      ],
      { viewport: 'mobile' }
    );
    const wcag22Crowded = toIssues(crowded.targets, { viewport: 'mobile', url: 'https://example.com', standard: 'wcag22aa' });
    assert.equal(wcag22Crowded[0].severity, 'defect');
    assert.deepEqual(wcag22Crowded[0].wcag, ['2.5.8']);

    // 20x20px button next to an 80x30px button (1px gap): center distance is ~51.2px (>= 24px),
    // but the 24px diameter circle around (10, 10) intersects [21, 0, 101, 30] (edgeDist = 11px < 12px).
    const adjacentLarge = analyzeTargets(
      [
        { tag: 'button', name: 'Small', path: 'button#sm', w: 20, h: 20, fullW: 20, fullH: 20, clipped: false, inline: false, viaLabel: false, left: 0, top: 0, right: 20, bottom: 20, cx: 10, cy: 10 },
        { tag: 'button', name: 'Large', path: 'button#lg', w: 80, h: 30, fullW: 80, fullH: 30, clipped: false, inline: false, viaLabel: false, left: 21, top: 0, right: 101, bottom: 30, cx: 61, cy: 15 },
      ],
      { viewport: 'desktop' }
    );
    assert.equal(adjacentLarge.targets[0].strict.aa, true);
    assert.equal(adjacentLarge.targets[0].wcag258ConflictType, 'target-box');
    const wcag22AdjLarge = toIssues(adjacentLarge.targets, { viewport: 'desktop', url: 'https://example.com', standard: 'wcag22aa' });
    assert.equal(wcag22AdjLarge[0].severity, 'defect');
    assert.deepEqual(wcag22AdjLarge[0].wcag, ['2.5.8']);

    // Same 20x20px button with >= 2px gap to 80x30px button (edgeDist = 12px): circle touches but does not intersect -> exempt
    const spacedLarge = analyzeTargets(
      [
        { tag: 'button', name: 'Small', path: 'button#sm', w: 20, h: 20, fullW: 20, fullH: 20, clipped: false, inline: false, viaLabel: false, left: 0, top: 0, right: 20, bottom: 20, cx: 10, cy: 10 },
        { tag: 'button', name: 'Large', path: 'button#lg', w: 80, h: 30, fullW: 80, fullH: 30, clipped: false, inline: false, viaLabel: false, left: 22, top: 0, right: 102, bottom: 30, cx: 62, cy: 15 },
      ],
      { viewport: 'desktop' }
    );
    assert.equal(spacedLarge.targets[0].strict.aa, false);
    const wcag22SpacedLarge = toIssues(spacedLarge.targets, { viewport: 'desktop', url: 'https://example.com', standard: 'wcag22aa' });
    assert.equal(wcag22SpacedLarge.every((i) => i.severity !== 'defect'), true);
  });

  it('analyzes heading flow exceptions and normalizes URLs for title uniqueness', () => {
    const headings = [
      { idx: 0, level: 2, text: 'Nav', empty: false, path: 'aside > h2', region: 'aside', exposed: true, inPopup: false },
      { idx: 1, level: 1, text: 'Main', empty: false, path: 'main > h1', region: 'main', exposed: true, inPopup: false },
    ];
    const analyzed = analyzeHeadings(headings, [
      { id: 'aside-h2', match: (iss, h) => iss.type === 'before-first-h1' && h?.region === 'aside' },
    ]);
    assert.equal(analyzed.issues[0].category, 'known');

    assert.equal(
      normalizeUrlForTitle('https://example.com/list?page=2&cat=a', ['page']),
      'https://example.com/list?cat=a'
    );
    const dup = analyzePageTitles([
      { url: 'https://example.com/a', title: 'Same' },
      { url: 'https://example.com/b', title: 'Same' },
    ]);
    assert.equal(dup.issues.length, 1);
    assert.equal(dup.issues[0].ruleId, 'duplicate-title');

    const modalBackdropOnly = analyzeHeadings([
      { idx: 0, level: 1, text: 'Page Title', empty: false, path: 'main > h1', region: 'main', exposed: false, hiddenByModalBackdrop: true, inPopup: false },
    ]);
    assert.equal(modalBackdropOnly.issues.some((i) => i.type === 'no-h1'), false);

    const hiddenWithoutModal = analyzeHeadings([
      { idx: 0, level: 1, text: 'Page Title', empty: false, path: 'main > h1', region: 'main', exposed: false, hiddenByModalBackdrop: false, inPopup: false },
    ]);
    assert.equal(hiddenWithoutModal.issues.some((i) => i.type === 'no-h1'), true);
  });

  it('extracts WCAG/KWCAG mappings, partitions exclusions, and redacts sensitive snippets', () => {
    const wcag = extractWcagCodes(['wcag2a', 'wcag111', 'wcag143']);
    assert.deepEqual(wcag, ['1.1.1', '1.4.3']);
    assert.deepEqual(mapWcagToKwcag(wcag), ['1-1', '8-1']);

    const { disabledRules, excludedSelectors } = partitionExclusions(['color-contrast', '#widget', '.ad-box']);
    assert.deepEqual(disabledRules, ['color-contrast']);
    assert.deepEqual(excludedSelectors, ['#widget', '.ad-box']);

    const sanitized = sanitizeHtmlSnippet('<input type="password" value="secret123"> 900101-1234567');
    assert.match(sanitized, /\[REDACTED\]/);
    assert.match(sanitized, /value="\*\*\*"/);
    assert.match(sanitized, /\*{6}-\*{7}/);
  });

  it('classifies vnu markup messages, detects control chars, and filters runtime duplicate IDs', () => {
    assert.equal(classifyMessage({ message: 'Duplicate ID “dup”.' }), 'duplicate-id');
    assert.equal(classifyMessage({ message: 'Attribute “class” already specified.' }), 'duplicate-attr');
    assert.equal(classifyMessage({ message: 'Unclosed element “span”.' }), 'unclosed');
    assert.equal(classifyMessage({ message: 'Element “button” not allowed as child of element “a”.' }), 'nesting');
    assert.equal(classifyMessage({ message: 'The “border” attribute is obsolete.' }), 'obsolete');

    assert.match(formatMarkupMessage('Duplicate ID “dup”.'), /중복 ID "dup"/);
    assert.match(
      formatMarkupMessage('Style rule “.box” not allowed outside an “@scope” rule in a “style” element in “body”.'),
      /스타일 규칙\("\.box"\)/
    );
    assert.match(
      formatMarkupMessage('“td” start tag in table body.'),
      /<tbody> 내부에 <tr> 없이 <td>/
    );
    assert.match(
      formatMarkupMessage('CSS: “right”: only “0” can be a “unit”. You must put a unit after your number.'),
      /CSS "right" 속성 값에 단위가 누락되었습니다/
    );

    const ctrl = findControlChars('<div>ok\u0007bad</div>');
    assert.equal(ctrl.length, 1);
    assert.equal(ctrl[0].code, 'U+0007');

    const runtime = filterRuntimeDuplicateIds(
      { rawDup: { count: 2 }, dynDup: { count: 2 } },
      new Set(['rawDup'])
    );
    assert.deepEqual(runtime.map((r) => r.id), ['dynDup']);
  });
});
