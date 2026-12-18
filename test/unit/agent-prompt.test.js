'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  formatIssueNumberRanges,
  formatEvidenceSummary,
  buildSingleIssuePrompt,
  groupIssuesForBatchPrompt,
  buildBatchIssuesPrompt,
} = require('../../src/reporters/agent-prompt');
const { getRemediationGuide } = require('../../src/reporters/remediation-guides');

describe('agent-prompt builder', () => {
  it('compresses contiguous issue numbers into concise ranges', () => {
    assert.equal(formatIssueNumberRanges([10, 11, 12, 13, 14]), '#10~#14');
    assert.equal(formatIssueNumberRanges([2, 5, 6, 7, 11, 12]), '#2, #5~#7, #11~#12');
    assert.equal(formatIssueNumberRanges([3]), '#3');
    assert.equal(formatIssueNumberRanges([]), '');
  });

  it('builds a structured single-issue agent prompt with evidence and remediation code', () => {
    const issue = {
      no: 10,
      url: 'https://example.com/app/index.html#/viewer',
      viewport: 'desktop',
      severity: 'defect',
      auditor: 'markup',
      ruleId: 'markup-nesting',
      kwcag: ['32-1'],
      wcag: ['4.1.1'],
      selector: 'line:661:6287',
      message: '<div> 요소는 <label> 요소의 자식으로 중첩할 수 없습니다.',
      evidence: {
        rawMessage: 'Element “div” not allowed as child of element “label” in this context.',
      },
    };
    issue.guide = getRemediationGuide(issue);

    const ev = formatEvidenceSummary(issue.evidence);
    assert.match(ev, /Element “div” not allowed/);

    const prompt = buildSingleIssuePrompt(issue, { standard: 'KWCAG 2.2 표준 (WCAG 2.1 AA)' });
    assert.match(prompt, /이슈 번호: #10/);
    assert.match(prompt, /KWCAG 2\.2 \[32-1\]/);
    assert.match(prompt, /markup-nesting/);
    assert.match(prompt, /line:661:6287/);
    assert.match(prompt, /<span>/);
    assert.match(prompt, /## 작업 요청/);
  });

  it('groups repeated (URL + ruleId) issues in batch prompts and enforces maxGroups limit', () => {
    const repeated = [];
    for (let i = 10; i <= 19; i += 1) {
      const item = {
        no: i,
        url: 'https://example.com/app/index.html#/viewer',
        viewport: 'desktop',
        severity: 'defect',
        auditor: 'markup',
        ruleId: 'markup-nesting',
        kwcag: ['32-1'],
        wcag: ['4.1.1'],
        selector: `line:661:${6200 + i * 10}`,
        message: '<div> 요소는 <label> 요소의 자식으로 중첩할 수 없습니다.',
        evidence: { rawMessage: 'Element “div” not allowed as child of element “label”.' },
      };
      item.guide = getRemediationGuide(item);
      repeated.push(item);
    }

    repeated.push({
      no: 25,
      url: 'https://example.com/index.do',
      viewport: 'desktop',
      severity: 'defect',
      auditor: 'kwcag-dom',
      ruleId: 'duplicate-ambiguous-link',
      kwcag: ['19-1'],
      wcag: ['2.4.4'],
      selector: 'div.card > a',
      message: '동일한 모호 링크("바로가기")가 반복되었습니다.',
      evidence: { name: '바로가기', count: 2 },
      guide: getRemediationGuide({ ruleId: 'duplicate-ambiguous-link', evidence: { name: '바로가기' } }),
    });

    const groups = groupIssuesForBatchPrompt(repeated);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].count, 10);
    assert.equal(groups[0].selectors.length, 10);

    const prompt = buildBatchIssuesPrompt(repeated, { standard: 'KWCAG 2.2 표준' });
    assert.match(prompt, /총 11건 \(동일 URL·규칙 기준 2개 유형으로 그룹화\)/);
    assert.match(prompt, /#10~#19/);
    assert.match(prompt, /외 5건/);
    assert.match(prompt, /duplicate-ambiguous-link/);

    // Truncation notice when exceeding maxGroups
    const truncated = buildBatchIssuesPrompt(repeated, null, { maxGroups: 1 });
    assert.match(truncated, /상위 1개 유형만 포함/);
    assert.match(truncated, /나머지 1개 유형/);
  });
});
