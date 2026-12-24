'use strict';

function formatIssueNumberRanges(numbers) {
  const sorted = Array.from(new Set(
    (Array.isArray(numbers) ? numbers : [])
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n > 0)
  )).sort((a, b) => a - b);

  if (sorted.length === 0) return '';

  const parts = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      parts.push(start === prev ? ('#' + start) : ('#' + start + '~#' + prev));
      start = cur;
      prev = cur;
    }
  }
  parts.push(start === prev ? ('#' + start) : ('#' + start + '~#' + prev));
  return parts.join(', ');
}

function formatEvidenceSummary(evidence) {
  if (!evidence || typeof evidence !== 'object') return '';
  const bits = [];

  if (evidence.rawMessage) {
    bits.push(String(evidence.rawMessage).trim());
  }
  if (evidence.extract) {
    bits.push('발췌: ' + String(evidence.extract).replace(/\s+/g, ' ').trim().slice(0, 140));
  }
  if (typeof evidence.width === 'number' && typeof evidence.height === 'number') {
    bits.push('측정 크기: ' + evidence.width + '×' + evidence.height + 'px');
  }
  if (evidence.outlineContrast != null) {
    bits.push('포커스링 대비: ' + evidence.outlineContrast + ':1');
  }
  if (evidence.fg && evidence.bg) {
    bits.push('색상: ' + evidence.fg + ' / ' + evidence.bg + (evidence.required ? (' (기준 ' + evidence.required + ':1)') : ''));
  }
  if (evidence.href) {
    bits.push('대상 링크: ' + evidence.href + (evidence.width ? (' (폭 ' + evidence.width + 'px)') : ''));
  }
  if (evidence.name) {
    bits.push('반복 텍스트: "' + evidence.name + '"' + (evidence.count ? (' (' + evidence.count + '회)') : ''));
  }
  if (evidence.id && !evidence.rawMessage) {
    bits.push('ID: ' + evidence.id);
  }
  if (evidence.focusedTag) {
    bits.push('Enter 후 초점 위치: ' + evidence.focusedTag);
  }
  if (Array.isArray(evidence.targets) && evidence.targets.length > 0) {
    bits.push('관련 대상(' + evidence.targets.length + '건): ' + evidence.targets.slice(0, 3).join(', '));
  }

  return bits.join(' | ');
}

function buildSingleIssuePrompt(issue, meta) {
  if (!issue || typeof issue !== 'object') return '';
  const sevMap = { defect: '확정 결함', review: '수동 확인', info: '참고' };
  const sevLabel = sevMap[issue.severity] || String(issue.severity || '');
  const kwcag = Array.isArray(issue.kwcag) && issue.kwcag.length > 0 ? issue.kwcag.join(', ') : '-';
  const wcag = Array.isArray(issue.wcag) && issue.wcag.length > 0 ? issue.wcag.join(', ') : '-';
  const evText = formatEvidenceSummary(issue.evidence);
  const guide = issue.guide || null;
  const lines = [];

  lines.push('다음 웹 접근성 결함을 수정해 주세요.');
  lines.push('');
  lines.push('## 결함 정보');
  if (issue.no != null) lines.push('- 이슈 번호: #' + issue.no);
  lines.push('- 기준: KWCAG 2.2 [' + kwcag + '] / WCAG [' + wcag + '] (' + sevLabel + ')');
  if (meta && meta.standard) lines.push('- 점검 규격: ' + meta.standard);
  const pages = Array.isArray(issue.pages) ? issue.pages : [];
  if (pages.length > 1) {
    lines.push('- 같은 문제가 반복된 화면 (' + pages.length + '개):');
    pages.forEach((page) => {
      lines.push('  - ' + (page.name ? page.name + ': ' : '') + page.url + ' (' + page.viewport + ')');
    });
  } else {
    lines.push('- 대상 URL: ' + (issue.url || '-') + ' (' + (issue.viewport || '-') + ')');
  }
  lines.push('- 규칙 / 점검기: ' + (issue.ruleId || '-') + ' (' + (issue.auditor || '-') + ')');
  if (issue.selector) lines.push('- 위치 / 선택자: ' + issue.selector);
  lines.push('- 검출 내용: ' + (issue.message || '-'));
  if (evText) lines.push('- 근거(Evidence): ' + evText);
  if (issue.contrastNote) lines.push('- ' + issue.contrastNote);

  if (guide && guide.summary) {
    lines.push('');
    lines.push('## 권장 해결 방향');
    lines.push('- ' + guide.summary);
    if (guide.note) lines.push('- 참고: ' + guide.note);
    if (guide.after) {
      lines.push('');
      lines.push('```');
      lines.push(guide.after);
      lines.push('```');
    }
  }

  lines.push('');
  lines.push('## 작업 요청');
  lines.push('1. 위 URL·선택자·근거에 해당하는 프로젝트 소스(JSP/Vue/React/HTML/CSS)를 먼저 찾아 실제 원인을 확인하세요.');
  lines.push('2. 기존 기능과 화면 레이아웃을 깨지 않도록 최소 범위로 수정하세요.');
  lines.push('3. 수정한 파일, 변경 내용, 테스트/회귀 확인 결과를 요약해 보고하세요.');

  return lines.join('\n');
}

function groupIssuesForBatchPrompt(issues) {
  const map = new Map();
  const list = Array.isArray(issues) ? issues : [];

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const key = [
      item.url || '',
      item.viewport || '',
      item.ruleId || '',
      item.severity || '',
    ].join('|');

    if (!map.has(key)) {
      map.set(key, {
        key,
        url: item.url || '-',
        viewport: item.viewport || '-',
        auditor: item.auditor || '-',
        ruleId: item.ruleId || '-',
        severity: item.severity || 'review',
        kwcag: Array.isArray(item.kwcag) ? item.kwcag.slice() : [],
        wcag: Array.isArray(item.wcag) ? item.wcag.slice() : [],
        message: item.message || '-',
        evidence: item.evidence || null,
        guide: item.guide || null,
        issueNos: [],
        selectors: [],
        selectorSet: new Set(),
      });
    }

    const grp = map.get(key);
    if (item.no != null) grp.issueNos.push(item.no);
    if (item.selector && !grp.selectorSet.has(item.selector)) {
      grp.selectorSet.add(item.selector);
      grp.selectors.push(item.selector);
    }
  }

  return Array.from(map.values()).map((g) => ({
    url: g.url,
    viewport: g.viewport,
    auditor: g.auditor,
    ruleId: g.ruleId,
    severity: g.severity,
    kwcag: g.kwcag,
    wcag: g.wcag,
    message: g.message,
    evidence: g.evidence,
    guide: g.guide,
    issueNos: g.issueNos,
    count: g.issueNos.length || 1,
    selectors: g.selectors,
  }));
}

function buildBatchIssuesPrompt(issues, meta, opts) {
  const list = Array.isArray(issues) ? issues : [];
  if (list.length === 0) return '';
  if (list.length === 1) return buildSingleIssuePrompt(list[0], meta);

  const options = opts && typeof opts === 'object' ? opts : {};
  const maxGroups = Number.isInteger(options.maxGroups) && options.maxGroups > 0 ? options.maxGroups : 30;
  const groups = groupIssuesForBatchPrompt(list);
  const shownGroups = groups.slice(0, maxGroups);
  const omittedGroups = groups.length - shownGroups.length;
  const sevMap = { defect: '확정 결함', review: '수동 확인', info: '참고' };
  const lines = [];

  lines.push('다음 웹 접근성 점검 결함들을 유형별로 확인하고 수정해 주세요.');
  lines.push('');
  lines.push('## 요약');
  lines.push('- 대상 이슈: 총 ' + list.length + '건 (동일 URL·규칙 기준 ' + groups.length + '개 유형으로 그룹화)');
  if (meta && meta.standard) lines.push('- 점검 규격: ' + meta.standard);
  if (omittedGroups > 0) {
    lines.push('- 참고: 컨텍스트 길이 제한으로 상위 ' + maxGroups + '개 유형만 포함했습니다 (나머지 ' + omittedGroups + '개 유형은 심각도·URL 필터로 나누어 작업하세요).');
  }
  lines.push('');
  lines.push('## 수정 대상 목록');

  for (let i = 0; i < shownGroups.length; i += 1) {
    const g = shownGroups[i];
    const rangeText = formatIssueNumberRanges(g.issueNos);
    const sevLabel = sevMap[g.severity] || g.severity;
    const kwcag = g.kwcag.length > 0 ? g.kwcag.join(', ') : '-';
    const evText = formatEvidenceSummary(g.evidence);

    lines.push('');
    lines.push('### ' + (i + 1) + '. [' + sevLabel + '] ' + g.ruleId + ' (' + g.count + '건' + (rangeText ? (': ' + rangeText) : '') + ')');
    lines.push('- URL: ' + g.url + ' (' + g.viewport + ')');
    lines.push('- 기준 / 점검기: KWCAG [' + kwcag + '] / ' + g.auditor);
    lines.push('- 내용: ' + g.message);
    if (g.selectors.length > 0) {
      const shownSel = g.selectors.slice(0, 5).join(', ');
      const extraSel = g.selectors.length > 5 ? (' 외 ' + (g.selectors.length - 5) + '건') : '';
      lines.push('- 대표 선택자: ' + shownSel + extraSel);
    }
    if (evText) lines.push('- 근거: ' + evText);
    if (g.guide && g.guide.summary) {
      lines.push('- 권장 해결: ' + g.guide.summary);
      if (g.guide.after) {
        lines.push('```');
        lines.push(g.guide.after);
        lines.push('```');
      }
    }
  }

  lines.push('');
  lines.push('## 작업 요청');
  lines.push('1. 각 유형별로 프로젝트 소스(JSP/Vue/React/HTML/CSS)를 먼저 찾아 실제 원인을 확인하세요.');
  lines.push('2. 동일 원인에서 발생한 반복 이슈는 공통 템플릿/컴포넌트/CSS를 최소 범위로 수정해 한 번에 해결하세요.');
  lines.push('3. 기존 기능과 화면 레이아웃의 회귀 여부를 점검하고, 유형별 수정 파일과 처리 결과를 요약해 보고하세요.');

  return lines.join('\n');
}

function buildClientPromptHelpersScript() {
  return [
    formatIssueNumberRanges.toString(),
    formatEvidenceSummary.toString(),
    buildSingleIssuePrompt.toString(),
    groupIssuesForBatchPrompt.toString(),
    buildBatchIssuesPrompt.toString(),
  ].join('\n\n');
}

module.exports = {
  formatIssueNumberRanges,
  formatEvidenceSummary,
  buildSingleIssuePrompt,
  groupIssuesForBatchPrompt,
  buildBatchIssuesPrompt,
  buildClientPromptHelpersScript,
};
