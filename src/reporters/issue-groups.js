'use strict';

// The functions marked [client] are also embedded in the HTML report, so they must be self-contained.

/** [client] Merges repeated issues for display only; the JSON issue list and counts stay as they are. */
function groupRepeatedIssues(issues) {
  const groups = new Map();
  issues.forEach((item) => {
    const key = JSON.stringify([item.scope, item.auditor, item.ruleId, item.severity, item.selector, item.message]);
    if (!groups.has(key)) groups.set(key, { first: item, items: [], pages: [] });
    const group = groups.get(key);
    group.items.push(item);
    let page = group.pages.find((p) => p.pageIndex === item.pageIndex);
    if (!page) {
      page = {
        pageIndex: item.pageIndex,
        name: item.pageName,
        url: item.url,
        viewport: item.viewport,
        contrastCheck: item.contrastCheck,
        nos: [],
      };
      group.pages.push(page);
    }
    page.nos.push(item.no);
  });
  return Array.from(groups.values());
}

/** [client] Describes the pixel measurement of texts that axe could not judge. */
function formatContrastChecks(checks) {
  const measured = checks.filter(Boolean);
  if (measured.length === 0) return '';
  const sum = (key) => measured.reduce((total, check) => total + check[key], 0);
  const texts = sum('measuredTexts');
  const passed = sum('passed');
  const failed = sum('failed');
  const review = sum('review');
  const unmeasured = sum('unmeasured');
  const missing = checks.length - measured.length;

  let result = '측정한 글자 없음';
  if (texts > 0 && passed === texts) result = '글자 ' + texts + '개 측정, 모두 기준 통과';
  else if (texts > 0) {
    result = '글자 ' + texts + '개 측정, 통과 ' + passed + '개'
      + (failed > 0 ? ' · 미달 ' + failed + '개' : '')
      + (review > 0 ? ' · 판정 불가 ' + review + '개' : '');
  }
  return '픽셀 실측: ' + result
    + (unmeasured > 0 ? ' (측정하지 못한 대상 ' + unmeasured + '개)' : '')
    + (missing > 0 ? ' (실측하지 않은 화면 ' + missing + '개)' : '');
}

function pageNameOf(page) {
  return page.scenario?.name || page.name || '';
}

/** Names pages by URL, leaving out URLs that are audited under several names. */
function createUrlNameLookup(pages = []) {
  const names = new Map();
  for (const page of pages) {
    const name = pageNameOf(page);
    names.set(page.url, names.has(page.url) && names.get(page.url) !== name ? '' : name);
  }
  return (url) => names.get(url) || '';
}

function contrastCheckFor(issue, page) {
  // Issues found by expanding a tab appear after the contrast measurement.
  if (issue.auditor !== 'axe' || issue.ruleId !== 'color-contrast' || issue.evidence?.tab) return null;
  if (!Array.isArray(issue.evidence?.targets)) return null;
  return page.auditorMeta?.contrast?.axeTargets || null;
}

/** Flattens a suite into numbered issues (#1..#N), page issues first. */
function collectNumberedIssues(suiteResult) {
  const out = [];
  const pages = suiteResult.pages || [];
  const nameByUrl = createUrlNameLookup(pages);
  const push = (issue, extra) => out.push({
    no: out.length + 1,
    ...extra,
    severity: issue.severity,
    auditor: issue.auditor,
    ruleId: issue.ruleId,
    kwcag: issue.kwcag || [],
    wcag: issue.wcag || [],
    selector: issue.selector || '',
    message: issue.message || '',
    evidence: issue.evidence || null,
  });

  pages.forEach((page, pageIndex) => {
    for (const issue of page.issues || []) {
      push(issue, {
        scope: 'page',
        pageIndex,
        pageName: pageNameOf(page),
        url: issue.url || page.url,
        viewport: issue.viewport || page.viewport,
        contrastCheck: contrastCheckFor(issue, page),
      });
    }
  });
  for (const issue of suiteResult.suiteIssues || []) {
    push(issue, {
      scope: 'suite',
      pageIndex: -1,
      pageName: nameByUrl(issue.url),
      url: issue.url || '(전체 교차)',
      viewport: issue.viewport || 'all',
      contrastCheck: null,
    });
  }
  return out;
}

function buildClientGroupHelpersScript() {
  return [groupRepeatedIssues.toString(), formatContrastChecks.toString()].join('\n\n');
}

module.exports = {
  buildClientGroupHelpersScript,
  collectNumberedIssues,
  createUrlNameLookup,
  formatContrastChecks,
  groupRepeatedIssues,
  pageNameOf,
};
