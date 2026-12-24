'use strict';

const SCHEMA_VERSION = '1.0.0';
const SEVERITIES = Object.freeze(['defect', 'review', 'info']);
const SEVERITY_SET = new Set(SEVERITIES);
const FAIL_ON_LEVELS = Object.freeze(['defect', 'review', 'none']);

function normalizeCodeArray(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .map((item) => String(item).trim())
    .filter((item) => item.length > 0);
}

function createIssue(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Issue must be an object.');
  }
  const auditor = String(raw.auditor || '').trim();
  const ruleId = String(raw.ruleId || '').trim();
  const message = String(raw.message || '').trim();
  const severity = String(raw.severity || '').trim().toLowerCase();

  if (!auditor) throw new Error('Issue requires a non-empty "auditor" field.');
  if (!ruleId) throw new Error('Issue requires a non-empty "ruleId" field.');
  if (!message) throw new Error('Issue requires a non-empty "message" field.');
  if (!SEVERITY_SET.has(severity)) {
    throw new Error(`Invalid issue severity: "${raw.severity}". Allowed: ${SEVERITIES.join(', ')}`);
  }

  const viewport = raw.viewport ? String(raw.viewport).trim() : 'all';

  return {
    auditor,
    ruleId,
    kwcag: normalizeCodeArray(raw.kwcag),
    wcag: normalizeCodeArray(raw.wcag),
    severity,
    viewport,
    url: raw.url != null ? String(raw.url) : null,
    selector: raw.selector != null && String(raw.selector).trim() !== '' ? String(raw.selector) : null,
    message,
    evidence: raw.evidence && typeof raw.evidence === 'object' ? raw.evidence : null,
  };
}

function summarizeIssues(issues = []) {
  const counts = {
    total: 0,
    defect: 0,
    review: 0,
    info: 0,
    byAuditor: {},
    byKwcag: {},
    byRule: {},
  };

  for (const issue of issues) {
    counts.total += 1;
    counts[issue.severity] = (counts[issue.severity] || 0) + 1;

    if (!counts.byAuditor[issue.auditor]) {
      counts.byAuditor[issue.auditor] = { total: 0, defect: 0, review: 0, info: 0 };
    }
    counts.byAuditor[issue.auditor].total += 1;
    counts.byAuditor[issue.auditor][issue.severity] += 1;

    const ruleKey = `${issue.auditor}:${issue.ruleId}`;
    if (!counts.byRule[ruleKey]) {
      counts.byRule[ruleKey] = {
        auditor: issue.auditor,
        ruleId: issue.ruleId,
        severity: issue.severity,
        count: 0,
      };
    }
    counts.byRule[ruleKey].count += 1;

    for (const code of issue.kwcag || []) {
      if (!counts.byKwcag[code]) {
        counts.byKwcag[code] = { total: 0, defect: 0, review: 0, info: 0 };
      }
      counts.byKwcag[code].total += 1;
      counts.byKwcag[code][issue.severity] += 1;
    }
  }

  return counts;
}

function createPageResult({
  url,
  viewport = 'desktop',
  phase = 'main',
  title = null,
  httpStatus = null,
  issues = [],
  auditorMeta = {},
  skippedAuditors = [],
  error = null,
  elapsedMs = 0,
  scenario = null,
  name = null,
}) {
  const normalizedIssues = issues.map((issue) =>
    createIssue({
      viewport,
      url,
      ...issue,
    })
  );

  const issueCounts = {
    total: normalizedIssues.length,
    defect: normalizedIssues.filter((i) => i.severity === 'defect').length,
    review: normalizedIssues.filter((i) => i.severity === 'review').length,
    info: normalizedIssues.filter((i) => i.severity === 'info').length,
  };

  const auditorEntries = Object.entries(auditorMeta || {}).filter(([key]) => !key.startsWith('_'));
  const okAuditors = auditorEntries.filter(([, meta]) => meta && meta.status === 'ok');
  const failedAuditors = auditorEntries.filter(([, meta]) => meta && meta.status === 'error');
  const incompleteAuditors = okAuditors.filter(([, meta]) => (meta.incomplete || []).length > 0);
  const nonViewportSkipped = (skippedAuditors || []).filter(
    (s) => !String(s?.reason || '').startsWith('viewport-not-supported:')
  );

  let derivedStatus = error ? 'error' : 'ok';
  let derivedError = error ? String(error) : null;

  if (!error) {
    const problems = [];
    if (failedAuditors.length > 0) {
      const details = failedAuditors
        .map(([id, meta]) => `${id}: ${meta.error || 'execution error'}`)
        .join('; ');
      problems.push(`Auditor execution error (${details})`);
    }
    if (incompleteAuditors.length > 0) {
      const details = incompleteAuditors
        .map(([id, meta]) => `${id}: ${meta.incomplete.join(', ')}`)
        .join('; ');
      problems.push(`Incomplete audit (${details})`);
    }
    if (nonViewportSkipped.length > 0) {
      const details = nonViewportSkipped
        .map((s) => `${s.auditor} (${s.reason || 'skipped'})`)
        .join('; ');
      problems.push(`Skipped auditor(s): ${details}`);
    }

    if (problems.length > 0) {
      derivedStatus = okAuditors.length === 0 ? 'error' : 'partial';
      derivedError = okAuditors.length === 0 && failedAuditors.length === 0
        ? `No requested auditors ran: ${nonViewportSkipped.map((s) => `${s.auditor} (${s.reason || 'skipped'})`).join('; ')}`
        : problems.join(' | ');
    } else if (okAuditors.length === 0 && (skippedAuditors || []).length > 0) {
      const details = skippedAuditors
        .map((s) => `${s.auditor} (${s.reason || 'skipped'})`)
        .join('; ');
      derivedStatus = 'error';
      derivedError = `No requested auditors ran on viewport "${viewport}": ${details}`;
    }
  }

  return {
    url: String(url),
    viewport: String(viewport),
    phase,
    ...(scenario ? { scenario } : {}),
    ...(name ? { name: String(name) } : {}),
    title: title != null ? String(title) : null,
    httpStatus: typeof httpStatus === 'number' ? httpStatus : null,
    status: derivedStatus,
    error: derivedError,
    elapsedMs: Math.max(0, Math.round(elapsedMs)),
    counts: issueCounts,
    issues: normalizedIssues,
    auditorMeta,
    skippedAuditors,
  };
}

function computeEvaluationStatus(pages, summary) {
  const evaluatedPages = pages.filter((p) => p.status === 'ok' || p.status === 'partial');
  if (evaluatedPages.length === 0) return 'NO_RESULTS';
  if (summary.defect > 0 && summary.review > 0) return 'ISSUES_AND_MANUAL_REVIEW';
  if (summary.defect > 0) return 'ISSUES_FOUND';
  if (summary.review > 0) return 'MANUAL_REVIEW_REQUIRED';
  return 'NO_ISSUES';
}

function computeExecutionStatus(pages, explicitStatus = null) {
  if (explicitStatus) return explicitStatus;
  if (pages.length === 0) return 'EMPTY';
  const failed = pages.filter((p) => p.status === 'error').length;
  const partial = pages.filter((p) => p.status === 'partial').length;
  if (failed === pages.length) return 'FAILED';
  if (failed > 0 || partial > 0) return 'PARTIAL';
  return 'COMPLETED';
}

function createSuiteResult({
  meta = {},
  pages = [],
  suiteIssues = [],
  preflight = {},
  executionStatus = null,
  statusReason = null,
}) {
  const normalizedSuiteIssues = suiteIssues.map((issue) => createIssue(issue));
  const allIssues = [
    ...pages.flatMap((p) => p.issues || []),
    ...normalizedSuiteIssues,
  ];
  const issueSummary = summarizeIssues(allIssues);
  const okPages = pages.filter((p) => p.status === 'ok').length;
  const errorPages = pages.length - okPages;

  return {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      startedAt: meta.startedAt || new Date().toISOString(),
      finishedAt: meta.finishedAt || new Date().toISOString(),
      elapsedMs: typeof meta.elapsedMs === 'number' ? Math.max(0, Math.round(meta.elapsedMs)) : 0,
      toolVersion: meta.toolVersion || '0.1.0',
      ...(meta.standard ? { standard: String(meta.standard) } : {}),
      ...(meta.profile ? { profile: String(meta.profile) } : {}),
      viewports: meta.viewports || [],
      checks: meta.checks || [],
      recoveries: meta.recoveries || 0,
    },
    preflight,
    executionStatus: computeExecutionStatus(pages, executionStatus),
    evaluationStatus: computeEvaluationStatus(pages, issueSummary),
    statusReason: statusReason ? String(statusReason) : null,
    summary: {
      pagesTotal: pages.length,
      pagesOk: okPages,
      pagesError: errorPages,
      ...issueSummary,
    },
    pages,
    suiteIssues: normalizedSuiteIssues,
  };
}

function shouldFail(suiteResult, failOn = 'defect') {
  if (!FAIL_ON_LEVELS.includes(failOn)) {
    throw new Error(`Invalid failOn value: "${failOn}". Allowed: ${FAIL_ON_LEVELS.join(', ')}`);
  }
  if (failOn === 'none') return false;
  const summary = suiteResult?.summary || {};
  if (failOn === 'defect') {
    return (summary.defect || 0) > 0;
  }
  if (failOn === 'review') {
    return (summary.defect || 0) + (summary.review || 0) > 0;
  }
  return false;
}

module.exports = {
  SCHEMA_VERSION,
  SEVERITIES,
  FAIL_ON_LEVELS,
  createIssue,
  createPageResult,
  createSuiteResult,
  summarizeIssues,
  computeEvaluationStatus,
  computeExecutionStatus,
  shouldFail,
};
