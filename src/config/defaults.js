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
  modifyUrlPatterns: [/modify|edit/i],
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
  DEFAULT_VIEWPORTS,
  DEFAULT_CHECKS,
  DEFAULT_OPTIONS,
  DEFAULT_AUTH,
  DEFAULT_RULES,
  createDefaultConfig,
};
