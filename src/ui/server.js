'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const pkg = require('../../package.json');
const { listAuditors } = require('../auditors');
const { DEFAULT_CHECKS, STANDARDS, PROFILES } = require('../config/defaults');
const { isAllowedHost } = require('../config/scenarios');
const { discoverUrls } = require('../core/discover');
const { createJobManager, isSafeReportFileName } = require('./job-manager');
const { renderUiHtml } = require('./render-ui');

const MAX_BODY_BYTES = 1024 * 1024; // 1MB

const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
});

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error(`Request body exceeds limit (${maxBytes} bytes).`);
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        const err = new Error('Invalid JSON request body.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function isLoopbackAddress(address) {
  return /^(?:::ffff:)?127\./.test(address || '') || address === '::1';
}

/**
 * Other websites open in the same browser can send requests to this server.
 * Returns why a request is refused, or null when it comes from this UI or a non-browser client.
 */
function refuseForeignRequest(req, boundAddress) {
  const host = req.headers.host || '';
  // A foreign domain name pointed at 127.0.0.1 (DNS rebinding) still arrives with its own Host.
  if (isLoopbackAddress(boundAddress) && !isAllowedHost(`http://${host}`)) {
    return '허용되지 않는 Host로 들어온 요청입니다. 127.0.0.1 또는 localhost 주소로 접속해 주세요.';
  }
  if (req.method === 'GET' || req.method === 'HEAD') return null;

  const { origin } = req.headers;
  if (origin !== undefined) {
    let originHost = null;
    try {
      originHost = new URL(origin).host;
    } catch (_) {}
    if (!originHost || originHost !== new URL(`${new URL(origin).protocol}//${host}`).host) {
      return '다른 사이트에서 보낸 요청은 실행하지 않습니다.';
    }
  } else if (!['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) {
    return '다른 사이트에서 보낸 요청은 실행하지 않습니다.';
  }
  return null;
}

function createUiServer({ outputDir = './a11y-results', configPath = null } = {}) {
  const resolvedOutDir = path.resolve(outputDir);
  const jobManager = createJobManager({ outputDir: resolvedOutDir, configPath });
  const uiHtml = renderUiHtml({
    version: pkg.version,
    outputDir: resolvedOutDir,
    scenariosEnabled: Boolean(configPath),
  });

  const server = http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    } catch (_) {
      sendJson(res, 400, { error: 'Malformed request URL.' });
      return;
    }

    const pathname = parsedUrl.pathname;

    try {
      const boundAddress = server.address()?.address;
      const refusal = refuseForeignRequest(req, boundAddress);
      if (refusal) {
        sendJson(res, 403, { error: refusal });
        return;
      }

      // 1. UI Page
      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': "frame-ancestors 'none'",
        });
        res.end(uiHtml);
        return;
      }

      // 2. Metadata
      if (method === 'GET' && pathname === '/api/meta') {
        const defaultSet = new Set(DEFAULT_CHECKS);
        const auditors = listAuditors().map((a) => ({
          id: a.id,
          order: a.order,
          defaultEnabled: defaultSet.has(a.id),
          supportedViewports: a.supportedViewports,
        }));
        sendJson(res, 200, {
          version: pkg.version,
          outputDir: resolvedOutDir,
          activeJobId: jobManager.getActiveJobId(),
          standards: Object.values(STANDARDS),
          profiles: Object.values(PROFILES),
          auditors,
        });
        return;
      }

      // 3. Discover SPA / Site URLs
      if (method === 'POST' && pathname === '/api/discover') {
        const body = await readJsonBody(req);
        const targetUrl = String(body.url || '').trim();
        if (!/^https?:\/\//i.test(targetUrl)) {
          sendJson(res, 400, { error: '유효한 http(s) URL을 입력해 주세요.' });
          return;
        }
        const depth = body.depth !== undefined ? Number(body.depth) : 1;
        if (!Number.isInteger(depth) || depth < 1 || depth > 3) {
          sendJson(res, 400, { error: 'depth는 1~3 사이의 정수여야 합니다.' });
          return;
        }
        const maxUrls = body.maxUrls !== undefined ? Number(body.maxUrls) : 30;
        if (!Number.isInteger(maxUrls) || maxUrls < 1 || maxUrls > 100) {
          sendJson(res, 400, { error: 'maxUrls는 1~100 사이의 정수여야 합니다.' });
          return;
        }
        const readOnlyGuard = body.readOnlyGuard || 'strict';
        if (!['strict', 'navigation-only', 'off'].includes(readOnlyGuard)) {
          sendJson(res, 400, { error: `잘못된 readOnlyGuard 값입니다: "${readOnlyGuard}"` });
          return;
        }

        const result = await discoverUrls(targetUrl, {
          depth,
          maxUrls,
          readOnlyGuard,
          timeoutMs: 30000,
        });
        sendJson(res, 200, result);
        return;
      }

      // 4. Start Audit Job
      if (method === 'POST' && pathname === '/api/audit') {
        const body = await readJsonBody(req);
        const job = jobManager.startAuditJob(body);
        sendJson(res, 202, job);
        return;
      }

      // Scenarios send write requests, so they stay unavailable to other machines.
      if (pathname === '/api/scenarios') {
        if (configPath && !isLoopbackAddress(boundAddress)) {
          sendJson(res, 403, { error: '시나리오는 로컬 주소(127.0.0.1)로 실행한 UI에서만 사용할 수 있습니다.' });
          return;
        }
        if (method === 'GET') {
          sendJson(res, 200, { enabled: Boolean(configPath), scenarios: await jobManager.listScenarios() });
          return;
        }
        if (method === 'POST') {
          sendJson(res, 202, await jobManager.startScenarioJob(await readJsonBody(req)));
          return;
        }
      }

      // 5. Job SSE Events
      const eventsMatch = pathname.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/events$/);
      if (method === 'GET' && eventsMatch) {
        const jobId = eventsMatch[1];
        const existing = jobManager.getJob(jobId);
        if (!existing) {
          sendJson(res, 404, { error: '요청한 점검 작업을 찾을 수 없습니다.' });
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });

        let closed = false;
        const unsubscribe = jobManager.subscribeJob(jobId, (evt) => {
          if (closed || res.writableEnded) return;
          res.write(`event: ${evt.event}\ndata: ${JSON.stringify(evt.data)}\n\n`);
          if (evt.event === 'done' || evt.event === 'failed') {
            closed = true;
            res.end();
          }
        });

        req.on('close', () => {
          closed = true;
          if (typeof unsubscribe === 'function') unsubscribe();
        });
        return;
      }

      // 6. Job Snapshot
      const jobMatch = pathname.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)$/);
      if (method === 'GET' && jobMatch) {
        const job = jobManager.getJob(jobMatch[1]);
        if (!job) {
          sendJson(res, 404, { error: '요청한 점검 작업을 찾을 수 없습니다.' });
          return;
        }
        sendJson(res, 200, job);
        return;
      }

      // 7. Saved Reports List
      if (method === 'GET' && pathname === '/api/reports') {
        sendJson(res, 200, {
          outputDir: resolvedOutDir,
          reports: jobManager.listReports(),
        });
        return;
      }

      // 8. Serve Saved Report File
      const reportMatch = pathname.match(/^\/api\/reports\/(.+)$/);
      if (method === 'GET' && reportMatch) {
        let fileName;
        try {
          fileName = decodeURIComponent(reportMatch[1]);
        } catch (_) {
          sendJson(res, 400, { error: '잘못된 파일명 인코딩입니다.' });
          return;
        }

        if (!isSafeReportFileName(fileName)) {
          sendJson(res, 400, { error: '허용되지 않는 리포트 파일명입니다.' });
          return;
        }

        const fullPath = path.resolve(resolvedOutDir, fileName);
        if (!fullPath.startsWith(resolvedOutDir + path.sep) && fullPath !== resolvedOutDir) {
          sendJson(res, 400, { error: '잘못된 리포트 경로입니다.' });
          return;
        }
        if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
          sendJson(res, 404, { error: '리포트 파일을 찾을 수 없습니다.' });
          return;
        }

        const ext = path.extname(fileName).toLowerCase();
        const headers = {
          'Content-Type': CONTENT_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        };
        if (parsedUrl.searchParams.get('download') === '1') {
          headers['Content-Disposition'] = `attachment; filename="${fileName}"`;
        }
        res.writeHead(200, headers);
        fs.createReadStream(fullPath).pipe(res);
        return;
      }

      sendJson(res, 404, { error: `Not found: ${method} ${pathname}` });
    } catch (error) {
      const status = error && Number.isInteger(error.statusCode) ? error.statusCode : 400;
      sendJson(res, status, {
        error: error instanceof Error ? error.message : String(error),
        ...(error && error.code ? { code: error.code } : {}),
        ...(error && error.activeJobId ? { activeJobId: error.activeJobId } : {}),
      });
    }
  });

  return { server, jobManager, outputDir: resolvedOutDir };
}

async function startUiServer({
  host = '127.0.0.1',
  port = 3100,
  outputDir = './a11y-results',
  configPath = null,
} = {}) {
  const { server, jobManager, outputDir: resolvedOutDir } = createUiServer({ outputDir, configPath });

  if (configPath) {
    if (host !== 'localhost' && !isLoopbackAddress(host)) {
      throw new Error('--config runs scenarios that send write requests, so it cannot be combined with a non-local --host.');
    }
    if ((await jobManager.listScenarios()).length === 0) {
      throw new Error(`No "scenarios" defined in config: ${configPath}`);
    }
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const url = `http://${displayHost}:${actualPort}`;

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  };

  return {
    server,
    host,
    port: actualPort,
    url,
    outputDir: resolvedOutDir,
    jobManager,
    close,
  };
}

module.exports = {
  createUiServer,
  startUiServer,
};
