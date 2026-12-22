'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateScenarios, selectScenarios, resolveSecrets, isAllowedHost, formatScenarioPlan,
} = require('../../src/config/scenarios');
const { createRedactor } = require('../../src/core/redact');
const { issueFingerprint, compareWithBaseline } = require('../../src/core/baseline');
const { parseCliArgs } = require('../../bin/kwcag-audit');

const audit = { audit: 'done', expect: { selector: 'h1' } };
const scenario = (steps, extra = {}) => [{ id: 'apply', steps: [...steps, audit], ...extra }];
const select = (list, options = {}) => selectScenarios(validateScenarios(list), ['apply'], {
  baseUrl: 'http://localhost:8080',
  readOnlyGuard: 'strict',
  viewports: { desktop: {}, mobile: {} },
  ...options,
});

describe('scenario config', () => {
  it('rejects malformed scenarios', () => {
    const cases = [
      [scenario([{ click: '#a', goto: '/' }]), /exactly one action/],
      [scenario([{ clik: '#a' }]), /exactly one action/],
      [scenario([{ click: '#a', alow: [] }]), /unknown key\(s\): alow/],
      [scenario([{ click: '#a', allow: [{ method: 'GET', path: '/a' }] }]), /method must be one of/],
      [scenario([{ click: '#a', allow: [{ method: 'POST', path: '/a*' }] }]), /exact path/],
      [scenario([{ click: '#a', allow: [{ method: 'POST', path: '/a', max: 0 }] }]), /positive integer/],
      [scenario([{ click: '#a', dialog: 'yes' }]), /dialog must be/],
      [scenario([{ fill: { '#a': { env: 'A', x: 1 } } }]), /\{ env: 'NAME' \}/],
      [scenario([{ request: { method: 'GET', url: '/a', data: { a: 1 } } }]), /cannot have a body/],
      [scenario([{ audit: 'x' }]), /expect must be an object/],
      [scenario([{ audit: 'x', expect: {} }]), /at least one of/],
      [scenario([{ audit: 'x', expect: { path: '/a' } }]), /needs a selector or text/],
      [scenario([audit]), /audit ids must be unique/],
      [[{ id: 'apply', steps: [audit, { click: '#a' }] }], /last step must be an audit/],
      [[...scenario([]), ...scenario([])], /more than once/],
      [scenario([], { allowedHosts: ['*.example.com'] }), /exact host names/],
    ];
    for (const [input, pattern] of cases) assert.throws(() => validateScenarios(input), pattern);
  });

  it('accepts only local or exactly listed hosts', () => {
    const allowed = ['dev.example.com'];
    for (const url of ['http://localhost:1', 'http://127.0.0.1', 'http://[::1]:3000', 'https://DEV.example.com/a']) {
      assert.equal(isAllowedHost(url, allowed), true, url);
    }
    for (const url of ['http://localhost.evil.com', 'https://example.com', 'https://a.dev.example.com', 'http://127.0.0.1@evil.com', 'file:///a', 'about:blank']) {
      assert.equal(isAllowedHost(url, allowed), false, url);
    }
    assert.throws(() => select(scenario([]), { baseUrl: 'https://www.example.com' }), /neither local nor listed/);
    assert.equal(select(scenario([], { allowedHosts: allowed }), { baseUrl: 'https://dev.example.com' }).length, 1);
    assert.throws(() => select(scenario([{ goto: 'https://www.example.com/' }])), /outside the allowed target/);
    assert.throws(() => select(scenario([{ post: { url: 'http://localhost:9999/a' } }])), /outside the allowed target/);
  });

  it('requires the strict guard, a known id and configured viewports', () => {
    assert.throws(() => select(scenario([]), { readOnlyGuard: 'off' }), /"strict"/);
    assert.throws(() => selectScenarios(validateScenarios(scenario([])), ['other'], {
      baseUrl: 'http://localhost', readOnlyGuard: 'strict', viewports: { desktop: {} },
    }), /Unknown scenario: "other"/);
    assert.throws(() => select(scenario([], { viewports: ['tablet'] })), /not configured: tablet/);
    assert.deepEqual(select(scenario([]))[0].viewports, ['desktop']);
    assert.deepEqual(select(scenario([]), { forceViewports: true })[0].viewports, ['desktop', 'mobile']);
  });

  it('requires environment values and shows only their names in the dry run', () => {
    const selected = select(scenario([
      { request: { url: '/verify', data: { name: { env: 'T_NAME' } } } },
      { click: '#next', allow: [{ method: 'post', path: '/form', max: 2 }] },
    ]));
    assert.throws(() => resolveSecrets(selected, {}), /Missing environment variable\(s\) for scenario: T_NAME/);
    assert.throws(() => resolveSecrets(selected, { T_NAME: 'x' }), /too short/);
    assert.deepEqual(resolveSecrets(selected, { T_NAME: 'fake-person' }), { T_NAME: 'fake-person' });

    const plan = formatScenarioPlan(selected, { T_NAME: 'fake-person' });
    assert.match(plan, /step 1: POST \/verify \(max 1\)/);
    assert.match(plan, /step 2: POST \/form \(max 2\)/);
    assert.match(plan, /T_NAME \(set\)/);
    assert.equal(plan.includes('fake-person'), false);
  });

  it('parses --scenario and --dry-run', () => {
    const parsed = parseCliArgs(['--config', 'a.js', '--scenario', 'a', '--scenario=b', '--dry-run']);
    assert.deepEqual(parsed.cliOptions.scenario, ['a', 'b']);
    assert.equal(parsed.dryRun, true);
    assert.throws(() => parseCliArgs(['--scenario', 'a']), /requires --config/);
    assert.throws(() => parseCliArgs(['--config', 'a.js', '--dry-run']), /requires --scenario/);
  });
});

describe('report masking', () => {
  it('masks a value in every form it can appear in', () => {
    const { text } = createRedactor(["Kim O'Neil & Co", '01012345678', 'tester@example.com']);
    for (const input of [
      "Kim O'Neil & Co", "kim o'neil & co", 'Kim O&#39;Neil &amp; Co', "Kim O'Neil &amp; Co",
      'Kim%20O%27Neil%20%26%20Co', "Kim%20O'Neil%20%26%20Co", 'Kim+O%27Neil+%26+Co',
      '01012345678', '010-1234-5678', '010 1234 5678', 'tester@example.com', 'tester%40example.com',
    ]) {
      assert.equal(text(`[${input}]`), '[***]', input);
    }
    assert.doesNotMatch(text('label ("tester@exampl").'), /tester/);
    assert.equal(text('900101-1234567 9001011234567'), '*** ***');
    assert.equal(text('1797579309000 / 2026-12-22'), '1797579309000 / 2026-12-22');
  });

  it('leaves rule codes intact', () => {
    const { deep } = createRedactor(['10']);
    assert.deepEqual(
      deep({ kwcag: ['10-1'], ruleId: 'r10', message: 'value 10', evidence: { list: ['10', 10] } }),
      { kwcag: ['10-1'], ruleId: 'r10', message: 'value ***', evidence: { list: ['***', 10] } }
    );
  });
});

describe('scenario baseline', () => {
  const issue = { auditor: 'axe', ruleId: 'x', severity: 'defect', message: 'm', selector: 'p', viewport: 'desktop', url: 'http://a/form' };
  const suite = (step) => ({ pages: [{ url: issue.url, viewport: 'desktop', scenario: { id: 'apply', step }, issues: [issue] }] });

  it('separates steps that share a URL and keeps older fingerprints', () => {
    assert.equal(issueFingerprint(issue), 'desktop|/form|axe|x|p|m');
    assert.equal(compareWithBaseline(suite('one'), suite('one')).summary.newDefects, 0);
    assert.equal(compareWithBaseline(suite('two'), suite('one')).summary.newDefects, 1);
  });
});
