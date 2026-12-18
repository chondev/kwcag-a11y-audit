'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { launchBrowserSession, installReadOnlyGuard } = require('./browser');
const { loadSitemapUrls } = require('../config/sitemap');

const STATIC_ASSET_RE = /\.(?:pdf|zip|rar|7z|tar|gz|jpg|jpeg|png|gif|svg|webp|ico|bmp|css|js|mjs|cjs|map|woff|woff2|ttf|otf|eot|mp3|mp4|wav|avi|mov|webm|xls|xlsx|doc|docx|ppt|pptx|hwp|hwpx|csv|xml|json)$/i;
const IGNORED_PROTOCOL_RE = /^(?:mailto:|tel:|javascript:|data:|blob:|about:)/i;
const DYNAMIC_ROUTE_RE = /(?:^|\/):[^/]+|\*/;

function isHashRouteFragment(hash) {
  return typeof hash === 'string' && /^#\//.test(hash);
}

function normalizeDiscoveredUrl(rawHref, currentUrl, baseOrigin) {
  const trimmed = String(rawHref || '').trim();
  if (!trimmed || IGNORED_PROTOCOL_RE.test(trimmed)) return null;
  if (trimmed === '#' || (trimmed.startsWith('#') && !trimmed.startsWith('#/'))) return null;

  let parsed;
  try {
    parsed = new URL(trimmed, currentUrl);
  } catch (_) {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (baseOrigin && parsed.origin !== baseOrigin) return null;

  const targetPath = isHashRouteFragment(parsed.hash)
    ? parsed.hash.slice(1).split('?')[0]
    : parsed.pathname;
  if (STATIC_ASSET_RE.test(targetPath)) return null;

  if (!isHashRouteFragment(parsed.hash)) {
    parsed.hash = '';
  }

  return parsed.toString();
}

function isDynamicRoutePath(routePath) {
  return DYNAMIC_ROUTE_RE.test(String(routePath || ''));
}

function normalizeRoutePath(routePath) {
  const raw = String(routePath || '').trim();
  if (!raw || raw === '/') return '/';
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function resolveRouterPath(routePath, { entryUrl, routingMode = 'history', routerBase = '/' } = {}) {
  const normalizedPath = normalizeRoutePath(routePath);
  const dynamic = isDynamicRoutePath(normalizedPath);
  const parsed = new URL(entryUrl);

  let fullUrl;
  if (routingMode === 'hash') {
    fullUrl = `${parsed.origin}${parsed.pathname}#${normalizedPath}`;
  } else {
    let base = String(routerBase || '/').trim();
    if (!base.startsWith('/')) base = `/${base}`;
    if (base.endsWith('/') && base.length > 1) base = base.slice(0, -1);
    const joined = base === '/'
      ? normalizedPath
      : (normalizedPath === '/' ? `${base}/` : `${base}${normalizedPath}`);
    fullUrl = `${parsed.origin}${joined}`;
  }

  return {
    url: fullUrl,
    routePath: normalizedPath,
    dynamic,
  };
}

function inspectPageForDiscoveryInPage() {
  const roots = [
    document.querySelector('#app'),
    document.querySelector('#root'),
    document.querySelector('#__next'),
    document.querySelector('#__nuxt'),
    ...Array.from(document.body ? document.body.children : []),
  ].filter(Boolean);

  let framework = 'unknown';
  let routingMode = location.hash.startsWith('#/') ? 'hash' : 'mpa';
  let routerBase = '/';
  const routerRoutes = [];
  const seenRoutePaths = new Set();

  function addRoute(p, name = null, source = 'vue-router') {
    if (typeof p !== 'string' || !p.trim()) return;
    const norm = p.startsWith('/') ? p : `/${p}`;
    if (seenRoutePaths.has(norm)) return;
    seenRoutePaths.add(norm);
    routerRoutes.push({ path: norm, name: name || null, source });
  }

  // 1. Vue 3 detection
  for (const root of roots) {
    const app = root.__vue_app__;
    if (!app) continue;
    framework = window.__NUXT__ ? 'nuxt' : 'vue3';
    routingMode = location.hash.startsWith('#/') ? 'hash' : 'history';
    const router = app.config?.globalProperties?.$router;
    if (router) {
      const histBase = router.options?.history?.base || '';
      if (typeof histBase === 'string' && histBase.includes('#')) {
        routingMode = 'hash';
        routerBase = histBase.split('#')[0] || '/';
      } else if (typeof histBase === 'string' && histBase) {
        routerBase = histBase;
      }
      if (typeof router.getRoutes === 'function') {
        try {
          for (const r of router.getRoutes()) {
            if (r && typeof r.path === 'string') {
              addRoute(r.path, r.name ? String(r.name) : null, 'vue-router');
            }
          }
        } catch (_) {}
      }
    }
    break;
  }

  // 2. Vue 2 detection
  if (framework === 'unknown') {
    for (const root of roots) {
      const vm = root.__vue__;
      if (!vm) continue;
      framework = window.__NUXT__ ? 'nuxt' : 'vue2';
      const router = vm.$router;
      if (router) {
        routingMode = router.mode === 'hash' || location.hash.startsWith('#/') ? 'hash' : 'history';
        if (typeof router.options?.base === 'string' && router.options.base) {
          routerBase = router.options.base;
        }
        const walkVue2 = (routes, prefix = '') => {
          if (!Array.isArray(routes)) return;
          for (const r of routes) {
            if (!r || typeof r.path !== 'string') continue;
            const joined = r.path.startsWith('/')
              ? r.path
              : `${prefix.replace(/\/$/, '')}/${r.path}`.replace(/\/+/g, '/');
            addRoute(joined || '/', r.name ? String(r.name) : null, 'vue-router');
            if (Array.isArray(r.children) && r.children.length > 0) {
              walkVue2(r.children, joined);
            }
          }
        };
        try {
          walkVue2(router.options?.routes || []);
        } catch (_) {}
      }
      break;
    }
  }

  // 3. React / Next.js / React Router v7 / Remix detection
  if (framework === 'unknown') {
    if (window.__NEXT_DATA__) {
      framework = 'next';
      routingMode = 'history';
    } else if (window.__reactRouterManifest || window.__remixManifest) {
      framework = 'react-router';
      routingMode = 'history';
      const manifest = window.__reactRouterManifest || window.__remixManifest;
      const routeMap = manifest?.routes || {};
      const buildPath = (routeObj) => {
        if (!routeObj) return '';
        const parentPath = routeObj.parentId ? buildPath(routeMap[routeObj.parentId]) : '';
        const seg = routeObj.path ? String(routeObj.path) : '';
        if (!seg) return parentPath || '/';
        return `${parentPath.replace(/\/$/, '')}/${seg.replace(/^\//, '')}`;
      };
      for (const key of Object.keys(routeMap)) {
        const entry = routeMap[key];
        if (entry && (entry.index || entry.path)) {
          addRoute(buildPath(entry) || '/', entry.id || null, 'react-router');
        }
      }
    } else {
      const hasReactRoot = Boolean(document.querySelector('[data-reactroot]'))
        || roots.some((root) => Object.keys(root).some((k) => /^__react(?:Container|Fiber)\$/.test(k)));
      if (hasReactRoot) {
        framework = 'react';
        routingMode = location.hash.startsWith('#/') ? 'hash' : 'history';
      }
    }
  }

  const hrefs = Array.from(document.querySelectorAll('a[href]'))
    .map((a) => a.getAttribute('href') || '')
    .filter(Boolean);

  const visibleButtons = Array.from(document.querySelectorAll('button, [role="button"]')).filter((btn) => {
    if (btn.closest('a[href]')) return false;
    const cs = getComputedStyle(btn);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = btn.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }).length;

  return {
    finalUrl: location.href,
    title: document.title || '',
    framework,
    routingMode,
    routerBase,
    routerRoutes,
    hrefs,
    buttonCount: visibleButtons,
  };
}

function buildDiscoveryNotices(result) {
  const notices = [];
  if (result.framework === 'react') {
    notices.push(
      'React CSR 앱이 감지되었습니다. <a href>/<Link> 외에 버튼 클릭(navigate)으로 이동하는 경로는 수동으로 URL 목록에 추가해 주세요.'
    );
  }
  if (result.dynamicRoutes.length > 0) {
    notices.push(
      `동적 파라미터 경로 ${result.dynamicRoutes.length}건이 제외되었습니다. 실제 ID/파라미터 값으로 치환해 필요한 경로만 추가하세요.`
    );
  }
  if (
    result.urls.length <= 1
    && result.stats.buttonCount >= 2
    && result.stats.bySource['vue-router'] === undefined
  ) {
    notices.push(
      `링크(<a href>)는 적고 버튼(${result.stats.buttonCount}개)이 많습니다. 클릭으로 이동하는 SPA 화면이나 모달은 URL 목록 또는 beforeAudit 훅으로 추가해 주세요.`
    );
  }
  if (result.framework === 'vue3' || result.framework === 'vue2') {
    notices.push(
      'Vue Router 정적 라우트를 자동 수집했습니다. 직종 선택·모달 열기/닫기 등 동일 URL 내 상태 화면은 a11y.config.js의 beforeAudit 훅으로 점검할 수 있습니다.'
    );
  }
  return notices;
}

async function discoverUrls(entryUrl, options = {}) {
  const maxUrls = Number.isInteger(options.maxUrls) && options.maxUrls > 0 ? options.maxUrls : 50;
  const depth = Number.isInteger(options.depth) && options.depth >= 1 ? options.depth : 1;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 30000;
  const networkIdleTimeoutMs = Number(options.networkIdleTimeoutMs) > 0 ? Number(options.networkIdleTimeoutMs) : 10000;
  const readOnlyGuard = options.readOnlyGuard || 'strict';
  const allowPostUrlPatterns = Array.isArray(options.allowPostUrlPatterns) ? options.allowPostUrlPatterns : [];
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

  const parsedEntry = new URL(entryUrl);
  const baseOrigin = parsedEntry.origin;

  const discovered = new Map();
  const dynamicRoutes = [];
  const seenDynamic = new Set();

  function recordUrl(url, meta) {
    if (!url || discovered.has(url)) return false;
    if (discovered.size >= maxUrls) return false;
    discovered.set(url, { url, ...meta });
    return true;
  }

  const session = await launchBrowserSession({
    viewportConfig: options.viewport || { width: 1400, height: 900 },
    auth: options.auth || { type: 'none' },
    headless: options.headless !== false,
  });

  const guard = await installReadOnlyGuard(session.page, {
    mode: readOnlyGuard,
    allowPostUrlPatterns,
  });

  let framework = 'unknown';
  let routingMode = 'mpa';
  let finalUrl = entryUrl;
  let buttonCount = 0;
  let linkCount = 0;
  let visitedPages = 0;

  try {
    const queue = [{ url: entryUrl, level: 1 }];
    const visited = new Set();

    while (queue.length > 0 && discovered.size < maxUrls) {
      const current = queue.shift();
      if (visited.has(current.url)) continue;
      visited.add(current.url);

      if (onProgress) {
        onProgress({ url: current.url, level: current.level, visited: visited.size });
      }

      try {
        await session.page.goto(current.url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
        await session.page.waitForLoadState('networkidle', { timeout: networkIdleTimeoutMs }).catch(() => {});
      } catch (_) {
        continue;
      }

      visitedPages += 1;
      const snap = await session.page.evaluate(inspectPageForDiscoveryInPage);

      if (visitedPages === 1) {
        finalUrl = snap.finalUrl || current.url;
        framework = snap.framework;
        routingMode = snap.routingMode;
        buttonCount = snap.buttonCount;
        recordUrl(finalUrl, { source: 'entry', title: snap.title || null });

        for (const r of snap.routerRoutes || []) {
          const resolved = resolveRouterPath(r.path, {
            entryUrl: finalUrl,
            routingMode: snap.routingMode,
            routerBase: snap.routerBase,
          });
          if (resolved.dynamic) {
            if (!seenDynamic.has(resolved.url)) {
              seenDynamic.add(resolved.url);
              dynamicRoutes.push({
                url: resolved.url,
                routePath: resolved.routePath,
                source: r.source || 'router',
              });
            }
          } else {
            recordUrl(resolved.url, {
              source: r.source || 'router',
              routePath: resolved.routePath,
              routeName: r.name || null,
            });
          }
        }
      }

      for (const href of snap.hrefs || []) {
        const normalized = normalizeDiscoveredUrl(href, snap.finalUrl || current.url, baseOrigin);
        if (!normalized) continue;
        linkCount += 1;
        const added = recordUrl(normalized, { source: 'link' });
        if (added && current.level < depth && !visited.has(normalized)) {
          queue.push({ url: normalized, level: current.level + 1 });
        }
      }
    }
  } finally {
    await guard.disable();
    await session.close();
  }

  if (options.sitemap) {
    const smUrls = await loadSitemapUrls(options.sitemap, {
      baseDir: options.baseDir || process.cwd(),
      timeoutMs,
      maxUrls,
    });
    for (const smUrl of smUrls) {
      const normalized = normalizeDiscoveredUrl(smUrl, finalUrl, baseOrigin);
      if (normalized) {
        recordUrl(normalized, { source: 'sitemap' });
      }
    }
  }

  const urls = Array.from(discovered.values());
  const bySource = {};
  for (const item of urls) {
    bySource[item.source] = (bySource[item.source] || 0) + 1;
  }

  const result = {
    entryUrl,
    finalUrl,
    origin: baseOrigin,
    framework,
    routingMode,
    urls,
    dynamicRoutes,
    stats: {
      visitedPages,
      totalUrls: urls.length,
      bySource,
      buttonCount,
      linkCount,
    },
    notices: [],
  };
  result.notices = buildDiscoveryNotices(result);
  return result;
}

const FRAMEWORK_LABELS = Object.freeze({
  vue3: 'Vue 3',
  vue2: 'Vue 2',
  nuxt: 'Nuxt',
  react: 'React',
  'react-router': 'React Router / Remix',
  next: 'Next.js',
  unknown: '일반 웹 / 미감지',
});

function formatDiscoveredUrlsFile(result) {
  const lines = [
    '# kwcag-a11y-audit discover 결과',
    `# 진입 URL: ${result.entryUrl}`,
    `# 감지된 프레임워크: ${FRAMEWORK_LABELS[result.framework] || result.framework} (${result.routingMode})`,
    `# 발견된 URL: ${result.urls.length}건 (검토 후 제외할 URL은 삭제하거나 앞에 # 을 붙이세요)`,
    '#',
  ];

  for (const item of result.urls) {
    lines.push(item.url);
  }

  if (result.dynamicRoutes && result.dynamicRoutes.length > 0) {
    lines.push('');
    lines.push('# [동적 경로 - 실제 파라미터 값으로 치환 후 주석(#) 해제]');
    for (const dyn of result.dynamicRoutes) {
      lines.push(`# ${dyn.url}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

function writeDiscoveredUrlsFile(result, outFile) {
  const resolved = path.resolve(outFile);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, formatDiscoveredUrlsFile(result), 'utf8');
  return resolved;
}

function formatDiscoverySummary(result, { outFile = null } = {}) {
  const lines = [];
  lines.push('=== kwcag-a11y-audit 화면(URL) 탐색 결과 ===');
  lines.push(`- 진입 URL: ${result.entryUrl}`);
  if (result.finalUrl && result.finalUrl !== result.entryUrl) {
    lines.push(`- 최종 URL: ${result.finalUrl}`);
  }
  lines.push(`- 프레임워크: ${FRAMEWORK_LABELS[result.framework] || result.framework} (라우팅: ${result.routingMode})`);
  lines.push(`- 발견된 URL: ${result.urls.length}건 (방문 페이지 ${result.stats.visitedPages}건)`);
  lines.push('');

  result.urls.forEach((item, idx) => {
    lines.push(`  ${idx + 1}. [${item.source}] ${item.url}`);
  });

  if (result.dynamicRoutes.length > 0) {
    lines.push('');
    lines.push(`동적 파라미터 경로 (${result.dynamicRoutes.length}건 - 자동 제외):`);
    for (const dyn of result.dynamicRoutes) {
      lines.push(`  - [${dyn.source}] ${dyn.url}`);
    }
  }

  if (result.notices.length > 0) {
    lines.push('');
    lines.push('안내:');
    for (const notice of result.notices) {
      lines.push(`  * ${notice}`);
    }
  }

  if (outFile) {
    lines.push('');
    lines.push(`저장된 URL 목록: ${outFile}`);
    lines.push('목록을 확인·수정한 뒤 아래 명령으로 점검을 실행하세요:');
    lines.push(`  kwcag-audit "${outFile}" --format json,markdown,html`);
  }

  return lines.join('\n');
}

module.exports = {
  discoverUrls,
  normalizeDiscoveredUrl,
  isDynamicRoutePath,
  resolveRouterPath,
  formatDiscoveredUrlsFile,
  writeDiscoveredUrlsFile,
  formatDiscoverySummary,
};
