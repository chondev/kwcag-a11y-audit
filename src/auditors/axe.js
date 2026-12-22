'use strict';

const AxeBuilder = require('@axe-core/playwright').default;
const axeCore = require('axe-core');

let axeKoRules = {};
try {
  axeKoRules = require('axe-core/locales/ko.json').rules || {};
} catch (_) {
  axeKoRules = {};
}

function localizedHelp(ruleId, fallbackHelp) {
  return axeKoRules[ruleId]?.help || fallbackHelp;
}

const DEFAULT_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const WCAG_TO_KWCAG = Object.freeze({
  '1.1.1': ['1-1'],
  '1.2.1': ['2-1'],
  '1.2.2': ['2-1'],
  '1.3.1': ['3-1'],
  '1.3.2': ['4-1'],
  '1.3.3': ['5-1'],
  '1.4.1': ['6-1'],
  '1.4.2': ['7-1'],
  '1.4.3': ['8-1'],
  '2.1.1': ['10-1'],
  '2.1.2': ['11-1'],
  '2.2.1': ['14-1'],
  '2.2.2': ['15-1'],
  '2.4.1': ['17-2'],
  '2.4.2': ['18-2'],
  '2.4.3': ['11-1'],
  '2.4.4': ['19-1'],
  '2.4.6': ['18-1'],
  '2.4.7': ['11-2'],
  '2.5.3': ['23-1'],
  '3.1.1': ['25-1'],
  '3.2.2': ['26-1'],
  '3.3.1': ['28-1'],
  '3.3.2': ['29-1'],
  '4.1.1': ['32-1'],
  '4.1.2': ['33-1'],
});

function sanitizeHtmlSnippet(html) {
  if (!html) return '';
  return String(html)
    .replace(/(type=["']password["'])/gi, '$1 [REDACTED]')
    .replace(/value=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, 'value="***"')
    .replace(/([0-9]{6}[-–—][0-9]{7})/g, '******-*******')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
}

function extractWcagCodes(tags = []) {
  const codes = [];
  for (const tag of tags) {
    const m = /^wcag(\d)(\d)(\d+)$/.exec(String(tag));
    if (!m) continue;
    const code = `${m[1]}.${m[2]}.${m[3]}`;
    if (!codes.includes(code)) codes.push(code);
  }
  return codes;
}

function mapWcagToKwcag(wcagCodes = []) {
  const out = [];
  for (const wcag of wcagCodes) {
    const mapped = WCAG_TO_KWCAG[wcag] || [];
    for (const code of mapped) {
      if (!out.includes(code)) out.push(code);
    }
  }
  return out;
}

function partitionExclusions(axeExclusions = []) {
  const disabledRules = [];
  const excludedSelectors = [];

  for (const item of axeExclusions) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (/^[#.\[]|[\s>~+:]/.test(trimmed)) {
        excludedSelectors.push(trimmed);
      } else {
        disabledRules.push(trimmed);
      }
    } else if (item && typeof item === 'object') {
      if (item.rule) disabledRules.push(String(item.rule).trim());
      if (item.selector) excludedSelectors.push(String(item.selector).trim());
    }
  }

  return {
    disabledRules: [...new Set(disabledRules)],
    excludedSelectors: [...new Set(excludedSelectors)],
  };
}

function toStandardIssues(results, { viewport = 'desktop', url = null } = {}) {
  const issues = [];

  for (const v of results.violations || []) {
    const wcag = extractWcagCodes(v.tags);
    const kwcag = mapWcagToKwcag(wcag);
    const isBestPractice = (v.tags || []).includes('best-practice');
    const nodes = Array.isArray(v.nodes) && v.nodes.length > 0 ? v.nodes : [{ target: [] }];

    for (const node of nodes) {
      const selector = Array.isArray(node.target) ? node.target.join(' > ') : null;
      issues.push({
        auditor: 'axe',
        ruleId: v.id,
        kwcag,
        wcag,
        severity: isBestPractice ? 'review' : 'defect',
        viewport,
        url,
        selector,
        message: `${isBestPractice ? '모범 사례 권고: ' : ''}${localizedHelp(v.id, v.help)} (${v.id})`,
        evidence: {
          impact: v.impact || null,
          helpUrl: v.helpUrl || null,
          failureSummary: node.failureSummary || null,
          snippet: sanitizeHtmlSnippet(node.html),
        },
      });
    }
  }

  for (const inc of results.incomplete || []) {
    const wcag = extractWcagCodes(inc.tags);
    const kwcag = mapWcagToKwcag(wcag);
    const targets = (inc.nodes || []).map((n) => (Array.isArray(n.target) ? n.target.join(' > ') : '')).filter(Boolean);

    issues.push({
      auditor: 'axe',
      ruleId: inc.id,
      kwcag,
      wcag,
      severity: 'review',
      viewport,
      url,
      selector: targets[0] || null,
      message: `수동 확인 필요: ${localizedHelp(inc.id, inc.help)} (${inc.id}, 대상 ${targets.length}건)`,
      evidence: {
        impact: inc.impact || null,
        helpUrl: inc.helpUrl || null,
        nodeCount: (inc.nodes || []).length,
        targets: targets.slice(0, 20),
      },
    });
  }

  return issues;
}

const auditor = {
  id: 'axe',
  order: 20,
  supportedViewports: ['desktop', 'mobile'],
  mutatesPage: false,
  dependsOn: [],
  async auditPage({ page, url, viewport, config }) {
    const rules = config?.rules || {};
    const tags = Array.isArray(rules.axeTags) && rules.axeTags.length > 0
      ? rules.axeTags
      : DEFAULT_AXE_TAGS;
    const { disabledRules, excludedSelectors } = partitionExclusions(rules.axeExclusions || []);

    let builder = new AxeBuilder({ page }).withTags(tags);
    if (disabledRules.length > 0) {
      builder = builder.disableRules(disabledRules);
    }
    for (const selector of excludedSelectors) {
      builder = builder.exclude(selector);
    }

    const results = await builder.analyze();
    const issues = toStandardIssues(results, { viewport, url });

    const incomplete = (results.incomplete || []).map((inc) => ({
      id: inc.id,
      impact: inc.impact,
      help: inc.help,
      nodeCount: (inc.nodes || []).length,
      targets: (inc.nodes || []).map((n) => (Array.isArray(n.target) ? n.target.join(' > ') : '')),
    }));

    return {
      issues,
      data: {
        axeVersion: axeCore.version,
        violationCount: (results.violations || []).length,
        incompleteCount: incomplete.length,
        incomplete,
      },
      meta: {
        axeVersion: axeCore.version,
        violationCount: (results.violations || []).length,
        incompleteCount: incomplete.length,
      },
    };
  },
};

module.exports = {
  auditor,
  sanitizeHtmlSnippet,
  extractWcagCodes,
  mapWcagToKwcag,
  partitionExclusions,
  toStandardIssues,
};
