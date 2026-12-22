'use strict';

const DEFAULT_VIEWPORTS = Object.freeze({
  desktop: Object.freeze({ width: 1400, height: 900 }),
  mobile: Object.freeze({ device: 'iPhone 12' }),
});

const DEFAULT_CHECKS = Object.freeze([
  'axe',
  'heading-title',
  'target-size',
  'markup',
  'kwcag-dom',
  'keyboard-focus',
]);

const STANDARDS = Object.freeze({
  kwcag22: Object.freeze({
    id: 'kwcag22',
    label: 'KWCAG 2.2 표준 (WCAG 2.1 AA)',
    axeTags: Object.freeze(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']),
  }),
  wcag21a: Object.freeze({
    id: 'wcag21a',
    label: '최소 기준 (WCAG 2.1 A)',
    axeTags: Object.freeze(['wcag2a', 'wcag21a']),
  }),
  wcag22aa: Object.freeze({
    id: 'wcag22aa',
    label: 'WCAG 2.2 AA 확장',
    axeTags: Object.freeze(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']),
  }),
  strict: Object.freeze({
    id: 'strict',
    label: '엄격 (WCAG 2.2 AA + Best Practice)',
    axeTags: Object.freeze(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']),
  }),
});

// Heading order and simple-table scope are KWCAG certification checks, not WCAG failures by themselves.
const WCAG_ONLY_STANDARDS = Object.freeze(['wcag21a', 'wcag22aa']);

function isWcagOnlyStandard(standard) {
  return WCAG_ONLY_STANDARDS.includes(standard);
}

const PROFILES = Object.freeze({
  quick: Object.freeze({
    id: 'quick',
    label: '빠른 점검 (핵심 3종)',
    checks: Object.freeze(['axe', 'heading-title', 'kwcag-dom']),
    options: Object.freeze({
      withContrast: false,
      includeStates: false,
      expandTabs: false,
    }),
  }),
  standard: Object.freeze({
    id: 'standard',
    label: '표준 (KWCAG 2.2 기본 6종)',
    checks: DEFAULT_CHECKS,
    options: Object.freeze({
      withContrast: false,
      includeStates: false,
      expandTabs: false,
    }),
  }),
  thorough: Object.freeze({
    id: 'thorough',
    label: '심사 대비 정밀 (7종 + 포커스 명도 + 탭 확장)',
    checks: Object.freeze([
      'axe',
      'heading-title',
      'target-size',
      'markup',
      'kwcag-dom',
      'keyboard-focus',
      'contrast',
    ]),
    options: Object.freeze({
      withContrast: true,
      includeStates: true,
      expandTabs: true,
    }),
  }),
});

const DEFAULT_OPTIONS = Object.freeze({
  expandTabs: false,
  failOn: 'defect',
  failOnNewOnly: true,
  baseline: null,
  concurrency: 1,
  timeoutMs: 30000,
  networkIdleTimeoutMs: 15000,
  readOnlyGuard: 'strict',
  allowPostUrlPatterns: [],
  formats: ['json', 'markdown'],
  maxCrashRecoveries: 5,
  withContrast: false,
  includeStates: false,
  headless: true,
});

const DEFAULT_AUTH = Object.freeze({
  type: 'none',
  storageStatePath: null,
  login: null,
  isLoggedOut: null,
});

const DEFAULT_RULES = Object.freeze({
  mobileTargetMinPx: 24,
  desktopTargetDiagonalMinPx: 22.68,
  skipNavWidths: [1440, 1280, 768, 390],
  maxTabs: 60,
  popupTriggers: [],
  externalUrlPatterns: [],
  externalTargetRules: [],
  // Match "edit" only as a word (/edit, boardEdit.do), not inside words such as "credit" or "editorial".
  modifyUrlPatterns: [/modify/i, /(?:^|[^A-Za-z])[Ee]dit(?![a-z])/, /[a-z0-9]Edit(?![a-z])/, /(?:^|[^A-Za-z])EDIT(?![A-Za-z])/],
  ignoreQueryParams: ['page', 'pageIndex', 'searchKeyword'],
  axeExclusions: [],
  headingExceptions: [],
  ajaxContainers: [],
  tabSelectors: ['[role="tab"][aria-controls]', '[role="tab"][data-page]'],
});

function createDefaultConfig() {
  return {
    baseUrl: null,
    urls: [],
    sitemap: null,
    plugins: [],
    beforeAudit: null,
    afterAudit: null,
    standard: 'kwcag22',
    profile: 'standard',
    outputDir: './a11y-results',
    viewports: {
      desktop: { ...DEFAULT_VIEWPORTS.desktop },
      mobile: { ...DEFAULT_VIEWPORTS.mobile },
    },
    checks: [...DEFAULT_CHECKS],
    options: {
      ...DEFAULT_OPTIONS,
      allowPostUrlPatterns: [...DEFAULT_OPTIONS.allowPostUrlPatterns],
      formats: [...DEFAULT_OPTIONS.formats],
    },
    auth: { ...DEFAULT_AUTH },
    rules: {
      ...DEFAULT_RULES,
      skipNavWidths: [...DEFAULT_RULES.skipNavWidths],
      popupTriggers: [...DEFAULT_RULES.popupTriggers],
      externalUrlPatterns: [...DEFAULT_RULES.externalUrlPatterns],
      externalTargetRules: [...DEFAULT_RULES.externalTargetRules],
      modifyUrlPatterns: [...DEFAULT_RULES.modifyUrlPatterns],
      ignoreQueryParams: [...DEFAULT_RULES.ignoreQueryParams],
      axeExclusions: [...DEFAULT_RULES.axeExclusions],
      headingExceptions: [...DEFAULT_RULES.headingExceptions],
      ajaxContainers: [...DEFAULT_RULES.ajaxContainers],
      tabSelectors: [...DEFAULT_RULES.tabSelectors],
    },
  };
}

module.exports = {
  isWcagOnlyStandard,
  DEFAULT_VIEWPORTS,
  DEFAULT_CHECKS,
  STANDARDS,
  PROFILES,
  DEFAULT_OPTIONS,
  DEFAULT_AUTH,
  DEFAULT_RULES,
  createDefaultConfig,
};
