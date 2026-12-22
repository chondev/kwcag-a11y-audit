'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { FAIL_ON_LEVELS } = require('./schema');

function normalizeUrlPath(rawUrl, ignoreOrigin = true) {
  if (!rawUrl) return '';
  if (!ignoreOrigin) return String(rawUrl).trim();
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.pathname}${parsed.search}`;
  } catch (_) {
    return String(rawUrl).trim();
  }
}

function normalizeMessageForFingerprint(message) {
  return String(message || '')
    .replace(/\s+/g, ' ')
    .trim();
}

// "line:12:5" shifts whenever unrelated markup is added above, so use the source extract instead.
function stableSelector(issue) {
  const selector = issue.selector || '';
  if (!/^line:\d+(:\d+)?$/.test(selector)) return selector;
  return normalizeMessageForFingerprint(issue.evidence?.extract);
}

function issueFingerprint(issue, { ignoreOrigin = true } = {}) {
  const parts = [
    issue.viewport || 'all',
    normalizeUrlPath(issue.url, ignoreOrigin),
    issue.auditor || '',
    issue.ruleId || '',
    stableSelector(issue),
    normalizeMessageForFingerprint(issue.message),
  ];
  // Several scenario steps can share one URL. Other results keep the original fingerprint.
  if (issue.scenario) parts.push(`${issue.scenario.id}/${issue.scenario.step}`);
  return parts.join('|');
}

function extractIssuesFromSuite(suiteResult) {
  if (!suiteResult || typeof suiteResult !== 'object') return [];
  const list = [];
  for (const page of suiteResult.pages || []) {
    for (const issue of page.issues || []) {
      list.push({
        viewport: page.viewport,
        url: page.url,
        ...(page.scenario ? { scenario: page.scenario } : {}),
        ...issue,
      });
    }
  }
  for (const issue of suiteResult.suiteIssues || []) {
    list.push({
      viewport: 'all',
      ...issue,
    });
  }
  return list;
}

function loadBaselineFile(filePath, cwd = process.cwd()) {
  const resolved = path.resolve(cwd, filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Baseline JSON file not found: ${resolved}`);
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  return { baseline: parsed, baselineFile: resolved };
}

function compareWithBaseline(currentSuite, baselineSuite, options = {}) {
  const ignoreOrigin = options.ignoreOrigin !== false;
  const baselineFile = options.baselineFile || null;

  const currentIssues = extractIssuesFromSuite(currentSuite);
  const baselineIssues = extractIssuesFromSuite(baselineSuite);

  // Use multiset counts so duplicate fingerprints on the same page are tracked accurately
  const baseCounts = new Map();
  for (const issue of baselineIssues) {
    const fp = issueFingerprint(issue, { ignoreOrigin });
    baseCounts.set(fp, (baseCounts.get(fp) || 0) + 1);
  }

  const remainingBase = new Map(baseCounts);
  const newIssues = [];
  let unchangedCount = 0;

  for (const issue of currentIssues) {
    const fp = issueFingerprint(issue, { ignoreOrigin });
    const count = remainingBase.get(fp) || 0;
    if (count > 0) {
      remainingBase.set(fp, count - 1);
      unchangedCount += 1;
    } else {
      newIssues.push(issue);
    }
  }

  const curCounts = new Map();
  for (const issue of currentIssues) {
    const fp = issueFingerprint(issue, { ignoreOrigin });
    curCounts.set(fp, (curCounts.get(fp) || 0) + 1);
  }

  const remainingCur = new Map(curCounts);
  const resolvedIssues = [];
  for (const issue of baselineIssues) {
    const fp = issueFingerprint(issue, { ignoreOrigin });
    const count = remainingCur.get(fp) || 0;
    if (count > 0) {
      remainingCur.set(fp, count - 1);
    } else {
      resolvedIssues.push(issue);
    }
  }

  const countSev = (arr, sev) => arr.filter((i) => i.severity === sev).length;

  return {
    baselineFile,
    summary: {
      newTotal: newIssues.length,
      newDefects: countSev(newIssues, 'defect'),
      newReviews: countSev(newIssues, 'review'),
      newInfo: countSev(newIssues, 'info'),
      resolvedTotal: resolvedIssues.length,
      resolvedDefects: countSev(resolvedIssues, 'defect'),
      resolvedReviews: countSev(resolvedIssues, 'review'),
      resolvedInfo: countSev(resolvedIssues, 'info'),
      unchangedTotal: unchangedCount,
    },
    newIssues,
    resolvedIssues,
  };
}

function shouldFailOnDiff(diff, failOn = 'defect') {
  if (!FAIL_ON_LEVELS.includes(failOn)) {
    throw new Error(`Invalid failOn value: "${failOn}". Allowed: ${FAIL_ON_LEVELS.join(', ')}`);
  }
  if (failOn === 'none') return false;
  const s = diff?.summary || {};
  if (failOn === 'defect') {
    return (s.newDefects || 0) > 0;
  }
  if (failOn === 'review') {
    return (s.newDefects || 0) + (s.newReviews || 0) > 0;
  }
  return false;
}

module.exports = {
  issueFingerprint,
  extractIssuesFromSuite,
  loadBaselineFile,
  compareWithBaseline,
  shouldFailOnDiff,
};
