'use strict';

const { chromium, devices } = require('playwright');
const { getContextAuthOptions } = require('../auth');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);

const CRASH_PATTERNS = [
  /Target page, context or browser has been closed/i,
  /Browser has been closed/i,
  /Target crashed/i,
  /Page crashed/i,
  /Browser closed unexpectedly/i,
  /Connection closed/i,
];

function isBrowserCrashedError(error) {
  const message = error instanceof Error ? error.message : String(error || '');
  return CRASH_PATTERNS.some((pattern) => pattern.test(message));
}

function resolveViewportContextOptions(viewportConfig = {}) {
  if (viewportConfig.device) {
    const profile = devices[viewportConfig.device];
    if (!profile) {
      throw new Error(
        `Unknown Playwright device "${viewportConfig.device}". Check playwright.devices for valid names.`
      );
    }
    const { device, ...rest } = viewportConfig;
    return {
      ...profile,
      ...rest,
    };
  }

  const width = Number(viewportConfig.width) || 1400;
  const height = Number(viewportConfig.height) || 900;
  const { width: _w, height: _h, ...rest } = viewportConfig;
  return {
    viewport: { width, height },
    ...rest,
  };
}

function matchesAllowPattern(url, patterns = []) {
  for (const pattern of patterns) {
    if (pattern instanceof RegExp && pattern.test(url)) return true;
    if (typeof pattern === 'string' && pattern.length > 0 && url.includes(pattern)) return true;
  }
  return false;
}

async function installReadOnlyGuard(page, { mode = 'strict', allowPostUrlPatterns = [] } = {}) {
  const stats = {
    mode,
    blockedRequests: [],
  };

  if (mode === 'off') {
    return {
      stats,
      async disable() {},
    };
  }

  const routeHandler = async (route) => {
    const request = route.request();
    const method = request.method().toUpperCase();
    const url = request.url();

    if (mode === 'strict' && MUTATING_METHODS.has(method)) {
      if (method === 'POST' && matchesAllowPattern(url, allowPostUrlPatterns)) {
        await route.continue();
        return;
      }
      stats.blockedRequests.push({ method, url, resourceType: request.resourceType() });
      await route.abort('blockedbyclient');
      return;
    }

    if (mode === 'navigation-only' && request.isNavigationRequest() && MUTATING_METHODS.has(method)) {
      stats.blockedRequests.push({ method, url, resourceType: request.resourceType() });
      await route.abort('blockedbyclient');
      return;
    }

    await route.continue();
  };

  // Context-level routing also covers popups and new tabs opened by the audited page.
  const context = page.context();
  await context.route('**/*', routeHandler);

  let active = true;
  return {
    stats,
    async disable() {
      if (!active) return;
      active = false;
      await context.unroute('**/*', routeHandler).catch(() => {});
    },
  };
}

async function enableFormSubmitGuard(page) {
  if (page.isClosed()) return;
  await page.evaluate(() => {
    if (window.__kwcagFormGuardInstalled) return;
    window.__kwcagFormGuardInstalled = true;
    window.__kwcagOrigFormSubmit = HTMLFormElement.prototype.submit;
    window.__kwcagOrigRequestSubmit = HTMLFormElement.prototype.requestSubmit;
    window.__kwcagBlockedSubmits = 0;

    HTMLFormElement.prototype.submit = function blockedSubmit() {
      window.__kwcagBlockedSubmits += 1;
    };
    if (typeof HTMLFormElement.prototype.requestSubmit === 'function') {
      HTMLFormElement.prototype.requestSubmit = function blockedRequestSubmit() {
        window.__kwcagBlockedSubmits += 1;
      };
    }

    window.__kwcagSubmitListener = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      window.__kwcagBlockedSubmits += 1;
    };
    document.addEventListener('submit', window.__kwcagSubmitListener, true);
  }).catch(() => {});
}

async function disableFormSubmitGuard(page) {
  if (page.isClosed()) return;
  await page.evaluate(() => {
    if (!window.__kwcagFormGuardInstalled) return;
    if (window.__kwcagOrigFormSubmit) {
      HTMLFormElement.prototype.submit = window.__kwcagOrigFormSubmit;
    }
    if (window.__kwcagOrigRequestSubmit) {
      HTMLFormElement.prototype.requestSubmit = window.__kwcagOrigRequestSubmit;
    }
    if (window.__kwcagSubmitListener) {
      document.removeEventListener('submit', window.__kwcagSubmitListener, true);
    }
    delete window.__kwcagFormGuardInstalled;
    delete window.__kwcagOrigFormSubmit;
    delete window.__kwcagOrigRequestSubmit;
    delete window.__kwcagSubmitListener;
  }).catch(() => {});
}

async function launchBrowserSession({ viewportConfig = {}, auth = {}, headless = true } = {}) {
  const contextOptions = {
    ...resolveViewportContextOptions(viewportConfig),
    ...getContextAuthOptions(auth),
  };

  let browser;
  try {
    browser = await chromium.launch({ headless });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/Executable doesn't exist/i.test(message)) {
      throw new Error(
        `Playwright Chromium browser is not installed. Run "npx playwright install chromium". (${message})`
      );
    }
    throw error;
  }

  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const baseViewport = contextOptions.viewport ? { ...contextOptions.viewport } : null;

  return {
    browser,
    context,
    page,
    baseViewport,
    async close() {
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
    },
  };
}

module.exports = {
  isBrowserCrashedError,
  resolveViewportContextOptions,
  installReadOnlyGuard,
  enableFormSubmitGuard,
  disableFormSubmitGuard,
  launchBrowserSession,
};
