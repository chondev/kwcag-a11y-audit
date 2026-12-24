'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { STANDARDS, PROFILES } = require('../config/defaults');
const { formatIssueNumberRanges } = require('./agent-prompt');
const {
  collectNumberedIssues,
  createUrlNameLookup,
  formatContrastChecks,
  groupRepeatedIssues,
  pageNameOf,
} = require('./issue-groups');

const SEVERITY_LABELS = Object.freeze({
  defect: '확정 결함',
  review: '수동 확인',
  info: '참고',
});

const EXECUTION_LABELS = Object.freeze({
  COMPLETED: '완료',
  PARTIAL: '부분 완료',
  FAILED: '실패',
  EMPTY: '대상 없음',
});

const EVALUATION_LABELS = Object.freeze({
  NO_ISSUES: '이상 없음',
  ISSUES_FOUND: '확정 결함 발견',
  MANUAL_REVIEW_REQUIRED: '수동 확인 필요',
  ISSUES_AND_MANUAL_REVIEW: '결함 및 수동 확인 필요',
  NO_RESULTS: '결과 없음',
});

const VIEWPORT_LABELS = Object.freeze({
  desktop: '데스크톱',
  mobile: '모바일',
  all: '전체',
});

const PREFLIGHT_STATUS_LABELS = Object.freeze({
  ready: '준비됨',
  skipped: '건너뜀',
  unavailable: '미등록',
});

function formatSkipReason(reason) {
  const text = String(reason || '');
  if (text.startsWith('viewport-not-supported:')) {
    return `미지원 뷰포트(${formatViewport(text.slice('viewport-not-supported:'.length))})`;
  }
  if (text.startsWith('dependency-unavailable:')) {
    return `선행 점검기 미실행(${text.slice('dependency-unavailable:'.length)})`;
  }
  if (text === 'preflight-failed') return '사전 점검 실패';
  return text;
}

function formatStatus(code, labels) {
  const label = labels[code];
  return label ? `${label} (\`${escapeCell(code)}\`)` : `\`${escapeCell(code || 'UNKNOWN')}\``;
}

function formatViewport(vp) {
  return VIEWPORT_LABELS[vp] ? `${VIEWPORT_LABELS[vp]}(${vp})` : String(vp || '-');
}

function escapeCell(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/</g, '&lt;')
    .trim();
}

function formatCodeList(codes) {
  if (!Array.isArray(codes) || codes.length === 0) return '-';
  return codes.map((c) => `\`${escapeCell(c)}\``).join(', ');
}

function formatSeverity(severity) {
  const label = SEVERITY_LABELS[severity] || severity;
  return `${label}(\`${escapeCell(severity)}\`)`;
}

function formatIssueCells({ first, pages }) {
  const check = formatContrastChecks(pages.map((page) => page.contrastCheck));
  return [
    formatSeverity(first.severity),
    `\`${escapeCell(first.auditor)}\``,
    `\`${escapeCell(first.ruleId)}\``,
    formatCodeList(first.kwcag),
    first.selector ? `\`${escapeCell(first.selector)}\`` : '-',
    `${escapeCell(first.message)}${check ? `<br>**${check}**` : ''}`,
  ].join(' | ');
}

function formatPageList(pages) {
  const hasViewports = new Set(pages.map((page) => page.viewport)).size > 1;
  const items = pages.map((page) => {
    const check = formatContrastChecks([page.contrastCheck]);
    return `${formatIssueNumberRanges(page.nos)} `
      + (hasViewports ? `[${formatViewport(page.viewport)}] ` : '')
      + (page.name ? `${escapeCell(page.name)}: ` : '')
      + escapeCell(page.url)
      + (check ? ` (${check})` : '');
  });
  return `<details><summary>${pages.length}개 화면</summary>${items.join('<br>')}</details>`;
}

function formatMarkdown(suiteResult) {
  const lines = [];
  let sectionCount = 0;
  const section = (title) => {
    sectionCount += 1;
    return `## ${sectionCount}. ${title}`;
  };
  const meta = suiteResult.meta || {};
  const summary = suiteResult.summary || {};
  const preflight = suiteResult.preflight || {};
  const pages = suiteResult.pages || [];

  lines.push('# KWCAG 2.2 웹 접근성 점검 리포트', '');
  lines.push(`- **스키마 버전**: \`${suiteResult.schemaVersion || '1.0.0'}\``);
  lines.push(`- **시작 시각**: ${meta.startedAt || '-'}`);
  lines.push(`- **종료 시각**: ${meta.finishedAt || '-'}`);
  lines.push(`- **소요 시간**: ${meta.elapsedMs ?? 0} ms`);
  if (meta.standard) {
    const stdLabel = STANDARDS[meta.standard]?.label || meta.standard;
    lines.push(`- **규격 수준**: ${stdLabel} (\`${escapeCell(meta.standard)}\`)`);
  }
  if (meta.profile) {
    const profLabel = PROFILES[meta.profile]?.label || meta.profile;
    lines.push(`- **점검 강도**: ${profLabel} (\`${escapeCell(meta.profile)}\`)`);
  }
  lines.push(`- **뷰포트**: ${(meta.viewports || []).map(formatViewport).join(', ') || '-'}`);
  lines.push(`- **점검 항목**: ${(meta.checks || []).join(', ') || '-'}`);
  lines.push(`- **실행 상태**: ${formatStatus(suiteResult.executionStatus, EXECUTION_LABELS)}`);
  lines.push(`- **평가 상태**: ${formatStatus(suiteResult.evaluationStatus, EVALUATION_LABELS)}`);
  if (suiteResult.statusReason) {
    lines.push(`- **상태 사유**: ${escapeCell(suiteResult.statusReason)}`);
  }
  lines.push('');

  lines.push(section('점검 요약'), '');
  lines.push('| 항목 | 건수 |');
  lines.push('|---|---:|');
  lines.push(`| 전체 페이지 | ${summary.pagesTotal ?? 0} |`);
  lines.push(`| 정상 점검 페이지 | ${summary.pagesOk ?? 0} |`);
  lines.push(`| 오류 페이지 | ${summary.pagesError ?? 0} |`);
  lines.push(`| 전체 이슈 | ${summary.total ?? 0} |`);
  lines.push(`| 확정 결함 (\`defect\`) | **${summary.defect ?? 0}** |`);
  lines.push(`| 수동 확인 (\`review\`) | ${summary.review ?? 0} |`);
  lines.push(`| 참고 (\`info\`) | ${summary.info ?? 0} |`);
  lines.push('');

  if (suiteResult.baselineDiff) {
    const bs = suiteResult.baselineDiff.summary || {};
    lines.push('## 기준선 비교 (Baseline Diff)', '');
    if (suiteResult.baselineDiff.baselineFile) {
      lines.push(`- **기준 리포트**: \`${escapeCell(suiteResult.baselineDiff.baselineFile)}\``);
    }
    lines.push('| 비교 항목 | 건수 |');
    lines.push('|---|---:|');
    lines.push(`| 신규 확정 결함 | **${bs.newDefects ?? 0}** |`);
    lines.push(`| 신규 수동 확인 | ${bs.newReviews ?? 0} |`);
    lines.push(`| 신규 참고 | ${bs.newInfo ?? 0} |`);
    lines.push(`| 해결된 이슈 | ${bs.resolvedTotal ?? 0} |`);
    lines.push(`| 유지된 이슈 | ${bs.unchangedTotal ?? 0} |`);
    lines.push('');

    const newDefects = (suiteResult.baselineDiff.newIssues || []).filter((i) => i.severity === 'defect');
    if (newDefects.length > 0) {
      const nameByUrl = createUrlNameLookup(pages);
      lines.push('### 신규 확정 결함 목록', '');
      lines.push('| 점검기 | 규칙 | 뷰포트 | URL | 선택자 | 내용 |');
      lines.push('|---|---|---|---|---|---|');
      for (const issue of newDefects) {
        const name = nameByUrl(issue.url);
        lines.push(
          `| \`${escapeCell(issue.auditor)}\` | \`${escapeCell(issue.ruleId)}\` | \`${escapeCell(issue.viewport)}\` | ${name ? `${escapeCell(name)}: ` : ''}${escapeCell(issue.url || '-')} | ${issue.selector ? `\`${escapeCell(issue.selector)}\`` : '-'} | ${escapeCell(issue.message)} |`
        );
      }
      lines.push('');
    }
  }

  const preflightEntries = Object.entries(preflight).filter(([, state]) => !state.ok);
  if (preflightEntries.length > 0) {
    lines.push(section('사전 점검 안내'), '');
    lines.push('| 점검기 | 상태 | 사유 |');
    lines.push('|---|---|---|');
    for (const [id, state] of preflightEntries) {
      const stLabel = PREFLIGHT_STATUS_LABELS[state.status] || state.status;
      lines.push(`| \`${escapeCell(id)}\` | ${escapeCell(stLabel)} | ${escapeCell(state.reason)} |`);
    }
    lines.push('');
  }

  const byAuditor = Object.entries(summary.byAuditor || {});
  if (byAuditor.length > 0) {
    lines.push(section('점검기별 집계'), '');
    lines.push('| 점검기 | 확정 결함 | 수동 확인 | 참고 | 합계 |');
    lines.push('|---|---:|---:|---:|---:|');
    for (const [id, counts] of byAuditor) {
      lines.push(`| \`${escapeCell(id)}\` | ${counts.defect} | ${counts.review} | ${counts.info} | ${counts.total} |`);
    }
    lines.push('');
  }

  const byKwcag = Object.entries(summary.byKwcag || {});
  if (byKwcag.length > 0) {
    lines.push(section('KWCAG 2.2 항목별 집계'), '');
    lines.push('| KWCAG 항목 | 확정 결함 | 수동 확인 | 참고 | 합계 |');
    lines.push('|---|---:|---:|---:|---:|');
    for (const [code, counts] of byKwcag) {
      lines.push(`| \`${escapeCell(code)}\` | ${counts.defect} | ${counts.review} | ${counts.info} | ${counts.total} |`);
    }
    lines.push('');
  }

  const numbered = collectNumberedIssues(suiteResult);
  const suiteItems = numbered.filter((item) => item.scope === 'suite');
  const pageGroups = groupRepeatedIssues(numbered.filter((item) => item.scope === 'page'));
  const repeatedGroups = pageGroups.filter((group) => group.pages.length > 1);

  if (suiteItems.length > 0) {
    lines.push(section('전체 페이지 교차 이슈'), '');
    lines.push('| 번호 | 심각도 | 점검기 | 규칙 | KWCAG | 내용 |');
    lines.push('|---:|---|---|---|---|---|');
    for (const issue of suiteItems) {
      lines.push(
        `| #${issue.no} | ${formatSeverity(issue.severity)} | \`${escapeCell(issue.auditor)}\` | \`${escapeCell(issue.ruleId)}\` | ${formatCodeList(issue.kwcag)} | ${escapeCell(issue.message)} |`
      );
    }
    lines.push('');
  }

  if (repeatedGroups.length > 0) {
    lines.push(section('여러 화면에서 반복된 이슈'), '');
    lines.push('규칙·선택자·내용이 같은 이슈를 한 줄로 묶었습니다. 건수 집계는 묶기 전 기준입니다.', '');
    lines.push('| 건수 | 심각도 | 점검기 | 규칙 | KWCAG | 선택자 | 내용 | 화면 |');
    lines.push('|---:|---|---|---|---|---|---|---|');
    for (const group of repeatedGroups) {
      lines.push(`| ${group.items.length} | ${formatIssueCells(group)} | ${formatPageList(group.pages)} |`);
    }
    lines.push('');
  }

  lines.push(section('페이지별 상세 결과'), '');
  if (pages.length === 0) {
    lines.push('_점검된 페이지가 없습니다._', '');
  }
  pages.forEach((page, pageIndex) => {
    const name = pageNameOf(page);
    lines.push(`### [${formatViewport(page.viewport)}] ${name ? `${escapeCell(name)}: ` : ''}${page.url}`, '');
    lines.push(
      `- **상태**: ${page.status === 'ok' ? '정상' : '오류'} | **HTTP**: ${page.httpStatus ?? '-'} | **제목**: ${escapeCell(page.title || '-')} | **소요 시간**: ${page.elapsedMs ?? 0} ms`
    );
    if (page.error) {
      lines.push(`- **오류**: ${escapeCell(page.error)}`);
    }
    if (page.skippedAuditors && page.skippedAuditors.length > 0) {
      const skippedText = page.skippedAuditors
        .map((item) => `\`${item.auditor}\` (${formatSkipReason(item.reason)})`)
        .join(', ');
      lines.push(`- **건너뛴 점검기**: ${skippedText}`);
    }
    const repeatedNos = repeatedGroups
      .flatMap((group) => group.pages.filter((p) => p.pageIndex === pageIndex).flatMap((p) => p.nos));
    if (repeatedNos.length > 0) {
      lines.push(`- **반복 이슈**: ${formatIssueNumberRanges(repeatedNos)} (위의 "여러 화면에서 반복된 이슈" 표 참고)`);
    }
    lines.push('');

    const ownGroups = pageGroups.filter((group) => group.pages.length === 1 && group.first.pageIndex === pageIndex);
    if (ownGroups.length > 0) {
      lines.push('| 번호 | 심각도 | 점검기 | 규칙 | KWCAG | 선택자 | 내용 |');
      lines.push('|---:|---|---|---|---|---|---|');
      for (const group of ownGroups) {
        lines.push(`| ${formatIssueNumberRanges(group.pages[0].nos)} | ${formatIssueCells(group)} |`);
      }
      lines.push('');
    } else if (page.status === 'ok' && repeatedNos.length === 0) {
      lines.push('_이 페이지에서 검출된 이슈가 없습니다._', '');
    }
  });

  return `${lines.join('\n').trimEnd()}\n`;
}

function writeMarkdownReport(suiteResult, filePath) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, formatMarkdown(suiteResult), 'utf8');
  return resolved;
}

module.exports = {
  formatMarkdown,
  writeMarkdownReport,
};
