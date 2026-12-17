'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseSitemapXml, loadSitemapUrls } = require('../../src/config/sitemap');

describe('sitemap loader', () => {
  it('parses urlset and sitemapindex XML with entity decoding', () => {
    const urlset = parseSitemapXml(`<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://example.com/</loc></url>
        <url><loc>https://example.com/search?a=1&amp;b=2</loc></url>
      </urlset>`);
    assert.equal(urlset.type, 'urlset');
    assert.deepEqual(urlset.locs, ['https://example.com/', 'https://example.com/search?a=1&b=2']);

    const index = parseSitemapXml(`<?xml version="1.0" encoding="UTF-8"?>
      <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <sitemap><loc>./child.xml</loc></sitemap>
      </sitemapindex>`);
    assert.equal(index.type, 'sitemapindex');
    assert.deepEqual(index.locs, ['./child.xml']);
  });

  it('loads nested local sitemapindex files with include/exclude/maxUrls filters', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-sm-'));
    try {
      const childPath = path.join(tmpDir, 'child.xml');
      fs.writeFileSync(
        childPath,
        `<?xml version="1.0"?>
        <urlset>
          <url><loc>https://example.com/docs/a</loc></url>
          <url><loc>https://example.com/docs/b</loc></url>
          <url><loc>https://example.com/admin/secret</loc></url>
          <url><loc>https://example.com/docs/c</loc></url>
        </urlset>`,
        'utf8'
      );

      const indexPath = path.join(tmpDir, 'sitemap.xml');
      fs.writeFileSync(
        indexPath,
        `<?xml version="1.0"?>
        <sitemapindex>
          <sitemap><loc>./child.xml</loc></sitemap>
        </sitemapindex>`,
        'utf8'
      );

      const urls = await loadSitemapUrls(
        {
          url: './sitemap.xml',
          include: [/\/docs\//],
          exclude: [/\/admin\//],
          maxUrls: 2,
        },
        { baseDir: tmpDir }
      );

      assert.deepEqual(urls, ['https://example.com/docs/a', 'https://example.com/docs/b']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
