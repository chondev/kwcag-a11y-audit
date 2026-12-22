'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createDefaultConfig, STANDARDS, PROFILES } = require('./defaults');
const { loadSitemapUrls } = require('./sitemap');
const { validateScenarios, selectScenarios } = require('./scenarios');

const VALID_FAIL_ON = new Set(['defect', 'review', 'none']);
const VALID_READ_ONLY_GUARDS = new Set(['strict', 'navigation-only', 'off']);
const VALID_AUTH_TYPES = new Set(['none', 'storageState', 'custom']);
const VALID_FORMATS = new Set(['json', 'markdown', 'md', 'html']);
const VALID_STANDARDS = new Set(Object.keys(STANDARDS));
const VALID_PROFILES = new Set(Object.keys(PROFILES));

function isHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

function loadConfigFile(configPath, cwd = process.cwd()) {
  const resolved = path.resolve(cwd, configPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Config file not found: ${resolved}`);
  }
  const ext = path.extname(resolved).toLowerCase();
  let loaded;
  if (ext === '.json') {
    loaded = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } else {
    delete require.cache[resolved];
    loaded = require(resolved);
    if (loaded && loaded.__esModule && loaded.default) {
      loaded = loaded.default;
    }
  }
  if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
    throw new Error(`Config file must export an object: ${resolved}`);
  }
  return { config: loaded, configDir: path.dirname(resolved), configFile: resolved };
}

function loadUrlListFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  let skipLoginDirective = false;
  const entries = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      if (trimmed.toLowerCase() === '# skiplogin') {
        skipLoginDirective = true;
      }
      continue;
    }
    entries.push(trimmed);
  }

  return { entries, skipLoginDirective };
}

function resolveSingleUrl(entry, baseUrl) {
  if (typeof entry === 'object' && entry !== null) {
    if (!entry.url || typeof entry.url !== 'string') {
      throw new Error('URL entry object must include a string "url" property.');
    }
    if (entry.beforeAudit !== undefined && typeof entry.beforeAudit !== 'function') {
      throw new Error(`URL entry "beforeAudit" must be a function for "${entry.url}".`);
    }
    if (entry.afterAudit !== undefined && typeof entry.afterAudit !== 'function') {
      throw new Error(`URL entry "afterAudit" must be a function for "${entry.url}".`);
    }
    const resolved = resolveSingleUrl(entry.url, baseUrl);
    return {
      url: resolved.url,
      phase: entry.phase === 'pre-login' ? 'pre-login' : 'main',
      ...(entry.name ? { name: String(entry.name) } : {}),
      ...(entry.beforeAudit ? { beforeAudit: entry.beforeAudit } : {}),
      ...(entry.afterAudit ? { afterAudit: entry.afterAudit } : {}),
    };
  }

  const trimmed = String(entry).trim();
  if (isHttpUrl(trimmed)) {
    return { url: trimmed, phase: 'main' };
  }
  if (!baseUrl) {
    throw new Error(`Relative URL "${trimmed}" requires "baseUrl" to be configured.`);
  }
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const relative = trimmed.startsWith('/') ? trimmed : trimmed;
  return { url: new URL(relative, normalizedBase).toString(), phase: 'main' };
}

function looksLikeLocalFile(entry, baseDir) {
  if (typeof entry !== 'string') return false;
  const trimmed = entry.trim();
  if (!trimmed || isHttpUrl(trimmed)) return false;
  if (/^\.\.?[/\\]/.test(trimmed)) {
    return true;
  }
  if (/^[A-Za-z]:[/\\]/.test(trimmed)) {
    return true;
  }
  if (/\.(txt|urls)$/i.test(trimmed)) {
    const candidate = path.resolve(baseDir, trimmed);
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  }
  return false;
}

function looksLikeSitemap(entry) {
  if (typeof entry !== 'string') return false;
  return /\.xml(\?.*)?$/i.test(entry.trim());
}

function loadPlugins(pluginsInput = [], baseDir = process.cwd()) {
  if (!Array.isArray(pluginsInput) || pluginsInput.length === 0) return [];
  const loaded = [];

  for (const item of pluginsInput) {
    let mod = item;
    if (typeof item === 'string') {
      const resolved = path.resolve(baseDir, item);
      if (!fs.existsSync(resolved)) {
        throw new Error(`Plugin file not found: ${resolved}`);
      }
      delete require.cache[resolved];
      mod = require(resolved);
    }

    if (Array.isArray(mod)) {
      loaded.push(...mod);
    } else if (mod && typeof mod === 'object' && mod.auditor && typeof mod.auditor === 'object') {
      loaded.push(mod.auditor);
    } else if (mod && typeof mod === 'object') {
      loaded.push(mod);
    } else {
      throw new Error('Plugin entry must be an auditor object, { auditor }, array, or module path.');
    }
  }

  return loaded;
}

async function resolveUrls(urlsInput, { baseUrl = null, baseDir = process.cwd(), maxUrls } = {}) {
  let raw = urlsInput;
  if (typeof raw === 'function') {
    raw = await raw({ baseUrl, baseDir });
  }
  if (typeof raw === 'string') {
    raw = [raw];
  }
  if (!Array.isArray(raw)) {
    throw new Error('"urls" must be a URL string, an array, or a function returning an array.');
  }

  const resolved = [];
  let skipLoginDirective = false;

  for (const item of raw) {
    if (looksLikeSitemap(item)) {
      const sitemapUrls = await loadSitemapUrls(item, { baseDir, maxUrls });
      for (const smUrl of sitemapUrls) {
        resolved.push(resolveSingleUrl(smUrl, baseUrl));
      }
    } else if (looksLikeLocalFile(item, baseDir)) {
      const filePath = path.resolve(baseDir, item);
      if (!fs.existsSync(filePath)) {
        throw new Error(`URL list file not found: ${filePath}`);
      }
      const parsed = loadUrlListFile(filePath);
      if (parsed.skipLoginDirective) skipLoginDirective = true;
      for (const lineEntry of parsed.entries) {
        resolved.push(resolveSingleUrl(lineEntry, baseUrl));
      }
    } else {
      resolved.push(resolveSingleUrl(item, baseUrl));
    }
  }

  return { urls: resolved, skipLoginDirective };
}

function normalizeFormats(formats) {
  if (!Array.isArray(formats) || formats.length === 0) {
    return ['json', 'markdown'];
  }
  const out = [];
  for (const fmt of formats) {
    const key = String(fmt).trim().toLowerCase();
    if (!VALID_FORMATS.has(key)) {
      throw new Error(`Unsupported report format: "${fmt}". Allowed: json, markdown, html`);
    }
    const canonical = key === 'md' ? 'markdown' : key;
    if (!out.includes(canonical)) out.push(canonical);
  }
  return out;
}

function mergeViewports(baseViewports, fileViewports, overrideViewports, cliOptions, isSingleUrlMode) {
  const hasExplicitViewports = Boolean(fileViewports || overrideViewports);
  const merged = hasExplicitViewports
    ? {
      ...(fileViewports || {}),
      ...(overrideViewports || {}),
    }
    : {
      ...(baseViewports || {}),
    };

  if (cliOptions.allViewports) {
    return {
      ...(baseViewports || {}),
      ...merged,
    };
  }
  if (cliOptions.mobile && !cliOptions.desktop) {
    const mobileProfile = merged.mobile || baseViewports?.mobile || { device: 'iPhone 12' };
    return {
      mobile: typeof cliOptions.mobile === 'string'
        ? { device: cliOptions.mobile }
        : { ...mobileProfile },
    };
  }
  if (cliOptions.desktop && !cliOptions.mobile) {
    return {
      desktop: { ...(merged.desktop || baseViewports?.desktop || { width: 1400, height: 900 }) },
    };
  }
  if (isSingleUrlMode && !hasExplicitViewports) {
    return {
      desktop: { ...(merged.desktop || { width: 1400, height: 900 }) },
    };
  }
  return merged;
}

function validateConfig(config) {
  if (!VALID_STANDARDS.has(config.standard)) {
    throw new Error(`Invalid standard: "${config.standard}". Allowed: ${[...VALID_STANDARDS].join(', ')}`);
  }
  if (!VALID_PROFILES.has(config.profile)) {
    throw new Error(`Invalid profile: "${config.profile}". Allowed: ${[...VALID_PROFILES].join(', ')}`);
  }
  if (!VALID_FAIL_ON.has(config.options.failOn)) {
    throw new Error(`Invalid options.failOn: "${config.options.failOn}". Allowed: defect, review, none`);
  }
  if (!VALID_READ_ONLY_GUARDS.has(config.options.readOnlyGuard)) {
    throw new Error(
      `Invalid options.readOnlyGuard: "${config.options.readOnlyGuard}". Allowed: strict, navigation-only, off`
    );
  }
  if (!VALID_AUTH_TYPES.has(config.auth.type)) {
    throw new Error(`Invalid auth.type: "${config.auth.type}". Allowed: none, storageState, custom`);
  }
  if (typeof config.options.timeoutMs !== 'number' || config.options.timeoutMs <= 0) {
    throw new Error('options.timeoutMs must be a positive number.');
  }
  const viewportKeys = Object.keys(config.viewports || {});
  if (viewportKeys.length === 0) {
    throw new Error('At least one viewport must be configured.');
  }
  if (config.beforeAudit != null && typeof config.beforeAudit !== 'function') {
    throw new Error('config.beforeAudit must be a function.');
  }
  if (config.afterAudit != null && typeof config.afterAudit !== 'function') {
    throw new Error('config.afterAudit must be a function.');
  }
}

async function loadConfig({
  configPath = null,
  cliOptions = {},
  overrides = {},
  cwd = process.cwd(),
} = {}) {
  const defaults = createDefaultConfig();
  let fileConfig = {};
  let configDir = cwd;
  let resolvedConfigFile = null;

  if (configPath) {
    const loaded = loadConfigFile(configPath, cwd);
    fileConfig = loaded.config;
    configDir = loaded.configDir;
    resolvedConfigFile = loaded.configFile;
  }

  const cliUrls = Array.isArray(cliOptions.urls) && cliOptions.urls.length > 0
    ? cliOptions.urls
    : null;
  const sitemapInput = cliOptions.sitemap ?? overrides.sitemap ?? fileConfig.sitemap ?? null;
  const isSingleUrlMode = Boolean((cliUrls || cliOptions.sitemap) && !configPath);

  const baseUrl = cliOptions.baseUrl ?? overrides.baseUrl ?? fileConfig.baseUrl ?? defaults.baseUrl;
  const outputDir = path.resolve(
    cwd,
    cliOptions.outputDir ?? overrides.outputDir ?? fileConfig.outputDir ?? defaults.outputDir
  );

  const rawPlugins = [
    ...(Array.isArray(fileConfig.plugins) ? fileConfig.plugins : []),
    ...(Array.isArray(overrides.plugins) ? overrides.plugins : []),
  ];
  const plugins = loadPlugins(rawPlugins, configDir);

  const standard = String(
    cliOptions.standard ?? overrides.standard ?? fileConfig.standard ?? defaults.standard
  ).trim().toLowerCase();
  const profile = String(
    cliOptions.profile ?? overrides.profile ?? fileConfig.profile ?? defaults.profile
  ).trim().toLowerCase();

  const standardPreset = STANDARDS[standard];
  const profilePreset = PROFILES[profile];

  const checksInput = cliOptions.checks
    ?? overrides.checks
    ?? fileConfig.checks
    ?? (profilePreset ? profilePreset.checks : defaults.checks);
  const checks = Array.isArray(checksInput) ? [...checksInput] : [];
  if (!cliOptions.checks) {
    for (const plugin of plugins) {
      if (plugin?.id && !checks.includes(plugin.id)) {
        checks.push(plugin.id);
      }
    }
  }

  const options = {
    ...defaults.options,
    ...(profilePreset ? profilePreset.options : {}),
    ...(fileConfig.options || {}),
    ...(overrides.options || {}),
    ...(cliOptions.options || {}),
  };
  if (options.baseline && !path.isAbsolute(options.baseline)) {
    const baselineBaseDir = cliOptions.options?.baseline ? cwd : configDir;
    options.baseline = path.resolve(baselineBaseDir, options.baseline);
  }
  // An explicit checks list overrides the profile; only an equally explicit withContrast extends it.
  const checksExplicit = Boolean(cliOptions.checks ?? overrides.checks ?? fileConfig.checks);
  const contrastExplicit = cliOptions.checks
    ? cliOptions.options?.withContrast
    : (cliOptions.options?.withContrast ?? overrides.options?.withContrast ?? fileConfig.options?.withContrast);
  if (options.withContrast && (!checksExplicit || contrastExplicit) && !checks.includes('contrast')) {
    checks.push('contrast');
  }
  if (checks.includes('contrast') && !checks.includes('axe')) {
    checks.unshift('axe');
  }
  options.formats = normalizeFormats(options.formats);

  const auth = {
    ...defaults.auth,
    ...(fileConfig.auth || {}),
    ...(overrides.auth || {}),
    ...(cliOptions.auth || {}),
  };
  if (auth.storageStatePath && !path.isAbsolute(auth.storageStatePath)) {
    auth.storageStatePath = path.resolve(configDir, auth.storageStatePath);
  }

  const rules = {
    ...defaults.rules,
    ...(standardPreset ? { axeTags: [...standardPreset.axeTags] } : {}),
    ...(fileConfig.rules || {}),
    ...(overrides.rules || {}),
    ...(cliOptions.rules || {}),
  };

  const viewports = mergeViewports(
    defaults.viewports,
    fileConfig.viewports,
    overrides.viewports,
    cliOptions,
    isSingleUrlMode
  );

  const scenarios = validateScenarios(overrides.scenarios ?? fileConfig.scenarios ?? []);
  const scenarioIds = [].concat(cliOptions.scenario ?? overrides.scenario ?? []);
  const isScenarioMode = scenarioIds.length > 0;
  if (isScenarioMode && (cliUrls || cliOptions.sitemap)) {
    throw new Error('--scenario cannot be combined with target URLs or --sitemap.');
  }

  const rawUrls = isScenarioMode ? [] : cliUrls ?? overrides.urls ?? fileConfig.urls ?? defaults.urls;
  const maxUrls = cliOptions.maxUrls ?? overrides.maxUrls;
  const { urls, skipLoginDirective } = await resolveUrls(rawUrls, {
    baseUrl,
    baseDir: cliUrls ? cwd : configDir,
    maxUrls,
  });

  if (sitemapInput && !isScenarioMode) {
    const smUrls = await loadSitemapUrls(sitemapInput, {
      baseDir: cliOptions.sitemap ? cwd : configDir,
      timeoutMs: options.timeoutMs,
      maxUrls,
    });
    const seen = new Set(urls.map((u) => u.url));
    for (const smUrl of smUrls) {
      if (!seen.has(smUrl)) {
        seen.add(smUrl);
        urls.push({ url: smUrl, phase: 'main' });
      }
    }
  }

  if (skipLoginDirective && !cliOptions.forceAuth) {
    auth.skipLogin = true;
  }

  const beforeAudit = overrides.beforeAudit ?? fileConfig.beforeAudit ?? defaults.beforeAudit;
  const afterAudit = overrides.afterAudit ?? fileConfig.afterAudit ?? defaults.afterAudit;

  const merged = {
    baseUrl,
    urls,
    scenarios,
    sitemap: sitemapInput,
    plugins,
    beforeAudit,
    afterAudit,
    standard,
    profile,
    outputDir,
    viewports,
    checks,
    options,
    auth,
    rules,
    meta: {
      configFile: resolvedConfigFile,
      configDir,
      cwd,
    },
  };

  validateConfig(merged);
  merged.selectedScenarios = isScenarioMode
    ? selectScenarios(scenarios, scenarioIds, {
      baseUrl,
      readOnlyGuard: options.readOnlyGuard,
      viewports,
      forceViewports: Boolean(cliOptions.mobile || cliOptions.desktop || cliOptions.allViewports),
    })
    : [];
  return merged;
}

module.exports = {
  loadConfig,
  loadConfigFile,
  loadUrlListFile,
  resolveUrls,
  normalizeFormats,
};
