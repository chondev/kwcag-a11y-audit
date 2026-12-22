'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, loadConfigFile } = require('../config/load-config');
const { validateScenarios, describeScenario, resolveSecrets } = require('../config/scenarios');
const { STANDARDS, PROFILES } = require('../config/defaults');
const { runSuite } = require('../core/page-runner');
const { writeReports } = require('../reporters');

const SAFE_REPORT_NAME_RE = /^[A-Za-z0-9._-]+\.(?:json|md|html)$/;
const MAX_PRE_AUDIT_STEPS = 10;
const MAX_WAIT_MS = 10000;
const MAX_URLS_PER_JOB = 100;
const MAX_STORED_JOBS = 20;

function isSafeReportFileName(name) {
  if (typeof name !== 'string' || !name) return false;
  if (name.includes('/') || name.includes('\\') || name.includes('..')) return false;
  return SAFE_REPORT_NAME_RE.test(name);
}

function validatePreAuditSteps(rawSteps) {
  if (rawSteps == null) return [];
  if (!Array.isArray(rawSteps)) {
    throw new Error('preAuditSteps must be an array.');
  }
  if (rawSteps.length > MAX_PRE_AUDIT_STEPS) {
    throw new Error(`preAuditSteps supports at most ${MAX_PRE_AUDIT_STEPS} steps.`);
  }

  const normalized = [];
  for (let i = 0; i < rawSteps.length; i += 1) {
    const step = rawSteps[i];
    if (!step || typeof step !== 'object') {
      throw new Error(`Invalid preAuditSteps[${i}]: expected an object.`);
    }
    const action = String(step.action || '').trim().toLowerCase();
    if (action === 'click') {
      const selector = String(step.selector || '').trim();
      if (!selector || selector.length > 300) {
        throw new Error(`preAuditSteps[${i}] click action requires a selector (1-300 chars).`);
      }
      normalized.push({
        action: 'click',
        selector,
        optional: step.optional !== false,
      });
    } else if (action === 'wait') {
      const ms = Number(step.ms);
      if (!Number.isFinite(ms) || ms < 50 || ms > MAX_WAIT_MS) {
        throw new Error(`preAuditSteps[${i}] wait action requires ms between 50 and ${MAX_WAIT_MS}.`);
      }
      normalized.push({
        action: 'wait',
        ms: Math.round(ms),
      });
    } else {
      throw new Error(`Unsupported preAuditSteps[${i}] action: "${step.action}". Allowed: click, wait`);
    }
  }

  return normalized;
}

function buildBeforeAuditHook(rawSteps) {
  const steps = validatePreAuditSteps(rawSteps);
  if (steps.length === 0) return null;

  return async function runDeclarativePreAudit(page) {
    for (const step of steps) {
      if (step.action === 'wait') {
        await page.waitForTimeout(step.ms);
      } else if (step.action === 'click') {
        const locator = page.locator(step.selector).first();
        if (step.optional) {
          const visible = await locator.isVisible({ timeout: 1500 }).catch(() => false);
          if (visible) {
            await locator.click({ timeout: 3000 }).catch(() => {});
          }
        } else {
          await locator.click({ timeout: 5000 });
        }
      }
    }
  };
}

function listSavedReports(outputDir) {
  const resolvedDir = path.resolve(outputDir || './a11y-results');
  if (!fs.existsSync(resolvedDir)) return [];

  let entries;
  try {
    entries = fs.readdirSync(resolvedDir, { withFileTypes: true });
  } catch (_) {
    return [];
  }

  const fileNames = new Set(entries.filter((e) => e.isFile()).map((e) => e.name));
  const jsonFiles = [...fileNames]
    .filter((name) => name.endsWith('.json') && isSafeReportFileName(name))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 50);

  const reports = [];
  for (const jsonName of jsonFiles) {
    const fullPath = path.join(resolvedDir, jsonName);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    } catch (_) {
      continue;
    }
    if (!parsed || !parsed.summary || !Array.isArray(parsed.pages)) continue;

    const baseName = jsonName.replace(/\.json$/i, '');
    const htmlName = `${baseName}.html`;
    const mdName = `${baseName}.md`;

    reports.push({
      id: baseName,
      baseName,
      startedAt: parsed.meta?.startedAt || null,
      finishedAt: parsed.meta?.finishedAt || null,
      elapsedMs: parsed.meta?.elapsedMs ?? null,
      viewports: parsed.meta?.viewports || [],
      standard: parsed.meta?.standard || null,
      profile: parsed.meta?.profile || null,
      executionStatus: parsed.executionStatus || null,
      evaluationStatus: parsed.evaluationStatus || null,
      pagesTotal: parsed.summary.pagesTotal ?? parsed.pages.length,
      pagesOk: parsed.summary.pagesOk ?? 0,
      defect: parsed.summary.defect ?? 0,
      review: parsed.summary.review ?? 0,
      info: parsed.summary.info ?? 0,
      firstUrl: parsed.pages[0]?.url || null,
      scenarioId: parsed.pages[0]?.scenario?.id || null,
      files: {
        json: jsonName,
        markdown: fileNames.has(mdName) ? mdName : null,
        html: fileNames.has(htmlName) ? htmlName : null,
      },
    });
  }

  return reports;
}

function validateAuditPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Request body must be a JSON object.');
  }

  const rawUrls = Array.isArray(payload.urls) ? payload.urls : [];
  const urls = [];
  const seen = new Set();
  for (const item of rawUrls) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    if (!/^https?:\/\//i.test(trimmed)) {
      throw new Error(`Invalid URL "${trimmed}". Only http:// and https:// URLs are allowed.`);
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      urls.push(trimmed);
    }
  }
  if (urls.length === 0) {
    throw new Error('At least one valid http(s) URL is required.');
  }
  if (urls.length > MAX_URLS_PER_JOB) {
    throw new Error(`At most ${MAX_URLS_PER_JOB} URLs can be audited in a single web UI job.`);
  }

  const requestedViewports = Array.isArray(payload.viewports) && payload.viewports.length > 0
    ? payload.viewports.map((v) => String(v).trim().toLowerCase())
    : ['desktop'];
  const viewports = {};
  if (requestedViewports.includes('desktop')) {
    viewports.desktop = { width: 1400, height: 900 };
  }
  if (requestedViewports.includes('mobile')) {
    viewports.mobile = { device: String(payload.mobileDevice || 'iPhone 12').trim() || 'iPhone 12' };
  }
  if (Object.keys(viewports).length === 0) {
    viewports.desktop = { width: 1400, height: 900 };
  }

  const standard = String(payload.standard || 'kwcag22').trim().toLowerCase();
  if (!STANDARDS[standard]) {
    throw new Error(`Invalid standard: "${payload.standard}". Allowed: ${Object.keys(STANDARDS).join(', ')}`);
  }

  const profile = String(payload.profile || 'standard').trim().toLowerCase();
  if (!PROFILES[profile]) {
    throw new Error(`Invalid profile: "${payload.profile}". Allowed: ${Object.keys(PROFILES).join(', ')}`);
  }

  const checks = Array.isArray(payload.checks) && payload.checks.length > 0
    ? payload.checks.map((c) => String(c).trim()).filter(Boolean)
    : undefined;

  const opts = payload.options && typeof payload.options === 'object' ? payload.options : {};
  const timeoutMs = opts.timeoutMs !== undefined ? Number(opts.timeoutMs) : 30000;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
    throw new Error('options.timeoutMs must be between 1000 and 120000.');
  }

  const readOnlyGuard = opts.readOnlyGuard || 'strict';
  if (!['strict', 'navigation-only', 'off'].includes(readOnlyGuard)) {
    throw new Error(`Invalid options.readOnlyGuard: "${readOnlyGuard}".`);
  }

  const preAuditSteps = validatePreAuditSteps(payload.preAuditSteps);
  const profileOpts = PROFILES[profile].options;

  return {
    urls,
    viewports,
    standard,
    profile,
    checks,
    options: {
      timeoutMs,
      readOnlyGuard,
      expandTabs: opts.expandTabs !== undefined ? Boolean(opts.expandTabs) : Boolean(profileOpts.expandTabs),
      withContrast: opts.withContrast !== undefined
        ? Boolean(opts.withContrast || (checks && checks.includes('contrast')))
        : Boolean(profileOpts.withContrast || (checks && checks.includes('contrast'))),
      includeStates: opts.includeStates !== undefined ? Boolean(opts.includeStates) : Boolean(profileOpts.includeStates),
      formats: ['json', 'markdown', 'html'],
    },
    preAuditSteps,
  };
}

function createJobManager({ outputDir = './a11y-results', configPath = null } = {}) {
  const resolvedOutDir = path.resolve(outputDir);
  const resolvedConfigPath = configPath ? path.resolve(configPath) : null;
  const planKey = crypto.randomBytes(32);
  const jobs = new Map();
  let activeJobId = null;

  function pruneOldJobs() {
    while (jobs.size > MAX_STORED_JOBS) {
      const oldestKey = jobs.keys().next().value;
      if (oldestKey === activeJobId) break;
      jobs.delete(oldestKey);
    }
  }

  function serializeJob(job) {
    return {
      id: job.id,
      status: job.status,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      totalSteps: job.totalSteps,
      completedSteps: job.completedSteps,
      current: job.current,
      urlsCount: job.urlsCount,
      viewports: job.viewports,
      summary: job.summary,
      evaluationStatus: job.evaluationStatus,
      executionStatus: job.executionStatus,
      reports: job.reports,
      pageErrors: job.pageErrors,
      error: job.error,
    };
  }

  function emit(job, eventName, data) {
    const payload = { event: eventName, data, timestamp: new Date().toISOString() };
    job.events.push(payload);
    if (job.events.length > 200) job.events.shift();
    for (const listener of job.listeners) {
      try {
        listener(payload);
      } catch (_) {}
    }
  }

  function assertIdle() {
    if (activeJobId) {
      const err = new Error('이미 진행 중인 점검 작업이 있습니다. 완료 후 다시 시도하세요.');
      err.statusCode = 409;
      err.code = 'JOB_IN_PROGRESS';
      err.activeJobId = activeJobId;
      throw err;
    }
  }

  function startAuditJob(rawPayload) {
    assertIdle();
    const validated = validateAuditPayload(rawPayload);
    const beforeAudit = buildBeforeAuditHook(validated.preAuditSteps);
    return launchJob({
      urlsCount: validated.urls.length,
      viewportNames: Object.keys(validated.viewports),
      getConfig: () => loadConfig({
        overrides: {
          urls: validated.urls,
          viewports: validated.viewports,
          standard: validated.standard,
          profile: validated.profile,
          ...(validated.checks ? { checks: validated.checks } : {}),
          outputDir: resolvedOutDir,
          options: validated.options,
          beforeAudit,
        },
      }),
    });
  }

  async function loadScenario(id) {
    const config = await loadConfig({
      configPath: resolvedConfigPath,
      overrides: { scenario: [id], outputDir: resolvedOutDir },
    });
    const [scenario] = config.selectedScenarios;
    // Keyed with a per-process secret, so the id reveals nothing about credentials in the config.
    const planId = crypto.createHmac('sha256', planKey).update(JSON.stringify([
      scenario, config.auth, config.standard, config.checks, config.options, config.viewports, config.rules,
    ])).digest('hex');
    return {
      config,
      scenario,
      plan: {
        ...describeScenario(scenario),
        planId,
        authType: config.auth.type,
        standard: config.standard,
        checks: config.checks,
      },
    };
  }

  /** Reads the config again on every call, so edits show up without a restart. */
  async function listScenarios() {
    if (!resolvedConfigPath) return [];
    const scenarios = validateScenarios(loadConfigFile(resolvedConfigPath).config.scenarios ?? []);
    const out = [];
    for (const { id, name } of scenarios) {
      try {
        out.push((await loadScenario(id)).plan);
      } catch (error) {
        out.push({ id, name, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return out;
  }

  /** Accepts only the id of a configured scenario and the plan the user confirmed, never steps or values. */
  async function startScenarioJob(payload) {
    if (!resolvedConfigPath) {
      throw new Error('시나리오를 실행하려면 "kwcag-audit ui --config <path>"로 시작해야 합니다.');
    }
    assertIdle();
    const { config, scenario, plan } = await loadScenario(String(payload?.scenario || ''));
    if (payload.planId !== plan.planId) {
      const err = new Error('확인한 뒤 시나리오 설정이 바뀌었습니다. 내용을 다시 확인해 주세요.');
      err.statusCode = 409;
      err.code = 'PLAN_CHANGED';
      throw err;
    }
    resolveSecrets([scenario]);
    config.options.formats = ['json', 'markdown', 'html'];
    // Loading is asynchronous, so another job may have started meanwhile.
    assertIdle();
    return launchJob({
      urlsCount: scenario.steps.filter((step) => step.action === 'audit').length,
      viewportNames: scenario.viewports,
      getConfig: async () => config,
    });
  }

  function launchJob({ urlsCount, viewportNames, getConfig }) {
    const id = crypto.randomBytes(6).toString('hex');
    const totalSteps = urlsCount * viewportNames.length;

    const job = {
      id,
      status: 'running',
      createdAt: new Date().toISOString(),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      totalSteps,
      completedSteps: 0,
      current: null,
      urlsCount,
      viewports: viewportNames,
      summary: null,
      evaluationStatus: null,
      executionStatus: null,
      reports: null,
      pageErrors: [],
      error: null,
      events: [],
      listeners: new Set(),
    };

    jobs.set(id, job);
    activeJobId = id;
    pruneOldJobs();

    emit(job, 'started', {
      jobId: id,
      totalSteps,
      urlsCount,
      viewports: viewportNames,
    });

    (async () => {
      let stepCounter = 0;
      try {
        const suiteResult = await runSuite(await getConfig(), {
          onProgress: ({ viewport, index, total, url }) => {
            stepCounter += 1;
            job.completedSteps = Math.max(0, stepCounter - 1);
            job.current = { viewport, index, total, url };
            emit(job, 'progress', {
              step: stepCounter,
              totalSteps,
              viewport,
              index,
              total,
              url,
            });
          },
        });

        const written = writeReports(suiteResult, {
          outputDir: resolvedOutDir,
          formats: ['json', 'markdown', 'html'],
        });

        job.completedSteps = totalSteps;
        job.current = null;
        job.status = 'completed';
        job.finishedAt = new Date().toISOString();
        job.summary = suiteResult.summary;
        job.evaluationStatus = suiteResult.evaluationStatus;
        job.executionStatus = suiteResult.executionStatus;
        job.pageErrors = suiteResult.pages
          .filter((page) => page.error)
          .slice(0, 10)
          .map((page) => ({ url: page.url, name: page.scenario?.name || null, error: String(page.error) }));
        job.reports = {
          json: written.json ? path.basename(written.json) : null,
          markdown: written.markdown ? path.basename(written.markdown) : null,
          html: written.html ? path.basename(written.html) : null,
        };

        emit(job, 'done', serializeJob(job));
      } catch (error) {
        job.status = 'failed';
        job.finishedAt = new Date().toISOString();
        job.error = error instanceof Error ? error.message : String(error);
        emit(job, 'failed', serializeJob(job));
      } finally {
        if (activeJobId === id) {
          activeJobId = null;
        }
      }
    })();

    return serializeJob(job);
  }

  function getJob(id) {
    const job = jobs.get(id);
    return job ? serializeJob(job) : null;
  }

  function getActiveJobId() {
    return activeJobId;
  }

  function subscribeJob(id, listener) {
    const job = jobs.get(id);
    if (!job) return null;
    for (const pastEvent of job.events) {
      listener(pastEvent);
    }
    if (job.status === 'completed' || job.status === 'failed') {
      return () => {};
    }
    job.listeners.add(listener);
    return () => {
      job.listeners.delete(listener);
    };
  }

  return {
    outputDir: resolvedOutDir,
    startAuditJob,
    startScenarioJob,
    listScenarios,
    getJob,
    getActiveJobId,
    subscribeJob,
    listReports: () => listSavedReports(resolvedOutDir),
  };
}

module.exports = {
  SAFE_REPORT_NAME_RE,
  isSafeReportFileName,
  validatePreAuditSteps,
  buildBeforeAuditHook,
  validateAuditPayload,
  listSavedReports,
  createJobManager,
};
