'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveAuditors, supportsViewport } = require('../../src/auditors');

describe('auditors registry & resolution', () => {
  it('orders auditors by dependencies first, then order ascending', () => {
    const custom = [
      { id: 'keyboard', order: 90, supportedViewports: ['desktop'], auditPage: async () => ({ issues: [] }) },
      { id: 'contrast', order: 20, dependsOn: ['axe'], auditPage: async () => ({ issues: [] }) },
      { id: 'axe', order: 30, auditPage: async () => ({ issues: [] }) },
      { id: 'markup', order: 10, supportedViewports: ['desktop'], auditPage: async () => ({ issues: [] }) },
    ];

    const { auditors, missing } = resolveAuditors(['keyboard', 'contrast', 'axe', 'markup', 'unknown'], custom);
    assert.deepEqual(auditors.map((a) => a.id), ['markup', 'axe', 'contrast', 'keyboard']);
    assert.deepEqual(missing, ['unknown']);
    assert.equal(supportsViewport(auditors[0], 'desktop'), true);
    assert.equal(supportsViewport(auditors[0], 'mobile'), false);
  });

  it('throws on circular dependencies', () => {
    const custom = [
      { id: 'a', dependsOn: ['b'], auditPage: async () => ({ issues: [] }) },
      { id: 'b', dependsOn: ['a'], auditPage: async () => ({ issues: [] }) },
    ];

    assert.throws(() => resolveAuditors(['a', 'b'], custom), /Circular auditor dependency/);
  });
});
