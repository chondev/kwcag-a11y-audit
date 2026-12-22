'use strict';

module.exports = {
  baseUrl: process.env.A11Y_BASE_URL || 'http://localhost:3000',
  urls: [
    './urls.example.txt',
    // SPA 상태 화면 점검 예시 (URL별 사전/사후 훅):
    // {
    //   url: '/app/index.html#/viewer',
    //   name: '안내 모달 닫힘 상태',
    //   async beforeAudit(page) {
    //     const closeBtn = page.locator('button:has-text("안내 닫기")');
    //     if (await closeBtn.isVisible()) await closeBtn.click();
    //   },
    // },
  ],
  // 모든 페이지 공통 사전/사후 훅 (선택)
  // async beforeAudit(page, { url, viewport }) { ... },
  // async afterAudit(page, { url, viewport }) { ... },
  // sitemap: { url: 'http://localhost:3000/sitemap.xml', include: [], exclude: [], maxUrls: 50 },
  // plugins: ['./plugins/custom-auditor.js'],
  outputDir: './a11y-results',
  standard: 'kwcag22', // 'kwcag22' | 'wcag21a' | 'wcag22aa' | 'strict'
  profile: 'standard', // 'quick' | 'standard' | 'thorough'
  viewports: {
    desktop: { width: 1400, height: 900 },
    mobile: { device: 'iPhone 12' },
  },
  checks: [
    'axe',
    'heading-title',
    'target-size',
    'markup',
    'kwcag-dom',
    'keyboard-focus',
    // 'contrast',
  ],
  options: {
    expandTabs: false,
    withContrast: false,
    includeStates: false,
    failOn: 'defect',
    failOnNewOnly: true,
    // baseline: './a11y-results/baseline.json',
    timeoutMs: 30000,
    readOnlyGuard: 'strict',
    allowPostUrlPatterns: [],
    formats: ['json', 'markdown', 'html'],
  },
  auth: {
    type: 'none', // 'none' | 'storageState' | 'custom'
    // storageStatePath: './.auth/state.json',
    // async login(page, context) { ... },
    // isLoggedOut(url, html) { return /\/login/i.test(url); },
  },
  // Multi-step pages. Runs only with: kwcag-audit --config <this file> --scenario apply
  scenarios: [
    {
      id: 'apply',
      name: '신청서 작성',
      allowedHosts: [], // Exact host names; localhost is always allowed.
      viewports: ['desktop'],
      steps: [
        { request: { method: 'POST', url: '/verify', data: { name: { env: 'A11Y_USER_NAME' } } } },
        { goto: '/apply' },
        { audit: 'select', name: '1단계 선택', expect: { selector: '#apply-list' } },
        { check: '#agree' },
        { click: '#next', allow: [{ method: 'POST', path: '/apply/form', max: 1 }] },
        { audit: 'form', name: '2단계 작성', expect: { selector: '#apply-form' } },
      ],
    },
  ],
  rules: {
    mobileTargetMinPx: 24,
    desktopTargetDiagonalMinPx: 22.68,
    skipNavWidths: [1440, 1280, 768, 390],
    externalTargetRules: [],
    modifyUrlPatterns: [/modify/i, /\/edit(?![a-z])/i],
    ignoreQueryParams: ['page', 'pageIndex', 'searchKeyword'],
    axeExclusions: [],
    headingExceptions: [],
  },
};
