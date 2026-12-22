'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { parseCliArgs, getBrowserInstallCommand } = require('../../bin/kwcag-audit');

describe('CLI argument parser', () => {
  it('parses single-URL invocation with mobile and options', () => {
    const parsed = parseCliArgs([
      'https://example.com',
      '--mobile',
      '--standard=wcag22aa',
      '--profile=thorough',
      '--checks=axe,target-size',
      '--fail-on=review',
      '--timeout=15000',
      '--with-contrast',
      '--out=./custom-out',
    ]);

    assert.deepEqual(parsed.cliOptions.urls, ['https://example.com']);
    assert.equal(parsed.cliOptions.mobile, true);
    assert.equal(parsed.cliOptions.standard, 'wcag22aa');
    assert.equal(parsed.cliOptions.profile, 'thorough');
    assert.deepEqual(parsed.cliOptions.checks, ['axe', 'target-size']);
    assert.equal(parsed.cliOptions.options.failOn, 'review');
    assert.equal(parsed.cliOptions.options.timeoutMs, 15000);
    assert.equal(parsed.cliOptions.options.withContrast, true);
    assert.equal(parsed.cliOptions.outputDir, './custom-out');
  });

  it('rejects invalid --timeout values', () => {
    assert.throws(() => parseCliArgs(['https://example.com', '--timeout=abc']), /Invalid --timeout/);
  });

  it('parses discover subcommand arguments and validates depth', () => {
    const parsed = parseCliArgs([
      'discover',
      'https://example.com/app/index.html',
      '-o',
      './urls.txt',
      '--depth',
      '2',
      '--max-urls',
      '25',
      '--json',
    ]);

    assert.equal(parsed.command, 'discover');
    assert.equal(parsed.url, 'https://example.com/app/index.html');
    assert.equal(parsed.outFile, './urls.txt');
    assert.equal(parsed.options.depth, 2);
    assert.equal(parsed.options.maxUrls, 25);
    assert.equal(parsed.json, true);

    assert.throws(() => parseCliArgs(['discover', 'https://example.com', '--depth=0']), /Invalid --depth/);
  });

  it('installs the browser with the Playwright version this package uses', () => {
    assert.equal(parseCliArgs(['install-browser']).command, 'install-browser');
    assert.throws(() => parseCliArgs(['install-browser', 'firefox']));

    const [command, args] = getBrowserInstallCommand();
    assert.deepEqual(args.slice(1), ['install', 'chromium']);
    const { status, stdout } = spawnSync(command, [args[0], '--version'], { encoding: 'utf8' });
    assert.equal(status, 0);
    assert.ok(stdout.includes(require('playwright/package.json').version), stdout);
  });
});
