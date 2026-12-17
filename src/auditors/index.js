'use strict';

const registry = new Map();

function normalizeAuditor(auditor) {
  if (!auditor || typeof auditor !== 'object') {
    throw new Error('Auditor definition must be an object.');
  }
  const id = String(auditor.id || '').trim();
  if (!id) {
    throw new Error('Auditor definition requires a non-empty "id".');
  }
  if (typeof auditor.auditPage !== 'function') {
    throw new Error(`Auditor "${id}" requires an auditPage(ctx) function.`);
  }
  if (auditor.preflight != null && typeof auditor.preflight !== 'function') {
    throw new Error(`Auditor "${id}" preflight must be a function.`);
  }
  if (auditor.postSuite != null && typeof auditor.postSuite !== 'function') {
    throw new Error(`Auditor "${id}" postSuite must be a function.`);
  }

  const supportedViewports = Array.isArray(auditor.supportedViewports) && auditor.supportedViewports.length > 0
    ? auditor.supportedViewports.map((v) => String(v).trim())
    : ['*'];

  return {
    id,
    order: typeof auditor.order === 'number' ? auditor.order : 50,
    supportedViewports,
    mutatesPage: Boolean(auditor.mutatesPage),
    dependsOn: Array.isArray(auditor.dependsOn) ? auditor.dependsOn.map((d) => String(d).trim()) : [],
    preflight: auditor.preflight || null,
    auditPage: auditor.auditPage,
    postSuite: auditor.postSuite || null,
  };
}

function registerAuditor(auditor) {
  const normalized = normalizeAuditor(auditor);
  registry.set(normalized.id, normalized);
  return normalized;
}

function unregisterAuditor(id) {
  return registry.delete(id);
}

function getAuditor(id) {
  return registry.get(id) || null;
}

function listAuditors() {
  return [...registry.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

function sortAuditors(auditors) {
  const byId = new Map(auditors.map((a) => [a.id, a]));
  const ordered = [];
  const visiting = new Set();
  const visited = new Set();

  const sortedSeed = [...auditors].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

  function visit(auditor) {
    if (visited.has(auditor.id)) return;
    if (visiting.has(auditor.id)) {
      throw new Error(`Circular auditor dependency detected involving "${auditor.id}".`);
    }
    visiting.add(auditor.id);
    for (const depId of auditor.dependsOn) {
      const dep = byId.get(depId);
      if (dep) visit(dep);
    }
    visiting.delete(auditor.id);
    visited.add(auditor.id);
    ordered.push(auditor);
  }

  for (const auditor of sortedSeed) {
    visit(auditor);
  }
  return ordered;
}

function resolveAuditors(checkIds = [], customAuditors = []) {
  const localMap = new Map(registry);
  for (const custom of customAuditors) {
    const normalized = normalizeAuditor(custom);
    localMap.set(normalized.id, normalized);
  }

  const found = [];
  const missing = [];
  const seen = new Set();

  for (const rawId of checkIds) {
    const id = String(rawId || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const auditor = localMap.get(id);
    if (auditor) {
      found.push(auditor);
    } else {
      missing.push(id);
    }
  }

  return {
    auditors: sortAuditors(found),
    missing,
  };
}

function supportsViewport(auditor, viewportName) {
  if (!auditor.supportedViewports || auditor.supportedViewports.includes('*')) {
    return true;
  }
  return auditor.supportedViewports.includes(viewportName);
}

function registerBuiltInAuditors() {
  const builtIns = [
    require('./markup').auditor,
    require('./axe').auditor,
    require('./heading-title').auditor,
    require('./target-size').auditor,
    require('./kwcag-dom').auditor,
    require('./contrast').auditor,
    require('./keyboard-focus').auditor,
  ];
  for (const mod of builtIns) {
    if (!registry.has(mod.id)) {
      registerAuditor(mod);
    }
  }
}

registerBuiltInAuditors();

module.exports = {
  normalizeAuditor,
  registerAuditor,
  unregisterAuditor,
  getAuditor,
  listAuditors,
  resolveAuditors,
  supportsViewport,
  registerBuiltInAuditors,
};
