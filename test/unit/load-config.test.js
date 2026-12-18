'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../../src/config/load-config');

describe('loadConfig', () => {
  it('defaults single-URL CLI mode to desktop viewport only', async () => {
    const config = await loadConfig({
      cliOptions: { urls: ['https://example.com/'] },
    });

    assert.deepEqual(Object.keys(config.viewports), ['desktop']);
    assert.equal(config.urls.length, 1);
    assert.equal(config.urls[0].url, 'https://example.com/');
    assert.equal(config.options.failOn, 'defect');
  });

  it('switches to mobile viewport when --mobile is passed', async () => {
    const config = await loadConfig({
      cliOptions: { urls: ['https://example.com/'], mobile: true },
    });

    assert.deepEqual(Object.keys(config.viewports), ['mobile']);
    assert.equal(config.viewports.mobile.device, 'iPhone 12');
  });

  it('runs both desktop and mobile when --all-viewports is passed', async () => {
    const config = await loadConfig({
      cliOptions: { urls: ['https://example.com/'], allViewports: true },
    });

    assert.deepEqual(Object.keys(config.viewports).sort(), ['desktop', 'mobile']);
  });

  it('loads config file, resolves URL list file, and respects # skipLogin directive', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwcag-cfg-'));
    try {
      const urlsPath = path.join(tmpDir, 'urls.txt');
      fs.writeFileSync(
        urlsPath,
        '# skipLogin\n# comment\n/\n/about\nhttps://example.org/ext\n',
        'utf8'
      );

      const cfgPath = path.join(tmpDir, 'a11y.config.json');
      fs.writeFileSync(
        cfgPath,
        JSON.stringify({
          baseUrl: 'https://example.com',
          urls: ['./urls.txt'],
          options: { failOn: 'review', withContrast: true },
        }),
        'utf8'
      );

      const config = await loadConfig({ configPath: cfgPath, cwd: tmpDir });

      assert.equal(config.urls.length, 3);
      assert.equal(config.urls[0].url, 'https://example.com/');
      assert.equal(config.urls[1].url, 'https://example.com/about');
      assert.equal(config.urls[2].url, 'https://example.org/ext');
      assert.equal(config.auth.skipLogin, true);
      assert.equal(config.options.failOn, 'review');
      assert.equal(config.checks.includes('contrast'), true);
      assert.deepEqual(Object.keys(config.viewports).sort(), ['desktop', 'mobile']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('respects explicit single-viewport overrides without injecting default mobile', async () => {
    const config = await loadConfig({
      overrides: {
        baseUrl: 'https://example.com',
        urls: ['/'],
        viewports: { desktop: { width: 1280, height: 800 } },
      },
    });

    assert.deepEqual(Object.keys(config.viewports), ['desktop']);
    assert.equal(config.viewports.desktop.width, 1280);
  });

  it('supports async url generator functions and rejects invalid options', async () => {
    const config = await loadConfig({
      overrides: {
        baseUrl: 'https://example.com',
        urls: async () => ['/one', { url: '/two', phase: 'pre-login' }],
      },
    });

    assert.equal(config.urls.length, 2);
    assert.equal(config.urls[1].phase, 'pre-login');

    await assert.rejects(
      () => loadConfig({ overrides: { urls: ['https://example.com'], options: { failOn: 'bogus' } } }),
      /Invalid options\.failOn/
    );
    await assert.rejects(
      () => loadConfig({ overrides: { urls: ['/relative-without-base'] } }),
      /requires "baseUrl"/
    );
  });

  it('applies standard and profile presets and rejects unknown preset values', async () => {
    const quick = await loadConfig({
      cliOptions: { urls: ['https://example.com'], standard: 'wcag22aa', profile: 'quick' },
    });
    assert.equal(quick.standard, 'wcag22aa');
    assert.equal(quick.profile, 'quick');
    assert.deepEqual(quick.checks, ['axe', 'heading-title', 'kwcag-dom']);
    assert.equal(quick.rules.axeTags.includes('wcag22aa'), true);

    const thorough = await loadConfig({
      cliOptions: { urls: ['https://example.com'], standard: 'strict', profile: 'thorough' },
    });
    assert.equal(thorough.checks.includes('contrast'), true);
    assert.equal(thorough.options.withContrast, true);
    assert.equal(thorough.options.includeStates, true);
    assert.equal(thorough.options.expandTabs, true);
    assert.equal(thorough.rules.axeTags.includes('best-practice'), true);

    await assert.rejects(
      () => loadConfig({ overrides: { urls: ['https://example.com'], standard: 'unknown' } }),
      /Invalid standard/
    );
    await assert.rejects(
      () => loadConfig({ overrides: { urls: ['https://example.com'], profile: 'unknown' } }),
      /Invalid profile/
    );
  });
});
