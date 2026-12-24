'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createPageResult, createSuiteResult } = require('../../src/core/schema');
const { compareWithBaseline } = require('../../src/core/baseline');
const { errorText } = require('../../src/core/error-text');
const { summarizeAxeTargets } = require('../../src/auditors/contrast');
const { formatHtml, formatMarkdown, formatJson } = require('../../src/reporters');
const {
  collectNumberedIssues,
  formatContrastChecks,
  groupRepeatedIssues,
} = require('../../src/reporters/issue-groups');

const favicon = {
  auditor: 'markup', ruleId: 'markup-other-error', kwcag: ['32-1'], severity: 'review', selector: 'line:8:157', message: 'Bad favicon',
};
const contrast = {
  auditor: 'axe', ruleId: 'color-contrast', kwcag: ['8-1'], severity: 'review', selector: '.mode', message: 'Check contrast', evidence: { targets: ['.mode'] },
};
const passed = { measuredTexts: 6, passed: 6, failed: 0, review: 0, unmeasured: 0 };
const mixed = { measuredTexts: 4, passed: 2, failed: 1, review: 1, unmeasured: 1 };

function suite(overrides = {}) {
  return createSuiteResult({
    pages: [
      createPageResult({
        url: 'https://example.com/?s=home', name: '홈', issues: [favicon, contrast], auditorMeta: { contrast: { status: 'ok', axeTargets: passed } },
      }),
      createPageResult({ url: 'https://example.com/?s=play', issues: [favicon, { ...favicon, message: 'Only here' }] }),
      createPageResult({ url: 'https://example.com/?s=down', name: '오류 화면', error: 'page.goto: Timeout' }),
    ],
    ...overrides,
  });
}

const headings = (md) => [...md.matchAll(/^## (\d+)\. (.+)$/gm)].map((m) => [Number(m[1]), m[2]]);
const htmlHeadings = (html) => [...html.matchAll(/<h2 id="[^"]+">(\d+)\. /g)].map((m) => Number(m[1]));

describe('repeated issues', () => {
  it('are shown once with every page, while the JSON list, counts and baseline stay unchanged', () => {
    const result = suite();
    const md = formatMarkdown(result);
    assert.equal(md.split('Bad favicon').length - 1, 1);
    assert.match(md, /<details><summary>2개 화면<\/summary>#1 홈: https:\/\/example\.com\/\?s=home<br>#3 https:\/\/example\.com\/\?s=play<\/details>/);
    assert.match(md, /\*\*반복 이슈\*\*: #3 /);
    assert.match(md, /\| #4 \|.*Only here/);

    const json = JSON.parse(formatJson(result));
    assert.equal(json.summary.total, 4);
    assert.deepEqual(json.pages.map((p) => p.issues.length), [2, 2, 0]);
    assert.equal(compareWithBaseline(result, json).summary.unchangedTotal, 4);
  });

  it('stay separate when the severity, selector or message differs', () => {
    const pages = [favicon, { ...favicon, severity: 'defect' }, { ...favicon, selector: 'line:9:1' }, { ...favicon, message: 'x' }]
      .map((issue, i) => createPageResult({ url: `https://example.com/${i}`, issues: [issue] }));
    assert.equal(groupRepeatedIssues(collectNumberedIssues(createSuiteResult({ pages }))).length, 4);
  });

  it('count one URL audited under two names as two pages', () => {
    const pages = ['닫힘', '열림'].map((name) => createPageResult({ url: 'https://example.com/', name, issues: [favicon] }));
    const [group] = groupRepeatedIssues(collectNumberedIssues(createSuiteResult({ pages })));
    assert.deepEqual(group.pages.map((p) => [p.name, p.nos]), [['닫힘', [1]], ['열림', [2]]]);
  });
});

describe('page names', () => {
  it('appear with the URL, including on failed pages', () => {
    const result = suite();
    const md = formatMarkdown(result);
    assert.match(md, /### \[데스크톱\(desktop\)\] 홈: https:\/\/example\.com\/\?s=home/);
    assert.match(md, /### \[데스크톱\(desktop\)\] https:\/\/example\.com\/\?s=play/);
    assert.match(md, /오류 화면: https:\/\/example\.com\/\?s=down/);
    const html = formatHtml(result);
    assert.match(html, /<td>홈<br><a class="url-link" href="https:\/\/example\.com\/\?s=home"/);
    assert.match(html, /<td>오류 화면<br><a/);
    assert.equal('name' in result.pages[1], false);
  });
});

describe('section numbers', () => {
  it('run in order whichever sections are present', () => {
    const extras = {
      preflight: { markup: { ok: false, status: 'skipped', reason: 'no java' } },
      suiteIssues: [{ auditor: 'heading-title', ruleId: 'duplicate-title', severity: 'defect', message: 'dup' }],
    };
    for (const result of [suite(), suite(extras), createSuiteResult({ pages: [] })]) {
      const md = headings(formatMarkdown(result));
      assert.deepEqual(md.map(([n]) => n), md.map((_, i) => i + 1));
      const html = htmlHeadings(formatHtml(result));
      assert.deepEqual(html, html.map((_, i) => i + 1));
    }
    assert.equal(headings(formatMarkdown(suite(extras))).length, headings(formatMarkdown(suite())).length + 2);
    assert.equal(htmlHeadings(formatHtml(suite(extras))).length, 5);
  });
});

describe('contrast measurement', () => {
  it('is shown next to the axe issue without changing its severity', () => {
    const result = suite();
    assert.match(formatMarkdown(result), /Check contrast<br>\*\*픽셀 실측: 글자 6개 측정, 모두 기준 통과\*\*/);
    assert.equal(result.pages[0].issues[1].severity, 'review');
  });

  it('never claims a full pass when something failed or was not measured', () => {
    assert.equal(formatContrastChecks([null]), '');
    assert.equal(
      formatContrastChecks([mixed]),
      '픽셀 실측: 글자 4개 측정, 통과 2개 · 미달 1개 · 판정 불가 1개 (측정하지 못한 대상 1개)'
    );
    assert.match(formatContrastChecks([passed, null]), /실측하지 않은 화면 1개/);
    assert.match(formatContrastChecks([{ ...mixed, measuredTexts: 0, passed: 0, failed: 0, review: 0 }]), /측정한 글자 없음/);
  });

  it('is not attached to issues found after expanding a tab', () => {
    const page = createPageResult({
      url: 'https://example.com/',
      issues: [{ ...contrast, evidence: { targets: ['.mode'], tab: '탭 2' } }],
      auditorMeta: { contrast: { status: 'ok', axeTargets: passed } },
    });
    assert.equal(collectNumberedIssues(createSuiteResult({ pages: [page] }))[0].contrastCheck, null);
  });

  it('counts only axe targets in their default state', () => {
    const rows = [
      { selector: '.a', texts: [{ result: 'measured-above' }, { result: 'below', state: 'focus' }], unsupported: [] },
      { selector: '.b', texts: [{ result: 'below' }, { result: 'review-composited' }], unsupported: ['x'] },
      { selector: '.c', reason: 'element-not-found', texts: [], unsupported: [] },
      { selector: '.configured', texts: [{ result: 'below' }], unsupported: [] },
    ];
    assert.deepEqual(summarizeAxeTargets(rows, ['.a', '.b', '.c']), {
      measuredTexts: 3, passed: 1, failed: 1, review: 1, unmeasured: 2,
    });
  });
});

describe('error text', () => {
  it('drops terminal color codes', () => {
    assert.equal(errorText(new Error('Call log:\n\u001b[2m  - navigating\u001b[22m')), 'Call log:\n  - navigating');
    assert.equal(errorText('plain [2m]'), 'plain [2m]');
  });
});
