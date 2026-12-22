'use strict';

const { authenticate, detectLoggedOut } = require('../auth');
const { launchBrowserSession, installReadOnlyGuard, trackMainDocument } = require('./browser');
const { createPageResult } = require('./schema');
const { isAllowedHost, resolveValues, describeStep } = require('../config/scenarios');

const POLL_MS = 50;
const ACTION_SETTLE_MS = 150;

const errorText = (error) => (error instanceof Error ? error.message : String(error));
const pathOf = (url) => {
  try {
    return new URL(url).pathname;
  } catch (_) {
    return url;
  }
};

/** Lists blocked writes to other hosts (often analytics) apart from those to the audited site. */
function describeBlocked(guard, origin) {
  const own = new Set();
  const external = new Set();
  for (const { method, url } of guard ? guard.stats.blockedRequests : []) {
    const target = new URL(url);
    if (target.origin === origin) own.add(`${method} ${target.pathname}`);
    else external.add(`${method} ${target.host}${target.pathname}`);
  }
  return (own.size > 0 ? ` Blocked write request(s): ${[...own].join(', ')}.` : '')
    + (external.size > 0 ? ` Blocked write request(s) to other hosts, often unrelated: ${[...external].join(', ')}.` : '');
}

/** Waits for a navigation started by the last action, including slow form responses. */
async function settle(page, tracker, options) {
  await page.waitForTimeout(ACTION_SETTLE_MS);
  const deadline = Date.now() + options.timeoutMs;
  while (tracker.isNavigating()) {
    if (Date.now() > deadline) throw new Error(`Navigation did not finish within ${options.timeoutMs} ms.`);
    await page.waitForTimeout(POLL_MS);
  }
  await page.waitForLoadState('domcontentloaded', { timeout: options.timeoutMs });
  const idleMs = Math.min(options.networkIdleTimeoutMs || 15000, options.timeoutMs);
  await page.waitForLoadState('networkidle', { timeout: idleMs }).catch((error) => {
    if (error?.name !== 'TimeoutError') throw error;
  });
}

async function sendRequest(context, step, secrets, timeoutMs) {
  const { method, data, json, headers, expectText } = step.input;
  // Redirects are not followed: 307/308 would repeat the write somewhere else.
  const response = await context.request.fetch(step.url, {
    method,
    timeout: timeoutMs,
    maxRedirects: 0,
    maxRetries: 0,
    ...(headers ? { headers: Object.fromEntries(Object.entries(resolveValues(headers, secrets)).map(([k, v]) => [k, String(v)])) } : {}),
    ...(data ? { form: resolveValues(data, secrets) } : {}),
    ...(json ? { data: resolveValues(json, secrets) } : {}),
  });
  if (!response.ok()) throw new Error(`HTTP ${response.status()} response.`);
  if (expectText && !(await response.text()).includes(expectText)) {
    throw new Error(`Response does not contain the expected text "${expectText}".`);
  }
}

async function submitForm(page, step, secrets) {
  if (new URL(page.url()).origin !== new URL(step.url).origin) {
    throw new Error('A page of the target site must be open first. Add a "goto" step before "post".');
  }
  await page.evaluate(({ url, data }) => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = url;
    form.hidden = true;
    for (const [name, value] of Object.entries(data)) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = String(value);
      form.appendChild(input);
    }
    document.body.appendChild(form);
    HTMLFormElement.prototype.submit.call(form);
  }, { url: step.url, data: resolveValues(step.input.data, secrets) });
}

async function performAction({ page, context, step, secrets, options }) {
  const { action, input } = step;
  const timeout = options.timeoutMs;
  if (action === 'goto') {
    await page.goto(step.url, { waitUntil: 'domcontentloaded', timeout });
  } else if (action === 'request') {
    await sendRequest(context, step, secrets, timeout);
  } else if (action === 'post') {
    await submitForm(page, step, secrets);
  } else if (action === 'click') {
    await page.locator(input).click({ timeout });
  } else if (action === 'check') {
    for (const selector of [].concat(input)) await page.locator(selector).check({ timeout });
  } else {
    for (const [selector, value] of Object.entries(resolveValues(input, secrets))) {
      const target = page.locator(selector);
      if (action === 'fill') await target.fill(String(value), { timeout });
      else await target.selectOption(String(value), { timeout });
    }
  }
}

async function verifyArrival(page, expect, timeoutMs) {
  if (expect.path) {
    await page.waitForURL((url) => url.pathname === expect.path, { timeout: timeoutMs, waitUntil: 'commit' }).catch(() => {
      throw new Error(`Expected path "${expect.path}" but the page is at "${pathOf(page.url())}".`);
    });
  }
  if (expect.selector) {
    await page.locator(expect.selector).first().waitFor({ state: 'visible', timeout: timeoutMs }).catch(() => {
      throw new Error(`Expected element "${expect.selector}" is not visible at "${pathOf(page.url())}".`);
    });
  }
  if (expect.text) {
    await page.waitForFunction((text) => document.body?.innerText.includes(text), expect.text, { timeout: timeoutMs }).catch(() => {
      throw new Error(`Expected text "${expect.text}" was not found at "${pathOf(page.url())}".`);
    });
  }
}

/** Dynamic auditors move selections; later steps must see the values the scenario entered. */
async function saveFormState(page) {
  await page.evaluate(() => {
    window.__kwcagScenarioForm = Array.from(document.querySelectorAll('input:not([type="file"]), select, textarea'), (el) => ({
      el,
      value: el.value,
      checked: el.checked,
      selected: el.options ? Array.from(el.options, (o) => o.selected) : null,
    }));
  });
}

async function restoreFormState(page) {
  return page.evaluate(() => {
    const saved = window.__kwcagScenarioForm;
    if (!saved) return false;
    for (const { el, value, checked, selected } of saved) {
      if (selected) Array.from(el.options).forEach((o, i) => { o.selected = Boolean(selected[i]); });
      else if (el.value !== value) el.value = value;
      if (typeof checked === 'boolean') el.checked = checked;
    }
    delete window.__kwcagScenarioForm;
    return true;
  }).catch(() => false);
}

function markPartial(pageResult, reason) {
  if (pageResult.status === 'ok') pageResult.status = 'partial';
  pageResult.error = [pageResult.error, reason].filter(Boolean).join(' | ');
}

/**
 * Runs one scenario in one viewport with a fresh session.
 * Nothing is retried, because a retry could repeat a write request.
 */
async function runScenario({
  scenario, viewportName, viewportConfig, config, secrets, auditors, preflight, auditPage, onProgress,
}) {
  const { steps } = scenario;
  const options = config.options;
  const auditConfig = { ...config, options: { ...options, expandTabs: false } };
  const pages = [];
  const auditorDataByPage = [];
  const auditTotal = steps.filter((s) => s.action === 'audit').length;
  let session = null;
  let guard = null;
  let tracker = null;
  let currentStep = null;
  let index = -1;

  const scenarioInfo = (step) => ({ id: scenario.id, step: step.input, name: `${scenario.name} - ${step.name || step.input}` });
  const record = (pageResult, data = {}) => {
    pages.push(pageResult);
    auditorDataByPage.push({ url: pageResult.url, viewport: viewportName, phase: 'scenario', pageResult, data });
  };

  try {
    session = await launchBrowserSession({
      // A service worker could send requests that bypass the guard.
      viewportConfig: { ...viewportConfig, serviceWorkers: 'block' },
      auth: config.auth,
      headless: options.headless !== false,
    });
    const { page, context } = session;
    tracker = trackMainDocument(page);

    const auth = await authenticate({ auth: config.auth, page, context });
    if (auth.attempted && auth.succeeded === false) {
      throw new Error(`Authentication failed: ${auth.error || 'unknown error'}`);
    }

    guard = await installReadOnlyGuard(page, {
      mode: 'strict',
      isNavigationAllowed: (url) => isAllowedHost(url, scenario.allowedHosts),
      timeoutMs: options.timeoutMs,
    });
    page.on('dialog', (dialog) => {
      const accept = dialog.type() === 'beforeunload' || currentStep?.dialog === 'accept';
      (accept ? dialog.accept() : dialog.dismiss()).catch(() => {});
    });

    for (index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      currentStep = step;

      if (step.action !== 'audit') {
        const path = step.url ? new URL(step.url).pathname : null;
        const grants = step.action === 'post' ? [{ method: 'POST', path, max: 1 }] : step.allow || [];
        guard.openGrants(grants.map((grant) => ({ ...grant, origin: scenario.origin })));
        try {
          await performAction({ page, context, step, secrets, options });
          if (step.action !== 'request') await settle(page, tracker, options);
        } catch (error) {
          // A refused request often makes the action itself fail; report the cause.
          throw new Error(guard.takeViolation() || errorText(error));
        } finally {
          guard.closeGrants();
        }
        const violation = guard.takeViolation();
        if (violation) throw new Error(violation);
        if (page.url() !== 'about:blank' && !isAllowedHost(page.url(), scenario.allowedHosts)) {
          throw new Error(`The page left the allowed host: ${page.url()}`);
        }
        continue;
      }

      const started = Date.now();
      if (onProgress) {
        onProgress({
          viewport: viewportName,
          index: pages.length + 1,
          total: auditTotal,
          url: `${scenario.id}/${step.input} ${page.url()}`,
        });
      }
      await verifyArrival(page, step.expect, options.timeoutMs);
      const { response, rawHtml } = await tracker.current();
      const httpStatus = response ? response.status() : null;
      if (httpStatus >= 400 && !options.allowHttpErrors) throw new Error(`HTTP ${httpStatus} error response.`);
      const url = page.url();
      if (await detectLoggedOut({ auth: config.auth, url, html: rawHtml || '', requestedUrl: url })) {
        throw new Error('Authentication session appears logged out.');
      }

      await saveFormState(page);
      const { pageResult, auditorData } = await auditPage({
        page,
        url,
        viewport: viewportName,
        phase: 'scenario',
        response,
        rawHtml,
        httpStatus,
        config: auditConfig,
        auditors,
        preflight,
        baseViewport: session.baseViewport,
        scenario: scenarioInfo(step),
      });
      pageResult.elapsedMs = Date.now() - started;
      if (rawHtml === null && pageResult.auditorMeta.markup?.status === 'ok') {
        markPartial(pageResult, 'markup: the original HTML response was not available.');
      }
      record(pageResult, auditorData);
      guard.takeViolation();
      if (!(await restoreFormState(page))) {
        const reason = 'The document was replaced while it was being audited.';
        markPartial(pageResult, reason);
        throw new Error(reason);
      }
    }
  } catch (error) {
    const failed = index < 0 ? null : steps[index];
    const label = failed ? `Step ${index + 1} (${describeStep(failed)})` : 'Scenario setup';
    const reason = `${label} failed: ${errorText(error)}${describeBlocked(guard, scenario.origin)}`;
    const currentUrl = session && !session.page.isClosed() && /^https?:/.test(session.page.url())
      ? session.page.url()
      : scenario.baseUrl;
    const done = new Set(pages.map((p) => p.scenario.step));
    let isFirst = true;
    for (const step of steps.filter((s) => s.action === 'audit' && !done.has(s.input))) {
      record(createPageResult({
        url: currentUrl,
        viewport: viewportName,
        phase: 'scenario',
        error: isFirst ? reason : `Not run because an earlier step failed. ${reason}`,
        scenario: scenarioInfo(step),
      }));
      isFirst = false;
    }
  } finally {
    if (tracker) tracker.stop();
    if (guard) await guard.disable();
    if (session) await session.close();
  }

  return { pages, auditorDataByPage };
}

module.exports = { runScenario };
