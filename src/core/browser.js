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

/** Follows the latest main-frame document so that its original source stays available. */
function trackMainDocument(page) {
  let current = { response: null, rawHtml: Promise.resolve(null) };
  let navigated = false;
  let pending = null;

  const isMainNavigation = (request) => {
    try {
      return request.isNavigationRequest() && request.frame() === page.mainFrame();
    } catch (_) {
      return false; // detached frame or request
    }
  };
  const handlers = {
    request: (request) => { if (isMainNavigation(request)) pending = request; },
    requestfailed: (request) => { if (request === pending) pending = null; },
    framenavigated: (frame) => { if (frame === page.mainFrame()) pending = null; },
    response: (response) => {
      if (!isMainNavigation(response.request())) return;
      navigated = true;
      // 204 responses and downloads keep the current document and never commit.
      if (response.status() === 204 || /attachment/i.test(response.headers()['content-disposition'] || '')) {
        pending = null;
        return;
      }
      current = { response, rawHtml: response.text().catch(() => null) };
    },
  };
  for (const [event, handler] of Object.entries(handlers)) page.on(event, handler);

  return {
    hasNavigated: () => navigated,
    isNavigating: () => pending !== null,
    async current() {
      const { response, rawHtml } = current;
      return { response, rawHtml: await rawHtml };
    },
    stop() {
      for (const [event, handler] of Object.entries(handlers)) page.off(event, handler);
    },
  };
}

function isMainFrameNavigation(request) {
  if (!request.isNavigationRequest()) return false;
  try {
    return request.frame().parentFrame() === null;
  } catch (_) {
    return true; // a popup's first request has no frame yet
  }
}

/**
 * Sends a granted write without following its redirect. Redirected requests skip routing,
 * so a 307/308 (which repeats the write) or a redirect to another host is refused here.
 */
async function forwardGrantedWrite(route, { isNavigationAllowed, timeoutMs }) {
  const request = route.request();
  let response;
  try {
    response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: timeoutMs });
  } catch (error) {
    await route.abort('failed').catch(() => {});
    return `${request.method()} ${request.url()} failed: ${error instanceof Error ? error.message : String(error)}`;
  }
  const status = response.status();
  const location = response.headers().location;
  if (status >= 300 && status < 400 && location) {
    const target = new URL(location, request.url()).toString();
    if (status === 307 || status === 308 || !isNavigationAllowed(target)) {
      await route.abort('blockedbyclient');
      return `Refused HTTP ${status} redirect of a write request to ${target}`;
    }
  }
  await route.fulfill({ response });
  return null;
}

/** Cancels navigations that still wait for a response, keeping the current documents. */
async function stopPendingNavigations(context) {
  await Promise.all(context.pages().map(async (page) => {
    try {
      const client = await context.newCDPSession(page);
      await client.send('Page.stopLoading');
      await client.detach();
    } catch (_) {
      // The page is already closed.
    }
  }));
}

async function installReadOnlyGuard(page, {
  mode = 'strict',
  allowPostUrlPatterns = [],
  isNavigationAllowed = null,
  timeoutMs = 30000,
} = {}) {
  const stats = {
    mode,
    blockedRequests: [],
  };
  // Grants let a scenario step send specific writes a limited number of times.
  let grants = [];
  let violation = null;
  const grantApi = {
    openGrants(list) {
      grants = list.map((grant) => ({ ...grant, left: grant.max }));
    },
    closeGrants() {
      grants = [];
    },
    takeViolation() {
      const found = violation;
      violation = null;
      return found;
    },
  };
  const useGrant = (method, url) => {
    if (grants.length === 0) return false;
    const { origin, pathname } = new URL(url);
    const grant = grants.find((g) => g.left > 0 && g.method === method && g.origin === origin && g.path === pathname);
    if (!grant) return false;
    grant.left -= 1;
    return true;
  };

  if (mode === 'off') {
    return {
      stats,
      ...grantApi,
      async disable() {},
    };
  }

  const routeHandler = async (route) => {
    const request = route.request();
    const method = request.method().toUpperCase();
    const url = request.url();

    if (isNavigationAllowed && isMainFrameNavigation(request) && !isNavigationAllowed(url)) {
      violation = `Blocked navigation to a host that is not allowed: ${url}`;
      await route.abort('blockedbyclient');
      return;
    }

    if (mode === 'strict' && MUTATING_METHODS.has(method)) {
      if (useGrant(method, url)) {
        const problem = await forwardGrantedWrite(route, {
          isNavigationAllowed: isNavigationAllowed || (() => true),
          timeoutMs,
        });
        if (problem) violation = problem;
        return;
      }
      if (method === 'POST' && matchesAllowPattern(url, allowPostUrlPatterns)) {
        await route.continue();
        return;
      }
      stats.blockedRequests.push({ method, url, resourceType: request.resourceType() });
      if (isNavigationAllowed && isMainFrameNavigation(request)) {
        violation = `Blocked a write request that this step does not allow: ${method} ${url}`;
      }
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
    ...grantApi,
    async disable() {
      if (!active) return;
      active = false;
      // Removing the route never finishes while a navigation waits for a server that does not answer.
      await stopPendingNavigations(context);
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
        `Playwright Chromium browser is not installed. Run "npx kwcag-a11y-audit install-browser". (${message})`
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
  trackMainDocument,
  installReadOnlyGuard,
  enableFormSubmitGuard,
  disableFormSubmitGuard,
  launchBrowserSession,
};
