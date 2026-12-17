'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseCliArgs } = require('../../bin/kwcag-audit');

describe('CLI argument parser', () => {
  it('parses single-URL invocation with mobile and options', () => {
    const parsed = parseCliArgs([
      'https://example.com',
      '--mobile',
      '--checks=axe,target-size',
      '--fail-on=review',
      '--timeout=15000',
      '--with-contrast',
      '--out=./custom-out',
    ]);

    assert.deepEqual(parsed.cliOptions.urls, ['https://example.com']);
    assert.equal(parsed.cliOptions.mobile, true);
    assert.deepEqual(parsed.cliOptions.checks, ['axe', 'target-size']);
    assert.equal(parsed.cliOptions.options.failOn, 'review');
    assert.equal(parsed.cliOptions.options.timeoutMs, 15000);
    assert.equal(parsed.cliOptions.options.withContrast, true);
    assert.equal(parsed.cliOptions.outputDir, './custom-out');
  });

  it('rejects invalid --timeout values', () => {
    assert.throws(() => parseCliArgs(['https://example.com', '--timeout=abc']), /Invalid --timeout/);
  });
});
