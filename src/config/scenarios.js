'use strict';

const ID_RE = /^[a-z0-9][a-z0-9_-]*$/i;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MIN_SECRET_LENGTH = 2;

const ACTIONS = Object.freeze(['goto', 'request', 'post', 'fill', 'select', 'check', 'click', 'audit']);
const PAGE_ACTIONS = new Set(['goto', 'fill', 'select', 'check', 'click']);
const EXTRA_KEYS = Object.freeze({
  goto: ['allow', 'dialog'],
  request: [],
  post: ['dialog'],
  fill: ['allow', 'dialog'],
  select: ['allow', 'dialog'],
  check: ['allow', 'dialog'],
  click: ['allow', 'dialog'],
  audit: ['name', 'expect'],
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function assertKeys(value, allowed, where) {
  if (!isPlainObject(value)) throw new Error(`${where} must be an object.`);
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new Error(`${where} has unknown key(s): ${unknown.join(', ')}. Allowed: ${allowed.join(', ')}`);
  }
}

function assertValue(value, where) {
  if (['string', 'number', 'boolean'].includes(typeof value)) return;
  if (isPlainObject(value) && Object.keys(value).length === 1 && isText(value.env)) return;
  throw new Error(`${where} must be a string, number, boolean or { env: 'NAME' }.`);
}

function assertValueMap(map, where) {
  if (!isPlainObject(map) || Object.keys(map).length === 0) {
    throw new Error(`${where} must be a non-empty object.`);
  }
  for (const [key, value] of Object.entries(map)) assertValue(value, `${where}["${key}"]`);
}

function validateAllow(allow, where) {
  if (!Array.isArray(allow)) throw new Error(`${where} must be an array.`);
  return allow.map((item, i) => {
    const at = `${where}[${i}]`;
    assertKeys(item, ['method', 'path', 'max'], at);
    const method = String(item.method || '').toUpperCase();
    if (!WRITE_METHODS.has(method)) throw new Error(`${at}.method must be one of: ${[...WRITE_METHODS].join(', ')}`);
    if (!isText(item.path) || !item.path.startsWith('/') || /[?#*]/.test(item.path)) {
      throw new Error(`${at}.path must be an exact path starting with "/", without query or wildcard.`);
    }
    const max = item.max ?? 1;
    if (!Number.isInteger(max) || max < 1) throw new Error(`${at}.max must be a positive integer.`);
    return { method, path: item.path, max };
  });
}

function validateStep(step, where) {
  if (!isPlainObject(step)) throw new Error(`${where} must be an object.`);
  const actions = ACTIONS.filter((name) => name in step);
  if (actions.length !== 1) {
    throw new Error(`${where} must have exactly one action (${ACTIONS.join(', ')}).`);
  }
  const action = actions[0];
  const input = step[action];
  const at = `${where}.${action}`;
  assertKeys(step, [action, ...EXTRA_KEYS[action]], where);

  if (action === 'goto' || action === 'click' || action === 'audit') {
    if (!isText(input)) throw new Error(`${at} must be a non-empty string.`);
  }
  if (action === 'audit') {
    if (!ID_RE.test(input)) throw new Error(`${at} must be an id of letters, digits, "-" or "_".`);
    if (step.name !== undefined && !isText(step.name)) throw new Error(`${where}.name must be a string.`);
    assertKeys(step.expect, ['selector', 'text', 'path'], `${where}.expect`);
    const values = Object.values(step.expect);
    if (values.length === 0 || !values.every(isText)) {
      throw new Error(`${where}.expect needs at least one of: selector, text, path.`);
    }
    // Servers often answer with an error page at the same address and status 200.
    if (step.expect.selector === undefined && step.expect.text === undefined) {
      throw new Error(`${where}.expect needs a selector or text: a path alone also matches an error page.`);
    }
  }
  if (action === 'check' && !(Array.isArray(input) ? input.length > 0 && input.every(isText) : isText(input))) {
    throw new Error(`${at} must be a selector or a list of selectors.`);
  }
  if (action === 'fill' || action === 'select') assertValueMap(input, at);
  if (action === 'post') {
    assertKeys(input, ['url', 'data'], at);
    if (!isText(input.url)) throw new Error(`${at}.url must be a string.`);
    if (input.data !== undefined) assertValueMap(input.data, `${at}.data`);
  }

  const normalized = { ...step, action, input };
  if (action === 'request') {
    assertKeys(input, ['method', 'url', 'data', 'json', 'headers', 'expectText'], at);
    const method = String(input.method || 'POST').toUpperCase();
    if (method !== 'GET' && !WRITE_METHODS.has(method)) throw new Error(`${at}.method is not supported: ${input.method}`);
    if (!isText(input.url)) throw new Error(`${at}.url must be a string.`);
    if (input.data !== undefined && input.json !== undefined) throw new Error(`${at} cannot use both data and json.`);
    if (method === 'GET' && (input.data !== undefined || input.json !== undefined)) {
      throw new Error(`${at} with GET cannot have a body.`);
    }
    for (const key of ['data', 'json', 'headers']) {
      if (input[key] !== undefined) assertValueMap(input[key], `${at}.${key}`);
    }
    if (input.expectText !== undefined && !isText(input.expectText)) throw new Error(`${at}.expectText must be a string.`);
    normalized.input = { ...input, method };
  }
  if (PAGE_ACTIONS.has(action)) normalized.allow = validateAllow(step.allow ?? [], `${where}.allow`);
  if (step.dialog !== undefined && !['accept', 'dismiss'].includes(step.dialog)) {
    throw new Error(`${where}.dialog must be "accept" or "dismiss".`);
  }
  return normalized;
}

function validateScenarios(input = []) {
  if (!Array.isArray(input)) throw new Error('"scenarios" must be an array.');
  const seen = new Set();
  return input.map((scenario, i) => {
    assertKeys(scenario, ['id', 'name', 'allowedHosts', 'viewports', 'steps'], `scenarios[${i}]`);
    if (!isText(scenario.id) || !ID_RE.test(scenario.id)) {
      throw new Error(`scenarios[${i}].id must be an id of letters, digits, "-" or "_".`);
    }
    const where = `Scenario "${scenario.id}"`;
    if (seen.has(scenario.id)) throw new Error(`${where} is defined more than once.`);
    seen.add(scenario.id);

    const allowedHosts = scenario.allowedHosts ?? [];
    if (!Array.isArray(allowedHosts) || !allowedHosts.every((h) => isText(h) && /^[a-z0-9.-]+$/i.test(h))) {
      throw new Error(`${where}: allowedHosts must list exact host names without scheme, port or wildcard.`);
    }
    const viewports = scenario.viewports ?? ['desktop'];
    if (!Array.isArray(viewports) || viewports.length === 0 || !viewports.every(isText)) {
      throw new Error(`${where}: viewports must be a non-empty list of viewport names.`);
    }
    if (!Array.isArray(scenario.steps) || scenario.steps.length === 0) {
      throw new Error(`${where}: steps must be a non-empty array.`);
    }
    const steps = scenario.steps.map((step, s) => validateStep(step, `${where} steps[${s}]`));
    if (steps[steps.length - 1].action !== 'audit') {
      throw new Error(`${where}: the last step must be an audit, so that earlier failures are reported.`);
    }
    const auditIds = steps.filter((s) => s.action === 'audit').map((s) => s.input);
    if (new Set(auditIds).size !== auditIds.length) throw new Error(`${where}: audit ids must be unique.`);

    return {
      id: scenario.id,
      name: isText(scenario.name) ? scenario.name.trim() : scenario.id,
      allowedHosts: allowedHosts.map((h) => h.toLowerCase()),
      viewports: [...new Set(viewports)],
      steps,
    };
  });
}

function isAllowedHost(url, allowedHosts = []) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    return LOOPBACK_HOSTS.has(hostname) || allowedHosts.includes(hostname);
  } catch (_) {
    return false;
  }
}

/** Selects scenarios and checks everything that can be checked before any request is sent. */
function selectScenarios(scenarios, ids, { baseUrl, readOnlyGuard, viewports, forceViewports = false }) {
  if (readOnlyGuard !== 'strict') {
    throw new Error(`Scenarios require options.readOnlyGuard "strict" (current: "${readOnlyGuard}").`);
  }
  if (!baseUrl) throw new Error('Scenarios require "baseUrl".');

  return [...new Set(ids)].map((id) => {
    const scenario = scenarios.find((s) => s.id === id);
    if (!scenario) {
      throw new Error(`Unknown scenario: "${id}". Available: ${scenarios.map((s) => s.id).join(', ') || '(none)'}`);
    }
    const where = `Scenario "${id}"`;
    if (!isAllowedHost(baseUrl, scenario.allowedHosts)) {
      throw new Error(`${where}: host of baseUrl "${baseUrl}" is neither local nor listed in allowedHosts.`);
    }
    const origin = new URL(baseUrl).origin;
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const steps = scenario.steps.map((step, i) => {
      if (!['goto', 'request', 'post'].includes(step.action)) return step;
      const url = new URL(step.action === 'goto' ? step.input : step.input.url, base).toString();
      if (step.action === 'goto' ? !isAllowedHost(url, scenario.allowedHosts) : new URL(url).origin !== origin) {
        throw new Error(`${where} steps[${i}].${step.action}: "${url}" is outside the allowed target.`);
      }
      return { ...step, url };
    });
    const names = forceViewports ? Object.keys(viewports) : scenario.viewports;
    const missing = names.filter((name) => !viewports[name]);
    if (missing.length > 0) throw new Error(`${where}: viewport not configured: ${missing.join(', ')}`);
    return { ...scenario, baseUrl, origin, steps, viewports: names };
  });
}

function collectEnvNames(value, out = new Set()) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectEnvNames(item, out));
  } else if (isPlainObject(value)) {
    if (Object.keys(value).length === 1 && isText(value.env)) out.add(value.env);
    else Object.values(value).forEach((item) => collectEnvNames(item, out));
  }
  return out;
}

function resolveSecrets(scenarios, env = process.env) {
  const names = [...collectEnvNames(scenarios.map((s) => s.steps))];
  const missing = names.filter((name) => !isText(env[name]));
  if (missing.length > 0) throw new Error(`Missing environment variable(s) for scenario: ${missing.join(', ')}`);
  const tooShort = names.filter((name) => env[name].trim().length < MIN_SECRET_LENGTH);
  if (tooShort.length > 0) {
    throw new Error(`Environment variable(s) too short to be masked in reports: ${tooShort.join(', ')}`);
  }
  return Object.fromEntries(names.map((name) => [name, env[name]]));
}

function resolveValues(map = {}, secrets = {}) {
  return Object.fromEntries(
    Object.entries(map).map(([key, value]) => [key, isPlainObject(value) ? secrets[value.env] : value])
  );
}

function describeStep(step) {
  if (step.action === 'request') return `request ${step.input.method} ${step.url}`;
  if (step.action === 'post') return `post ${step.url}`;
  if (step.action === 'goto') return `goto ${step.url}`;
  if (step.action === 'fill' || step.action === 'select') return `${step.action} ${Object.keys(step.input).join(', ')}`;
  return `${step.action} ${[].concat(step.input).join(', ')}`;
}

/** What a run would do. Only the names of environment variables are included, never their values. */
function describeScenario(scenario, env = process.env) {
  return {
    id: scenario.id,
    name: scenario.name,
    target: scenario.origin,
    viewports: scenario.viewports,
    steps: scenario.steps.map((step) => describeStep(step) + (step.dialog === 'accept' ? ' [accepts dialogs]' : '')),
    writes: scenario.steps.flatMap((step, i) => {
      const grants = step.action === 'post' || (step.action === 'request' && step.input.method !== 'GET')
        ? [{ method: step.input.method || 'POST', path: new URL(step.url).pathname, max: 1 }]
        : step.allow || [];
      return grants.map((grant) => ({ step: i + 1, ...grant }));
    }),
    env: [...collectEnvNames(scenario.steps)].map((name) => ({ name, set: isText(env[name]) })),
  };
}

function formatScenarioPlan(scenarios, env = process.env) {
  const lines = ['Scenario plan (dry run: no browser started, no request sent)'];
  const list = (items) => (items.length > 0 ? items : ['none']).map((item) => `    - ${item}`);
  for (const plan of scenarios.map((scenario) => describeScenario(scenario, env))) {
    lines.push('', `[${plan.id}] ${plan.name}`);
    lines.push(`  Target: ${plan.target}`);
    lines.push(`  Viewports: ${plan.viewports.join(', ')} (all steps run once per viewport)`);
    lines.push('  Steps:', ...plan.steps.map((step, i) => `    ${i + 1}. ${step}`));
    lines.push('  Write requests allowed per viewport:');
    lines.push(...list(plan.writes.map((w) => `step ${w.step}: ${w.method} ${w.path} (max ${w.max})`)));
    lines.push('  Environment variables:', ...list(plan.env.map((e) => `${e.name} (${e.set ? 'set' : 'NOT SET'})`)));
  }
  return lines.join('\n');
}

module.exports = {
  validateScenarios,
  selectScenarios,
  resolveSecrets,
  resolveValues,
  isAllowedHost,
  describeStep,
  describeScenario,
  formatScenarioPlan,
};
