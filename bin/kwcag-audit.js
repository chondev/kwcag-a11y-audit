#!/usr/bin/env node
'use strict';

const { parseArgs } = require('node:util');
const pkg = require('../package.json');
const { loadConfig } = require('../src/config/load-config');
const { runSuite } = require('../src/core/page-runner');
const { shouldFail } = require('../src/core/schema');
const { shouldFailOnDiff } = require('../src/core/baseline');
const { writeReports } = require('../src/reporters');

const HELP_TEXT = `
Usage:
  kwcag-audit <url> [options]
  kwcag-audit --config <path> [options]

Options:
  -c, --config <path>          Path to a11y.config.(js|json)
  --sitemap <url-or-path>      Load target URLs from sitemap.xml (HTTP URL or local file)
  --max-urls <n>               Maximum number of URLs to load from sitemap
  --baseline <path>            Compare against previous JSON report (fail only on new issues)
  --base-url <url>             Base URL for resolving relative paths
  -o, --out <dir>              Output directory for reports (default: ./a11y-results)
  --desktop                    Run desktop viewport
  --mobile                     Run mobile viewport
  --all-viewports              Run all configured viewports
  --device <name>              Playwright mobile device name (default: iPhone 12)
  --checks <list>              Comma-separated auditor IDs
  --format <list>              Comma-separated formats: json,markdown,html (default: json,markdown)
  --fail-on <level>            Exit with code 1 on: defect | review | none (default: defect)
  --timeout <ms>               Navigation timeout in milliseconds (default: 30000)
  --expand-tabs                Expand inactive tabs during page scan
  --with-contrast              Enable contrast auditor
  --include-states             Include interactive focus state contrast sampling
  --read-only-guard <mode>     strict | navigation-only | off (default: strict)
  --quiet                      Suppress progress logs
  -v, --version                Print version
  -h, --help                   Show this help message
`.trim();

function splitCsv(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseCliArgs(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      config: { type: 'string', short: 'c' },
      sitemap: { type: 'string' },
      'max-urls': { type: 'string' },
      baseline: { type: 'string' },
      'base-url': { type: 'string' },
      out: { type: 'string', short: 'o' },
      desktop: { type: 'boolean', default: false },
      mobile: { type: 'boolean', default: false },
      'all-viewports': { type: 'boolean', default: false },
      device: { type: 'string' },
      checks: { type: 'string' },
      format: { type: 'string' },
      'fail-on': { type: 'string' },
      timeout: { type: 'string' },
      'expand-tabs': { type: 'boolean', default: false },
      'with-contrast': { type: 'boolean', default: false },
      'include-states': { type: 'boolean', default: false },
      'read-only-guard': { type: 'string' },
      quiet: { type: 'boolean', default: false },
      version: { type: 'boolean', short: 'v', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  const cliOptions = {
    urls: positionals.length > 0 ? positionals : undefined,
    sitemap: values.sitemap,
    maxUrls: values['max-urls'] ? Number(values['max-urls']) : undefined,
    baseUrl: values['base-url'],
    outputDir: values.out,
    desktop: values.desktop,
    mobile: values.device ? values.device : values.mobile,
    allViewports: values['all-viewports'],
    checks: values.checks ? splitCsv(values.checks) : undefined,
    options: {},
  };

  if (values['max-urls']) {
    const parsedMax = Number(values['max-urls']);
    if (!Number.isInteger(parsedMax) || parsedMax < 1) {
      throw new Error(`Invalid --max-urls value: "${values['max-urls']}"`);
    }
    cliOptions.maxUrls = parsedMax;
  }
  if (values.baseline) cliOptions.options.baseline = values.baseline;

  if (values.format) cliOptions.options.formats = splitCsv(values.format);
  if (values['fail-on']) cliOptions.options.failOn = values['fail-on'];
  if (values.timeout) {
    const parsedTimeout = Number(values.timeout);
    if (!Number.isFinite(parsedTimeout) || parsedTimeout <= 0) {
      throw new Error(`Invalid --timeout value: "${values.timeout}"`);
    }
    cliOptions.options.timeoutMs = parsedTimeout;
  }
  if (values['expand-tabs']) cliOptions.options.expandTabs = true;
  if (values['with-contrast']) cliOptions.options.withContrast = true;
  if (values['include-states']) cliOptions.options.includeStates = true;
  if (values['read-only-guard']) cliOptions.options.readOnlyGuard = values['read-only-guard'];

  return {
    help: values.help,
    version: values.version,
    quiet: values.quiet,
    configPath: values.config || null,
    cliOptions,
  };
}

async function runCli(argv = process.argv.slice(2), io = { stdout: process.stdout, stderr: process.stderr }) {
  let parsed;
  try {
    parsed = parseCliArgs(argv);
  } catch (error) {
    io.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    io.stderr.write('Run "kwcag-audit --help" for usage.\n');
    return 2;
  }

  if (parsed.help) {
    io.stdout.write(`${HELP_TEXT}\n`);
    return 0;
  }
  if (parsed.version) {
    io.stdout.write(`${pkg.version}\n`);
    return 0;
  }

  let config;
  try {
    config = await loadConfig({
      configPath: parsed.configPath,
      cliOptions: parsed.cliOptions,
    });
    if (!config.urls || config.urls.length === 0) {
      throw new Error('No target URLs provided. Pass a URL or --config <path>.');
    }
  } catch (error) {
    io.stderr.write(`Config error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  const log = parsed.quiet ? () => {} : (msg) => io.stdout.write(`${msg}\n`);

  let suiteResult;
  try {
    suiteResult = await runSuite(config, {
      onProgress: ({ viewport, index, total, url }) => {
        log(`[${viewport} ${index}/${total}] ${url}`);
      },
    });
  } catch (error) {
    io.stderr.write(`Run error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  const written = writeReports(suiteResult, {
    outputDir: config.outputDir,
    formats: config.options.formats,
  });

  log('');
  log(
    `Done (${suiteResult.executionStatus} / ${suiteResult.evaluationStatus}): `
    + `defects=${suiteResult.summary.defect}, review=${suiteResult.summary.review}, info=${suiteResult.summary.info}`
  );
  if (suiteResult.baselineDiff) {
    const bs = suiteResult.baselineDiff.summary;
    log(
      `Baseline diff: newDefects=${bs.newDefects}, newReviews=${bs.newReviews}, `
      + `resolved=${bs.resolvedTotal}, unchanged=${bs.unchangedTotal}`
    );
  }
  if (written.json) log(`JSON report: ${written.json}`);
  if (written.markdown) log(`Markdown report: ${written.markdown}`);
  if (written.html) log(`HTML report: ${written.html}`);

  if (suiteResult.executionStatus === 'FAILED') {
    return 1;
  }
  if (suiteResult.baselineDiff && config.options.failOnNewOnly !== false) {
    return shouldFailOnDiff(suiteResult.baselineDiff, config.options.failOn) ? 1 : 0;
  }
  return shouldFail(suiteResult, config.options.failOn) ? 1 : 0;
}

module.exports = {
  parseCliArgs,
  runCli,
};

if (require.main === module) {
  runCli().then((code) => {
    process.exitCode = code;
  });
}
