'use strict';

const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite, discoverUrls } = require('../../src');

const LIMIT = { timeout: 30000 };

describe('a page whose server never answers', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/slow') return;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html lang="ko"><head><title>T</title></head><body><h1>T</h1></body></html>');
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => { server.close(resolve); });
  });

  const run = (urls, extra = {}) => runSuite({
    baseUrl,
    urls,
    checks: ['heading-title'],
    viewports: { desktop: { width: 1280, height: 800 } },
    options: { timeoutMs: 1000 },
    ...extra,
  });

  it('is reported as a timeout when it is the last page', LIMIT, async () => {
    const result = await run(['/a', '/slow']);
    assert.equal(result.executionStatus, 'PARTIAL');
    assert.deepEqual(result.pages.map((p) => p.status), ['ok', 'error']);
    assert.match(result.pages[1].error, /Timeout/);
  });

  it('does not block the login that follows a pre-login page', LIMIT, async () => {
    const result = await run([{ url: '/slow', phase: 'pre-login' }, '/a'], {
      auth: { type: 'custom', login: async (page) => { await page.goto(`${baseUrl}/login`); } },
    });
    assert.deepEqual(result.pages.map((p) => p.status), ['error', 'ok']);
  });

  it('does not block URL discovery', LIMIT, async () => {
    await discoverUrls(`${baseUrl}/slow`, { timeoutMs: 1000 }).catch((error) => {
      assert.match(error.message, /Timeout/);
    });
  });
});
