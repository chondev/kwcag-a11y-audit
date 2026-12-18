'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeDiscoveredUrl,
  isDynamicRoutePath,
  resolveRouterPath,
  formatDiscoveredUrlsFile,
  writeDiscoveredUrlsFile,
  formatDiscoverySummary,
} = require('../../src/core/discover');
const { loadUrlListFile } = require('../../src/config/load-config');

describe('discover pure helpers', () => {
  it('normalizes same-origin HTML and hash-route URLs while filtering assets and non-http links', () => {
    const base = 'https://example.com/app/index.html#/';
    const origin = 'https://example.com';

    assert.equal(normalizeDiscoveredUrl('#/login', base, origin), 'https://example.com/app/index.html#/login');
    assert.equal(normalizeDiscoveredUrl('/about#section-1', base, origin), 'https://example.com/about');
    assert.equal(normalizeDiscoveredUrl('#main-content', base, origin), null);
    assert.equal(normalizeDiscoveredUrl('mailto:test@example.com', base, origin), null);
    assert.equal(normalizeDiscoveredUrl('javascript:void(0)', base, origin), null);
    assert.equal(normalizeDiscoveredUrl('https://other.example.org/page', base, origin), null);
    assert.equal(normalizeDiscoveredUrl('/files/guide.pdf', base, origin), null);
    assert.equal(normalizeDiscoveredUrl('/images/logo.png', base, origin), null);
  });

  it('resolves hash and history router paths and identifies dynamic parameters', () => {
    assert.equal(isDynamicRoutePath('/users/:id'), true);
    assert.equal(isDynamicRoutePath('/:pathMatch(.*)*'), true);
    assert.equal(isDynamicRoutePath('/login'), false);

    const hashResolved = resolveRouterPath('/login', {
      entryUrl: 'https://example.com/app/index.html#/',
      routingMode: 'hash',
    });
    assert.deepEqual(hashResolved, {
      url: 'https://example.com/app/index.html#/login',
      routePath: '/login',
      dynamic: false,
    });

    const historyResolved = resolveRouterPath('/board', {
      entryUrl: 'https://example.com/portal/',
      routingMode: 'history',
      routerBase: '/portal',
    });
    assert.deepEqual(historyResolved, {
      url: 'https://example.com/portal/board',
      routePath: '/board',
      dynamic: false,
    });

    const dynamicResolved = resolveRouterPath('/items/:id', {
      entryUrl: 'https://example.com/app/index.html#/',
      routingMode: 'hash',
    });
    assert.equal(dynamicResolved.dynamic, true);
    assert.equal(dynamicResolved.url, 'https://example.com/app/index.html#/items/:id');
  });

  it('formats reviewable urls.txt that round-trips through loadUrlListFile', () => {
    const sample = {
      entryUrl: 'https://example.com/app/index.html',
      finalUrl: 'https://example.com/app/index.html#/',
      framework: 'vue3',
      routingMode: 'hash',
      urls: [
        { url: 'https://example.com/app/index.html#/', source: 'entry' },
        { url: 'https://example.com/app/index.html#/login', source: 'vue-router' },
      ],
      dynamicRoutes: [
        { url: 'https://example.com/app/index.html#/items/:id', routePath: '/items/:id', source: 'vue-router' },
      ],
      stats: { visitedPages: 1, totalUrls: 2, bySource: { entry: 1, 'vue-router': 1 }, buttonCount: 3, linkCount: 1 },
      notices: ['Vue Router 정적 라우트를 자동 수집했습니다.'],
    };

    const text = formatDiscoveredUrlsFile(sample);
    assert.match(text, /# 감지된 프레임워크: Vue 3 \(hash\)/);
    assert.match(text, /# https:\/\/example\.com\/app\/index\.html#\/items\/:id/);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-discover-'));
    const outPath = path.join(tmpDir, 'urls.txt');
    try {
      writeDiscoveredUrlsFile(sample, outPath);
      const loaded = loadUrlListFile(outPath);
      assert.deepEqual(loaded.entries, [
        'https://example.com/app/index.html#/',
        'https://example.com/app/index.html#/login',
      ]);

      const summary = formatDiscoverySummary(sample, { outFile: outPath });
      assert.match(summary, /1\. \[entry\]/);
      assert.match(summary, /2\. \[vue-router\]/);
      assert.match(summary, /동적 파라미터 경로 \(1건/);
      assert.match(summary, /kwcag-audit/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
