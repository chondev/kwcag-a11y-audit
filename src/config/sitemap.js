'use strict';

const fs = require('node:fs');
const path = require('node:path');

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

function parseSitemapXml(xml) {
  const source = String(xml || '');
  const isIndex = /<\s*(?:[a-z0-9_-]+:)?sitemapindex\b/i.test(source);
  const locs = [];
  const locRe = /<\s*(?:[a-z0-9_-]+:)?loc\s*>([\s\S]*?)<\s*\/\s*(?:[a-z0-9_-]+:)?loc\s*>/gi;

  let match;
  while ((match = locRe.exec(source)) !== null) {
    const raw = match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1');
    const loc = decodeXmlEntities(raw);
    if (loc) locs.push(loc);
  }

  return {
    type: isIndex ? 'sitemapindex' : 'urlset',
    locs,
  };
}

async function readSitemapSource(source, { baseDir = process.cwd(), timeoutMs = 15000 } = {}) {
  if (/^https?:\/\//i.test(source)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(source, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Failed to fetch sitemap "${source}": HTTP ${response.status}`);
      }
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  const resolved = path.resolve(baseDir, source);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Sitemap file not found: ${resolved}`);
  }
  return fs.readFileSync(resolved, 'utf8');
}

function matchesFilter(url, patterns = []) {
  return patterns.some((p) => (p instanceof RegExp ? p.test(url) : String(url).includes(String(p))));
}

async function loadSitemapUrls(sitemapInput, options = {}) {
  const cfg = typeof sitemapInput === 'string'
    ? { url: sitemapInput }
    : (sitemapInput || {});
  if (!cfg.url) {
    throw new Error('Sitemap configuration requires a "url" (HTTP URL or local XML file path).');
  }

  const baseDir = options.baseDir || process.cwd();
  const timeoutMs = options.timeoutMs || 15000;
  const maxDepth = cfg.maxDepth ?? 2;
  const maxUrls = cfg.maxUrls ?? options.maxUrls ?? Infinity;
  const include = Array.isArray(cfg.include) ? cfg.include : [];
  const exclude = Array.isArray(cfg.exclude) ? cfg.exclude : [];

  const collected = [];
  const visitedSitemaps = new Set();
  const seenUrls = new Set();

  async function walk(source, depth) {
    if (visitedSitemaps.has(source) || collected.length >= maxUrls) return;
    visitedSitemaps.add(source);

    const xml = await readSitemapSource(source, { baseDir, timeoutMs });
    const parsed = parseSitemapXml(xml);

    if (parsed.type === 'sitemapindex' && depth < maxDepth) {
      for (const childLoc of parsed.locs) {
        if (collected.length >= maxUrls) break;
        await walk(childLoc, depth + 1);
      }
      return;
    }

    for (const loc of parsed.locs) {
      if (collected.length >= maxUrls) break;
      if (seenUrls.has(loc)) continue;
      if (include.length > 0 && !matchesFilter(loc, include)) continue;
      if (exclude.length > 0 && matchesFilter(loc, exclude)) continue;
      seenUrls.add(loc);
      collected.push(loc);
    }
  }

  await walk(cfg.url, 0);
  return collected;
}

module.exports = {
  decodeXmlEntities,
  parseSitemapXml,
  loadSitemapUrls,
};
