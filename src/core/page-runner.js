'use strict';

const { loadConfig } = require('../config/load-config');
const { authenticate, detectLoggedOut } = require('../auth');
const {
  isBrowserCrashedError,
  launchBrowserSession,
  trackMainDocument,
  installReadOnlyGuard,
  enableFormSubmitGuard,
  disableFormSubmitGuard,
} = require('./browser');
const { createPageResult, createSuiteResult } = require('./schema');
const { runScenario } = require('./scenario-runner');
const { createRedactor } = require('./redact');
const { resolveSecrets } = require('../config/scenarios');
const { loadBaselineFile, compareWithBaseline } = require('./baseline');
const { resolveAuditors, listAuditors, supportsViewport } = require('../auditors');
const pkg = require('../../package.json');

function stripHash(url) {
  return String(url || '').split('#')[0];
}

function rememberDocument(documentCache, response, rawHtml) {
  if (!documentCache || !response) return;
  documentCache.url = stripHash(response.url());
  documentCache.response = response;
  documentCache.rawHtml = rawHtml;
}

async function navigateToUrl(page, url, options, documentCache = null) {
  const timeoutMs = options.timeoutMs || 30000;
  const networkIdleTimeoutMs = options.networkIdleTimeoutMs || 15000;

  const gotoOptions = { waitUntil: 'domcontentloaded', timeout: timeoutMs };
  let response = await page.goto(url, gotoOptions);
  let rawHtml = null;
  let reusedDocument = false;

  // Hash-only navigation keeps the current document and yields no response.
  // Reuse that document's original source so SPA state survives; reload if it is unknown.
  if (!response && /^https?:/i.test(url)) {
    if (documentCache?.response && documentCache.rawHtml !== null && documentCache.url === stripHash(url)) {
      response = documentCache.response;
      rawHtml = documentCache.rawHtml;
      reusedDocument = true;
    } else {
      await page.goto('about:blank');
      response = await page.goto(url, gotoOptions);
    }
  }

  if (response && !reusedDocument) {
    try {
      rawHtml = await response.text();
    } catch (_) {
      rawHtml = null;
    }
    rememberDocument(documentCache, response, rawHtml);
  }

  let networkIdleTimedOut = false;
  try {
    await page.waitForLoadState('networkidle', { timeout: networkIdleTimeoutMs });
  } catch (error) {
    if (error && error.name === 'TimeoutError') {
      networkIdleTimedOut = true;
    } else {
      throw error;
    }
  }

  return {
    response,
    rawHtml,
    httpStatus: response ? response.status() : null,
    networkIdleTimedOut,
  };
}

async function auditPage({
  page,
  url,
  viewport = 'desktop',
  phase = 'main',
  response = null,
  rawHtml = null,
  httpStatus = null,
  config,
  auditors = [],
  preflight = {},
  baseViewport = null,
  scenario = null,
}) {
  const started = Date.now();
  const title = await page.title().catch(() => null);
  const issues = [];
  const auditorMeta = {};
  const skippedAuditors = [];
  const previousResults = {};

  for (const auditor of auditors) {
    const preflightState = preflight[auditor.id];
    if (preflightState && !preflightState.ok) {
      skippedAuditors.push({
        auditor: auditor.id,
        reason: preflightState.reason || 'preflight-failed',
      });
      continue;
    }

    if (!supportsViewport(auditor, viewport)) {
      skippedAuditors.push({
        auditor: auditor.id,
        reason: `viewport-not-supported:${viewport}`,
      });
      continue;
    }

    const missingDep = (auditor.dependsOn || []).find((depId) => !previousResults[depId]);
    if (missingDep) {
      skippedAuditors.push({
        auditor: auditor.id,
        reason: `dependency-unavailable:${missingDep}`,
      });
      continue;
    }

    const useFormGuard = auditor.mutatesPage && config?.options?.readOnlyGuard !== 'off';
    const auditorStarted = Date.now();

    if (useFormGuard) {
      await enableFormSubmitGuard(page);
    }

    try {
      const result = await auditor.auditPage({
        page,
        url,
        viewport,
        phase,
        response,
        rawHtml,
        config,
        previousResults,
      });

      const auditorIssues = Array.isArray(result?.issues) ? result.issues : [];
      for (const item of auditorIssues) {
        issues.push({
          auditor: auditor.id,
          viewport,
          url,
          ...item,
        });
      }

      previousResults[auditor.id] = result?.data ?? {};
      auditorMeta[auditor.id] = {
        status: 'ok',
        issueCount: auditorIssues.length,
        elapsedMs: Date.now() - auditorStarted,
        ...(result?.meta || {}),
        ...(result?.incomplete?.length > 0 ? { incomplete: [...result.incomplete] } : {}),
      };
    } catch (error) {
      if (isBrowserCrashedError(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      auditorMeta[auditor.id] = {
        status: 'error',
        error: message,
        elapsedMs: Date.now() - auditorStarted,
      };
    } finally {
      if (useFormGuard) {
        await disableFormSubmitGuard(page);
      }
      if (auditor.mutatesPage && baseViewport && !page.isClosed()) {
        await page.setViewportSize(baseViewport).catch(() => {});
      }
    }
  }

  if (config?.options?.expandTabs && !page.isClosed()) {
    const tabResult = await expandTabsAndMerge({
      page,
      url,
      viewport,
      config,
      auditors: auditors.filter((a) => auditorMeta[a.id]?.status === 'ok'),
      issues,
    });
    auditorMeta._expandTabs = { addedIssues: tabResult.added };
    for (const [id, reasons] of tabResult.failures) {
      auditorMeta[id].incomplete = [...(auditorMeta[id].incomplete || []), ...reasons];
    }
  }

  const pageResult = createPageResult({
    url,
    viewport,
    phase,
    title,
    httpStatus,
    issues,
    auditorMeta,
    skippedAuditors,
    elapsedMs: Date.now() - started,
    scenario,
  });

  return {
    pageResult,
    auditorData: previousResults,
  };
}

async function expandTabsAndMerge({ page, url, viewport, config, auditors, issues }) {
  const tabSelectors = Array.isArray(config?.rules?.tabSelectors) && config.rules.tabSelectors.length > 0
    ? config.rules.tabSelectors
    : ['[role="tab"][aria-controls]', '[role="tab"][data-page]'];
  const combinedSelector = tabSelectors.join(', ');
  const recheckAuditors = auditors.filter((a) => a.id === 'kwcag-dom' || a.id === 'axe');
  const failures = new Map();
  if (recheckAuditors.length === 0) return { added: 0, failures };

  const recordFailure = (targets, label, error) => {
    if (isBrowserCrashedError(error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    for (const { id } of targets) {
      failures.set(id, [...(failures.get(id) || []), `${label}: ${message}`]);
    }
  };

  const tabs = await page.evaluate((sel) => {
    const out = [];
    document.querySelectorAll(sel).forEach((el, idx) => {
      if (el.getAttribute('aria-selected') === 'true') return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      el.dataset.kwcagTabIdx = String(idx);
      out.push({
        idx,
        label: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      });
    });
    return out.slice(0, 8);
  }, combinedSelector).catch((error) => {
    recordFailure(recheckAuditors, 'tab discovery', error);
    return [];
  });

  if (tabs.length === 0) return { added: 0, failures };

  const seenKeys = new Set(issues.map((i) => `${i.auditor}|${i.ruleId}|${i.selector || ''}|${i.message}`));
  let added = 0;

  await enableFormSubmitGuard(page);
  try {
    for (const tab of tabs) {
      try {
        await page.evaluate((i) => {
          const el = document.querySelector(`[data-kwcag-tab-idx="${i}"]`);
          if (el) el.click();
        }, tab.idx);
      } catch (error) {
        recordFailure(recheckAuditors, `tab "${tab.label}"`, error);
        continue;
      }
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(200);

      for (const aud of recheckAuditors) {
        const res = await aud.auditPage({
          page,
          url,
          viewport,
          phase: 'tab',
          response: null,
          rawHtml: null,
          config,
          previousResults: {},
        }).catch((error) => {
          recordFailure([aud], `tab "${tab.label}"`, error);
          return null;
        });

        for (const item of res?.issues || []) {
          const key = `${aud.id}|${item.ruleId}|${item.selector || ''}|${item.message}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          issues.push({
            auditor: aud.id,
            viewport,
            url,
            ...item,
            evidence: {
              ...(item.evidence || {}),
              tab: tab.label,
            },
          });
          added += 1;
        }
      }
    }
  } finally {
    await disableFormSubmitGuard(page);
  }

  return { added, failures };
}

async function runPreflights(auditors, missingCheckIds, config) {
  const preflight = {};

  for (const missingId of missingCheckIds) {
    preflight[missingId] = {
      ok: false,
      status: 'unavailable',
      reason: `Auditor "${missingId}" is not registered.`,
    };
  }

  for (const auditor of auditors) {
    if (!auditor.preflight) {
      preflight[auditor.id] = { ok: true, status: 'ready', reason: null };
      continue;
    }
    try {
      const check = await auditor.preflight(config);
      const ok = check === undefined ? true : Boolean(check.ok);
      preflight[auditor.id] = {
        ok,
        status: ok ? 'ready' : 'skipped',
        reason: check?.reason || (ok ? null : 'Preflight check failed.'),
        ...(check?.meta ? { meta: check.meta } : {}),
      };
    } catch (error) {
      preflight[auditor.id] = {
        ok: false,
        status: 'skipped',
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  return preflight;
}

async function runViewport({
  viewportName,
  viewportConfig,
  config,
  auditors,
  preflight,
  onProgress,
}) {
  const pages = [];
  const auditorDataByPage = [];
  let recoveries = 0;
  const maxRecoveries = config.options.maxCrashRecoveries ?? 5;

  let session = null;
  let guard = null;
  let authState = { attempted: false, succeeded: null, error: null };
  let documentCache = {};
  let sessionUsesStoredAuth = false;

  // Pre-login pages must be audited before any authentication takes place.
  const entries = [
    ...config.urls.filter((entry) => entry.phase === 'pre-login'),
    ...config.urls.filter((entry) => entry.phase !== 'pre-login'),
  ];
  const needsStoredAuth = (phase) => config.auth.type === 'storageState' && phase !== 'pre-login';

  const startSession = async (phase) => {
    sessionUsesStoredAuth = needsStoredAuth(phase);
    documentCache = {};
    session = await launchBrowserSession({
      viewportConfig,
      auth: config.auth.type === 'storageState' && !sessionUsesStoredAuth ? { type: 'none' } : config.auth,
      headless: config.options.headless !== false,
    });
  };

  const ensureAuthAndGuard = async (phase) => {
    if (phase !== 'pre-login' && !authState.attempted && config.auth.type !== 'none' && !config.auth.skipLogin) {
      if (guard) {
        await guard.disable();
        guard = null;
      }
      authState = await authenticate({
        auth: config.auth,
        page: session.page,
        context: session.context,
      });
    }

    if (!guard) {
      guard = await installReadOnlyGuard(session.page, {
        mode: config.options.readOnlyGuard,
        allowPostUrlPatterns: config.options.allowPostUrlPatterns,
      });
    }
  };

  const closeSession = async () => {
    if (guard) {
      await guard.disable();
      guard = null;
    }
    if (session) {
      await session.close();
      session = null;
    }
  };

  try {
    for (let idx = 0; idx < entries.length; idx += 1) {
      const entry = entries[idx];
      const { url, phase } = entry;

      if (onProgress) {
        onProgress({ viewport: viewportName, index: idx + 1, total: entries.length, url });
      }

      if (!session || sessionUsesStoredAuth !== needsStoredAuth(phase)) {
        await closeSession();
        await startSession(phase);
      }

      let recorded = null;
      let recordedData = {};

      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          await ensureAuthAndGuard(phase);

          if (phase !== 'pre-login' && authState.attempted && authState.succeeded === false) {
            throw new Error(`Authentication failed: ${authState.error || 'unknown error'}`);
          }

          const navStarted = Date.now();
          const nav = await navigateToUrl(session.page, url, config.options, documentCache);
          if (nav.httpStatus !== null && nav.httpStatus >= 400 && !config.options.allowHttpErrors) {
            throw new Error(`HTTP ${nav.httpStatus} error response for ${url}`);
          }
          const currentUrl = session.page.url();
          const loggedOut = phase !== 'pre-login' && await detectLoggedOut({
            auth: config.auth,
            url: currentUrl,
            html: nav.rawHtml || '',
            requestedUrl: url,
          });
          if (loggedOut) {
            throw new Error(`Authentication session appears logged out (redirected to ${currentUrl}).`);
          }

          const hookContext = {
            url,
            currentUrl,
            viewport: viewportName,
            phase,
            entry,
            config,
          };
          const hasBeforeHook = typeof config.beforeAudit === 'function' || typeof entry.beforeAudit === 'function';
          const hookDocument = hasBeforeHook ? trackMainDocument(session.page) : null;
          let ranBeforeHook = false;
          try {
            if (typeof config.beforeAudit === 'function') {
              await config.beforeAudit(session.page, hookContext);
              ranBeforeHook = true;
            }
            if (typeof entry.beforeAudit === 'function') {
              await entry.beforeAudit(session.page, hookContext);
              ranBeforeHook = true;
            }
            if (ranBeforeHook) {
              const settleMs = Math.min(config.options.networkIdleTimeoutMs || 15000, 3000);
              await session.page.waitForLoadState('networkidle', { timeout: settleMs }).catch(() => {});
            }
          } finally {
            hookDocument?.stop();
          }

          let auditResponse = nav.response;
          let auditHttpStatus = nav.httpStatus;
          let auditRawHtml = nav.rawHtml;
          if (hookDocument?.hasNavigated()) {
            const latest = await hookDocument.current();
            auditResponse = latest.response || nav.response;
            auditHttpStatus = auditResponse ? auditResponse.status() : nav.httpStatus;
            auditRawHtml = latest.response ? latest.rawHtml : nav.rawHtml;
            rememberDocument(documentCache, auditResponse, auditRawHtml);
          }

          let auditOutcome;
          try {
            auditOutcome = await auditPage({
              page: session.page,
              url,
              viewport: viewportName,
              phase,
              response: auditResponse,
              rawHtml: auditRawHtml,
              httpStatus: auditHttpStatus,
              config,
              auditors,
              preflight,
              baseViewport: session.baseViewport,
            });
          } finally {
            if (!session.page.isClosed()) {
              if (typeof entry.afterAudit === 'function') {
                await entry.afterAudit(session.page, hookContext);
              }
              if (typeof config.afterAudit === 'function') {
                await config.afterAudit(session.page, hookContext);
              }
            }
          }

          const { pageResult, auditorData } = auditOutcome;

          pageResult.elapsedMs = Date.now() - navStarted;
          if (nav.networkIdleTimedOut) {
            pageResult.auditorMeta._navigation = { networkIdleTimedOut: true };
          }
          recorded = pageResult;
          recordedData = auditorData;
          break;
        } catch (error) {
          if (attempt === 0 && recoveries < maxRecoveries && isBrowserCrashedError(error)) {
            recoveries += 1;
            await closeSession();
            await startSession(phase);
            if (authState.attempted && config.auth.type === 'custom') {
              authState = { attempted: false, succeeded: null, error: null };
            }
            continue;
          }

          recorded = createPageResult({
            url,
            viewport: viewportName,
            phase,
            error: error instanceof Error ? error.message : String(error),
          });
          break;
        }
      }

      pages.push(recorded);
      auditorDataByPage.push({
        url,
        viewport: viewportName,
        phase,
        pageResult: recorded,
        data: recordedData,
      });
    }
  } finally {
    await closeSession();
  }

  return { pages, auditorDataByPage, recoveries, authState };
}

async function runSuite(configOrInput = {}, runtimeOptions = {}) {
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();

  const isLoadedConfig = Boolean(
    configOrInput
    && typeof configOrInput === 'object'
    && configOrInput.meta
    && Array.isArray(configOrInput.urls)
    && configOrInput.options
  );

  const config = isLoadedConfig
    ? configOrInput
    : await loadConfig({
      configPath: configOrInput.configPath || null,
      overrides: configOrInput,
      cwd: runtimeOptions.cwd || process.cwd(),
    });

  const scenarios = config.selectedScenarios || [];
  // Checked before any browser starts, so a missing value never reaches the target site.
  const secrets = resolveSecrets(scenarios);
  const redactor = scenarios.length > 0 ? createRedactor(Object.values(secrets)) : null;

  if (scenarios.length === 0 && (!config.urls || config.urls.length === 0)) {
    throw new Error('No target URLs provided. Pass a URL argument or configure "urls".');
  }

  const customPool = [...(config.plugins || []), ...(runtimeOptions.customAuditors || [])];
  const { auditors, missing } = resolveAuditors(config.checks, customPool);
  if (missing.length > 0) {
    const known = [
      ...listAuditors().map((a) => a.id),
      ...customPool.map((a) => a?.id).filter(Boolean),
    ];
    throw new Error(
      `Unknown auditor(s): ${missing.join(', ')}. Available: ${[...new Set(known)].sort().join(', ')}`
    );
  }
  const preflight = await runPreflights(auditors, missing, config);

  const allPages = [];
  const allAuditorData = [];
  let totalRecoveries = 0;

  for (const scenario of scenarios) {
    for (const viewportName of scenario.viewports) {
      const result = await runScenario({
        scenario,
        viewportName,
        viewportConfig: config.viewports[viewportName],
        config,
        secrets,
        auditors,
        preflight,
        auditPage,
        onProgress: runtimeOptions.onProgress
          ? (progress) => runtimeOptions.onProgress(redactor.deep(progress))
          : null,
      });
      allPages.push(...result.pages);
      allAuditorData.push(...result.auditorDataByPage);
    }
  }

  const viewportEntries = scenarios.length > 0
    ? []
    : Object.entries(config.viewports);
  const viewportNames = scenarios.length > 0
    ? [...new Set(scenarios.flatMap((s) => s.viewports))]
    : viewportEntries.map(([name]) => name);
  for (const [viewportName, viewportConfig] of viewportEntries) {
    const vpResult = await runViewport({
      viewportName,
      viewportConfig,
      config,
      auditors,
      preflight,
      onProgress: runtimeOptions.onProgress || null,
    });
    allPages.push(...vpResult.pages);
    allAuditorData.push(...vpResult.auditorDataByPage);
    totalRecoveries += vpResult.recoveries;
  }

  const suiteIssues = [];
  for (const auditor of auditors) {
    if (!auditor.postSuite) continue;
    if (preflight[auditor.id] && !preflight[auditor.id].ok) continue;
    const post = await auditor.postSuite({
      pages: allPages,
      auditorDataByPage: allAuditorData,
      config,
    });
    for (const issue of post?.issues || []) {
      suiteIssues.push({
        auditor: auditor.id,
        viewport: 'all',
        ...issue,
      });
    }
  }

  const rawSuiteResult = createSuiteResult({
    meta: {
      startedAt,
      finishedAt: new Date().toISOString(),
      elapsedMs: Date.now() - startedMs,
      toolVersion: pkg.version,
      standard: config.standard || 'kwcag22',
      profile: config.profile || 'standard',
      viewports: viewportNames,
      checks: config.checks,
      recoveries: totalRecoveries,
    },
    preflight,
    pages: allPages,
    suiteIssues,
  });
  const suiteResult = redactor
    ? {
      ...rawSuiteResult,
      pages: redactor.deep(rawSuiteResult.pages),
      suiteIssues: redactor.deep(rawSuiteResult.suiteIssues),
    }
    : rawSuiteResult;

  if (runtimeOptions.baseline && typeof runtimeOptions.baseline === 'object') {
    suiteResult.baselineDiff = compareWithBaseline(suiteResult, runtimeOptions.baseline);
  } else if (config.options?.baseline) {
    const { baseline, baselineFile } = loadBaselineFile(
      config.options.baseline,
      runtimeOptions.cwd || config.meta?.cwd || process.cwd()
    );
    suiteResult.baselineDiff = compareWithBaseline(suiteResult, baseline, { baselineFile });
  }

  return suiteResult;
}

module.exports = {
  auditPage,
  runSuite,
  navigateToUrl,
};
