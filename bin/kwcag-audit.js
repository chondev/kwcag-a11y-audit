#!/usr/bin/env node
'use strict';

const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const { parseArgs } = require('node:util');
const pkg = require('../package.json');
const { loadConfig } = require('../src/config/load-config');
const { formatScenarioPlan } = require('../src/config/scenarios');
const { runSuite } = require('../src/core/page-runner');
const { shouldFail } = require('../src/core/schema');
const { shouldFailOnDiff } = require('../src/core/baseline');
const {
  discoverUrls,
  writeDiscoveredUrlsFile,
  formatDiscoverySummary,
} = require('../src/core/discover');
const { startUiServer } = require('../src/ui/server');
const { writeReports } = require('../src/reporters');

const HELP_TEXT = `
Usage:
  kwcag-audit <url|urls.txt> [options]
  kwcag-audit --config <path> [options]
  kwcag-audit discover <url> [discover-options]
  kwcag-audit ui [ui-options]
  kwcag-audit install-browser

Options:
  -c, --config <path>          Path to a11y.config.(js|json)
  --scenario <id>              Run only this multi-step scenario from the config (repeatable)
  --dry-run                    With --scenario: print steps and allowed writes without running
  --sitemap <url-or-path>      Load target URLs from sitemap.xml (HTTP URL or local file)
  --max-urls <n>               Maximum number of URLs to load from sitemap
  --baseline <path>            Compare against previous JSON report (fail only on new issues)
  --base-url <url>             Base URL for resolving relative paths
  -o, --out <dir>              Output directory for reports (default: ./a11y-results)
  --desktop                    Run desktop viewport
  --mobile                     Run mobile viewport
  --all-viewports              Run all configured viewports
  --device <name>              Playwright mobile device name (default: iPhone 12)
  --standard <level>           Validation standard: kwcag22 | wcag21a | wcag22aa | strict (default: kwcag22)
  --profile <name>             Audit depth preset: quick | standard | thorough (default: standard)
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

Discover Options (kwcag-audit discover <url>):
  -o, --out <file>             Save discovered URLs to a reviewable urls.txt file
  --depth <n>                  Same-origin link crawl depth (default: 1)
  --max-urls <n>               Maximum URLs to discover (default: 50)
  --sitemap <url-or-path>      Also merge URLs from sitemap.xml
  --timeout <ms>               Navigation timeout in milliseconds (default: 30000)
  --read-only-guard <mode>     strict | navigation-only | off (default: strict)
  --json                       Print discovery result as JSON
  --quiet                      Suppress progress logs

Web UI Options (kwcag-audit ui):
  -c, --config <path>          Offer the scenarios of this config in the UI (local host only)
  -p, --port <n>               Port to listen on (default: 3100)
  --host <addr>                Host interface to bind (default: 127.0.0.1)
  -o, --out <dir>              Report output/history directory (default: ./a11y-results)
  --open                       Automatically open the UI URL in default browser
`.trim();

function splitCsv(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseDiscoverArgs(argv = []) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      out: { type: 'string', short: 'o' },
      depth: { type: 'string' },
      'max-urls': { type: 'string' },
      sitemap: { type: 'string' },
      timeout: { type: 'string' },
      'read-only-guard': { type: 'string' },
      json: { type: 'boolean', default: false },
      quiet: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  let depth = 1;
  if (values.depth !== undefined) {
    depth = Number(values.depth);
    if (!Number.isInteger(depth) || depth < 1) {
      throw new Error(`Invalid --depth value: "${values.depth}"`);
    }
  }

  let maxUrls = 50;
  if (values['max-urls'] !== undefined) {
    maxUrls = Number(values['max-urls']);
    if (!Number.isInteger(maxUrls) || maxUrls < 1) {
      throw new Error(`Invalid --max-urls value: "${values['max-urls']}"`);
    }
  }

  let timeoutMs = 30000;
  if (values.timeout !== undefined) {
    timeoutMs = Number(values.timeout);
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error(`Invalid --timeout value: "${values.timeout}"`);
    }
  }

  const readOnlyGuard = values['read-only-guard'] || 'strict';
  if (!['strict', 'navigation-only', 'off'].includes(readOnlyGuard)) {
    throw new Error(`Invalid --read-only-guard value: "${readOnlyGuard}"`);
  }

  return {
    command: 'discover',
    help: values.help,
    quiet: values.quiet,
    json: values.json,
    url: positionals[0] || null,
    outFile: values.out || null,
    options: {
      depth,
      maxUrls,
      sitemap: values.sitemap || null,
      timeoutMs,
      readOnlyGuard,
    },
  };
}

function parseUiArgs(argv = []) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    strict: true,
    options: {
      config: { type: 'string', short: 'c' },
      port: { type: 'string', short: 'p' },
      host: { type: 'string' },
      out: { type: 'string', short: 'o' },
      open: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  let port = 3100;
  if (values.port !== undefined) {
    port = Number(values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error(`Invalid --port value: "${values.port}"`);
    }
  }

  return {
    command: 'ui',
    help: values.help,
    host: values.host || '127.0.0.1',
    port,
    outputDir: values.out || './a11y-results',
    configPath: values.config || null,
    open: values.open,
  };
}

/** Uses the bundled Playwright, because another Playwright version installs a browser this one cannot find. */
function getBrowserInstallCommand() {
  const packagePath = require.resolve('playwright/package.json');
  const cli = path.join(path.dirname(packagePath), require(packagePath).bin.playwright);
  return [process.execPath, [cli, 'install', 'chromium']];
}

function openInBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (_) {}
}

function parseCliArgs(argv = process.argv.slice(2)) {
  if (argv[0] === 'discover') {
    return parseDiscoverArgs(argv.slice(1));
  }
  if (argv[0] === 'ui') {
    return parseUiArgs(argv.slice(1));
  }

  if (argv[0] === 'install-browser') {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: { help: { type: 'boolean', short: 'h', default: false } },
    });
    return { command: 'install-browser', help: values.help };
  }

  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      config: { type: 'string', short: 'c' },
      scenario: { type: 'string', multiple: true },
      'dry-run': { type: 'boolean', default: false },
      sitemap: { type: 'string' },
      'max-urls': { type: 'string' },
      baseline: { type: 'string' },
      'base-url': { type: 'string' },
      out: { type: 'string', short: 'o' },
      desktop: { type: 'boolean', default: false },
      mobile: { type: 'boolean', default: false },
      'all-viewports': { type: 'boolean', default: false },
      device: { type: 'string' },
      standard: { type: 'string' },
      profile: { type: 'string' },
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

  if (values.scenario && !values.config && !values.help) throw new Error('--scenario requires --config <path>.');
  if (values['dry-run'] && !values.scenario) throw new Error('--dry-run requires --scenario <id>.');

  const cliOptions = {
    scenario: values.scenario,
    urls: positionals.length > 0 ? positionals : undefined,
    sitemap: values.sitemap,
    maxUrls: values['max-urls'] ? Number(values['max-urls']) : undefined,
    baseUrl: values['base-url'],
    outputDir: values.out,
    desktop: values.desktop,
    mobile: values.device ? values.device : values.mobile,
    allViewports: values['all-viewports'],
    standard: values.standard,
    profile: values.profile,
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
    dryRun: values['dry-run'],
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

  if (parsed.command === 'install-browser') {
    const [command, args] = getBrowserInstallCommand();
    const { status, error } = spawnSync(command, args, { stdio: 'inherit' });
    if (error) io.stderr.write(`Browser install error: ${error.message}\n`);
    return status === 0 ? 0 : 2;
  }

  if (parsed.command === 'discover') {
    if (!parsed.url || !/^https?:\/\//i.test(parsed.url)) {
      io.stderr.write('Error: discover requires a valid http(s) entry URL. Example: kwcag-audit discover https://example.com\n');
      return 2;
    }

    const log = (parsed.quiet || parsed.json) ? () => {} : (msg) => io.stdout.write(`${msg}\n`);
    let discovery;
    try {
      discovery = await discoverUrls(parsed.url, {
        ...parsed.options,
        onProgress: ({ url, level, visited }) => {
          log(`[discover depth=${level} #${visited}] ${url}`);
        },
      });
    } catch (error) {
      io.stderr.write(`Discover error: ${error instanceof Error ? error.message : String(error)}\n`);
      return 2;
    }

    let savedPath = null;
    if (parsed.outFile) {
      savedPath = writeDiscoveredUrlsFile(discovery, parsed.outFile);
    }

    if (parsed.json) {
      io.stdout.write(`${JSON.stringify({ ...discovery, outFile: savedPath }, null, 2)}\n`);
    } else {
      io.stdout.write(`\n${formatDiscoverySummary(discovery, { outFile: savedPath })}\n`);
    }
    return 0;
  }

  if (parsed.command === 'ui') {
    let ui;
    try {
      ui = await startUiServer({
        host: parsed.host,
        port: parsed.port,
        outputDir: parsed.outputDir,
        configPath: parsed.configPath,
      });
    } catch (error) {
      io.stderr.write(`UI server error: ${error instanceof Error ? error.message : String(error)}\n`);
      return 2;
    }

    const isLoopback = parsed.host === '127.0.0.1' || parsed.host === 'localhost' || parsed.host === '::1';
    if (!isLoopback) {
      io.stderr.write(
        `[경고] 외부 네트워크 인터페이스(${parsed.host})에 바인딩되었습니다. 신뢰할 수 있는 내부망에서만 사용하세요.\n`
      );
    }

    io.stdout.write(`KWCAG 2.2 로컬 웹 UI가 실행되었습니다: ${ui.url}\n`);
    io.stdout.write(`리포트 저장 경로: ${ui.outputDir}\n`);
    io.stdout.write('종료하려면 Ctrl+C 를 누르세요.\n');

    if (parsed.open) {
      openInBrowser(ui.url);
    }

    await new Promise((resolve) => {
      const shutdown = async () => {
        process.off('SIGINT', shutdown);
        process.off('SIGTERM', shutdown);
        await ui.close();
        resolve();
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    });
    return 0;
  }

  let config;
  try {
    config = await loadConfig({
      configPath: parsed.configPath,
      cliOptions: parsed.cliOptions,
    });
    if (config.selectedScenarios.length === 0 && (!config.urls || config.urls.length === 0)) {
      throw new Error(
        config.scenarios.length > 0
          ? `No target URLs provided. Run a scenario with --scenario <id>: ${config.scenarios.map((s) => s.id).join(', ')}`
          : 'No target URLs provided. Pass a URL or --config <path>.'
      );
    }
  } catch (error) {
    io.stderr.write(`Config error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  if (parsed.dryRun) {
    io.stdout.write(`${formatScenarioPlan(config.selectedScenarios)}\n`);
    return 0;
  }

  const log = parsed.quiet ? () => {} : (msg) => io.stdout.write(`${msg}\n`);
  if (config.scenarios.length > 0 && config.selectedScenarios.length === 0) {
    log(`Scenarios not run (use --scenario <id>): ${config.scenarios.map((s) => s.id).join(', ')}`);
  }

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

  if (
    suiteResult.executionStatus === 'FAILED'
    || suiteResult.executionStatus === 'PARTIAL'
    || suiteResult.executionStatus === 'EMPTY'
  ) {
    return 1;
  }
  if (suiteResult.baselineDiff && config.options.failOnNewOnly !== false) {
    return shouldFailOnDiff(suiteResult.baselineDiff, config.options.failOn) ? 1 : 0;
  }
  return shouldFail(suiteResult, config.options.failOn) ? 1 : 0;
}

module.exports = {
  parseCliArgs,
  parseDiscoverArgs,
  parseUiArgs,
  getBrowserInstallCommand,
  runCli,
};

if (require.main === module) {
  runCli().then((code) => {
    process.exitCode = code;
  });
}
