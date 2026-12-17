'use strict';

const fs = require('node:fs');
const path = require('node:path');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function collectAllIssues(suiteResult) {
  const out = [];
  for (const page of suiteResult.pages || []) {
    for (const issue of page.issues || []) {
      out.push({
        scope: 'page',
        url: issue.url || page.url,
        viewport: issue.viewport || page.viewport,
        severity: issue.severity,
        auditor: issue.auditor,
        ruleId: issue.ruleId,
        kwcag: issue.kwcag || [],
        wcag: issue.wcag || [],
        selector: issue.selector || '',
        message: issue.message || '',
        evidence: issue.evidence || null,
      });
    }
  }
  for (const issue of suiteResult.suiteIssues || []) {
    out.push({
      scope: 'suite',
      url: issue.url || '(suite)',
      viewport: issue.viewport || 'all',
      severity: issue.severity,
      auditor: issue.auditor,
      ruleId: issue.ruleId,
      kwcag: issue.kwcag || [],
      wcag: issue.wcag || [],
      selector: issue.selector || '',
      message: issue.message || '',
      evidence: issue.evidence || null,
    });
  }
  return out;
}

function formatHtml(suiteResult) {
  const meta = suiteResult.meta || {};
  const summary = suiteResult.summary || {};
  const preflight = suiteResult.preflight || {};
  const pages = suiteResult.pages || [];
  const allIssues = collectAllIssues(suiteResult);

  const auditorList = [...new Set(allIssues.map((i) => i.auditor))].sort();
  const viewportList = [...new Set(allIssues.map((i) => i.viewport))].sort();

  const baselineDiff = suiteResult.baselineDiff || null;
  const baselineSection = baselineDiff
    ? `
    <section aria-labelledby="sec-baseline">
      <h2 id="sec-baseline">Baseline Diff</h2>
      <div class="cards">
        <div class="card card-defect"><div class="card-label">New Defects</div><div class="card-value">${baselineDiff.summary?.newDefects ?? 0}</div></div>
        <div class="card card-review"><div class="card-label">New Reviews</div><div class="card-value">${baselineDiff.summary?.newReviews ?? 0}</div></div>
        <div class="card"><div class="card-label">Resolved</div><div class="card-value">${baselineDiff.summary?.resolvedTotal ?? 0}</div></div>
        <div class="card"><div class="card-label">Unchanged</div><div class="card-value">${baselineDiff.summary?.unchangedTotal ?? 0}</div></div>
      </div>
    </section>`
    : '';

  const preflightRows = Object.entries(preflight)
    .filter(([, state]) => !state.ok)
    .map(([id, state]) => (
      `<tr><td><code>${escapeHtml(id)}</code></td><td><code>${escapeHtml(state.status)}</code></td><td>${escapeHtml(state.reason)}</td></tr>`
    ))
    .join('\n');

  const auditorRows = Object.entries(summary.byAuditor || {})
    .map(([id, c]) => (
      `<tr><td><code>${escapeHtml(id)}</code></td><td class="num">${c.defect}</td><td class="num">${c.review}</td><td class="num">${c.info}</td><td class="num"><strong>${c.total}</strong></td></tr>`
    ))
    .join('\n');

  const kwcagRows = Object.entries(summary.byKwcag || {})
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([code, c]) => (
      `<tr><td><code>${escapeHtml(code)}</code></td><td class="num">${c.defect}</td><td class="num">${c.review}</td><td class="num">${c.info}</td><td class="num"><strong>${c.total}</strong></td></tr>`
    ))
    .join('\n');

  const pageRows = pages
    .map((p) => (
      `<tr>`
      + `<td><code>${escapeHtml(p.viewport)}</code></td>`
      + `<td>${escapeHtml(p.url)}</td>`
      + `<td>${escapeHtml(p.title || '-')}</td>`
      + `<td><span class="badge badge-${p.status === 'ok' ? 'ok' : 'defect'}">${escapeHtml(p.status)}</span></td>`
      + `<td class="num">${p.counts?.defect ?? 0}</td>`
      + `<td class="num">${p.counts?.review ?? 0}</td>`
      + `<td class="num">${p.counts?.info ?? 0}</td>`
      + `<td class="num">${p.elapsedMs ?? 0} ms</td>`
      + `</tr>`
    ))
    .join('\n');

  const auditorOptions = auditorList
    .map((id) => `<option value="${escapeHtml(id)}">${escapeHtml(id)}</option>`)
    .join('');
  const viewportOptions = viewportList
    .map((vp) => `<option value="${escapeHtml(vp)}">${escapeHtml(vp)}</option>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>KWCAG 2.2 Accessibility Audit Report</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --text: #0f172a;
      --muted: #475569;
      --border: #cbd5e1;
      --accent: #1d4ed8;
      --defect-bg: #fee2e2;
      --defect-fg: #991b1b;
      --review-bg: #fef3c7;
      --review-fg: #92400e;
      --info-bg: #e0f2fe;
      --info-fg: #075985;
      --ok-bg: #dcfce7;
      --ok-fg: #166534;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .skip-link {
      position: absolute;
      left: -9999px;
      top: 0;
      background: var(--accent);
      color: #ffffff;
      padding: 8px 14px;
      z-index: 1000;
    }
    .skip-link:focus { left: 12px; top: 12px; outline: 2px solid #000; }
    header {
      background: #0f172a;
      color: #ffffff;
      padding: 20px 24px;
    }
    header h1 { margin: 0 0 8px; font-size: 1.5rem; }
    .meta-line { font-size: 0.9rem; color: #cbd5e1; display: flex; flex-wrap: wrap; gap: 16px; }
    main { max-width: 1280px; margin: 0 auto; padding: 24px; }
    section {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 20px;
      margin-bottom: 20px;
    }
    h2 { margin-top: 0; font-size: 1.2rem; border-bottom: 1px solid var(--border); padding-bottom: 8px; }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;
    }
    .card {
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 14px;
      background: #f8fafc;
    }
    .card-label { font-size: 0.82rem; color: var(--muted); }
    .card-value { font-size: 1.6rem; font-weight: 700; margin-top: 4px; }
    .card-defect .card-value { color: var(--defect-fg); }
    .card-review .card-value { color: var(--review-fg); }
    .card-info .card-value { color: var(--info-fg); }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    caption { text-align: left; font-weight: 600; margin-bottom: 8px; color: var(--muted); }
    th, td { border: 1px solid var(--border); padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; }
    td.num, th.num { text-align: right; white-space: nowrap; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.84rem;
      background: #f1f5f9;
      padding: 1px 4px;
      border-radius: 3px;
      word-break: break-all;
    }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .badge-defect { background: var(--defect-bg); color: var(--defect-fg); }
    .badge-review { background: var(--review-bg); color: var(--review-fg); }
    .badge-info { background: var(--info-bg); color: var(--info-fg); }
    .badge-ok { background: var(--ok-bg); color: var(--ok-fg); }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: flex-end;
      margin-bottom: 14px;
    }
    .filter-field { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; }
    .filter-field select, .filter-field input {
      padding: 6px 10px;
      border: 1px solid var(--border);
      border-radius: 4px;
      font-size: 0.9rem;
      min-width: 150px;
    }
    .filter-field input { min-width: 240px; }
    .filter-field select:focus, .filter-field input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
    .result-count { font-size: 0.88rem; color: var(--muted); margin-bottom: 8px; }
    .table-wrap { overflow-x: auto; }
  </style>
</head>
<body>
  <a class="skip-link" href="#main-content">본문 바로가기</a>
  <header>
    <h1>KWCAG 2.2 Accessibility Audit Report</h1>
    <div class="meta-line">
      <span>Execution: <strong>${escapeHtml(suiteResult.executionStatus || 'UNKNOWN')}</strong></span>
      <span>Evaluation: <strong>${escapeHtml(suiteResult.evaluationStatus || 'UNKNOWN')}</strong></span>
      <span>Viewports: ${escapeHtml((meta.viewports || []).join(', ') || '-')}</span>
      <span>Started: ${escapeHtml(meta.startedAt || '-')}</span>
      <span>Elapsed: ${escapeHtml(String(meta.elapsedMs ?? 0))} ms</span>
    </div>
  </header>
  <main id="main-content" tabindex="-1">
    <section aria-labelledby="sec-summary">
      <h2 id="sec-summary">1. Summary</h2>
      <div class="cards">
        <div class="card"><div class="card-label">Pages (OK / Total)</div><div class="card-value">${summary.pagesOk ?? 0} / ${summary.pagesTotal ?? 0}</div></div>
        <div class="card card-defect"><div class="card-label">Defects (defect)</div><div class="card-value">${summary.defect ?? 0}</div></div>
        <div class="card card-review"><div class="card-label">Manual Review (review)</div><div class="card-value">${summary.review ?? 0}</div></div>
        <div class="card card-info"><div class="card-label">Info (info)</div><div class="card-value">${summary.info ?? 0}</div></div>
        <div class="card"><div class="card-label">Total Issues</div><div class="card-value">${summary.total ?? 0}</div></div>
      </div>
    </section>

    ${baselineSection}

    ${preflightRows ? `
    <section aria-labelledby="sec-preflight">
      <h2 id="sec-preflight">2. Preflight Notices</h2>
      <div class="table-wrap">
        <table>
          <caption>사전 점검에서 제외되거나 건너뛴 auditor 목록</caption>
          <thead><tr><th scope="col">Auditor</th><th scope="col">Status</th><th scope="col">Reason</th></tr></thead>
          <tbody>${preflightRows}</tbody>
        </table>
      </div>
    </section>` : ''}

    <section aria-labelledby="sec-breakdown">
      <h2 id="sec-breakdown">3. Breakdown</h2>
      <div class="grid-2">
        <div class="table-wrap">
          <table>
            <caption>Auditor별 이슈 집계</caption>
            <thead><tr><th scope="col">Auditor</th><th scope="col" class="num">Defect</th><th scope="col" class="num">Review</th><th scope="col" class="num">Info</th><th scope="col" class="num">Total</th></tr></thead>
            <tbody>${auditorRows || '<tr><td colspan="5">No issues reported.</td></tr>'}</tbody>
          </table>
        </div>
        <div class="table-wrap">
          <table>
            <caption>KWCAG 2.2 항목별 이슈 집계</caption>
            <thead><tr><th scope="col">KWCAG</th><th scope="col" class="num">Defect</th><th scope="col" class="num">Review</th><th scope="col" class="num">Info</th><th scope="col" class="num">Total</th></tr></thead>
            <tbody>${kwcagRows || '<tr><td colspan="5">No KWCAG codes recorded.</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    </section>

    <section aria-labelledby="sec-issues">
      <h2 id="sec-issues">4. Issues Explorer</h2>
      <div class="filters">
        <div class="filter-field">
          <label for="f-severity">Severity</label>
          <select id="f-severity">
            <option value="all">All</option>
            <option value="defect">defect</option>
            <option value="review">review</option>
            <option value="info">info</option>
          </select>
        </div>
        <div class="filter-field">
          <label for="f-auditor">Auditor</label>
          <select id="f-auditor">
            <option value="all">All</option>
            ${auditorOptions}
          </select>
        </div>
        <div class="filter-field">
          <label for="f-viewport">Viewport</label>
          <select id="f-viewport">
            <option value="all">All</option>
            ${viewportOptions}
          </select>
        </div>
        <div class="filter-field">
          <label for="f-query">Search</label>
          <input id="f-query" type="search" placeholder="URL, ruleId, selector, message...">
        </div>
      </div>
      <div id="issue-count" class="result-count" aria-live="polite"></div>
      <div class="table-wrap">
        <table>
          <caption>필터링된 접근성 점검 이슈 상세 목록</caption>
          <thead>
            <tr>
              <th scope="col">Severity</th>
              <th scope="col">Auditor</th>
              <th scope="col">Rule</th>
              <th scope="col">KWCAG</th>
              <th scope="col">Viewport</th>
              <th scope="col">URL / Selector</th>
              <th scope="col">Message</th>
            </tr>
          </thead>
          <tbody id="issue-tbody"></tbody>
        </table>
      </div>
    </section>

    <section aria-labelledby="sec-pages">
      <h2 id="sec-pages">5. Audited Pages</h2>
      <div class="table-wrap">
        <table>
          <caption>점검 대상 페이지별 실행 결과 및 요약</caption>
          <thead>
            <tr>
              <th scope="col">Viewport</th>
              <th scope="col">URL</th>
              <th scope="col">Title</th>
              <th scope="col">Status</th>
              <th scope="col" class="num">Defect</th>
              <th scope="col" class="num">Review</th>
              <th scope="col" class="num">Info</th>
              <th scope="col" class="num">Elapsed</th>
            </tr>
          </thead>
          <tbody>${pageRows || '<tr><td colspan="8">No pages audited.</td></tr>'}</tbody>
        </table>
      </div>
    </section>
  </main>

  <script id="audit-data" type="application/json">${safeJsonForScript(allIssues)}</script>
  <script>
    (function () {
      const dataEl = document.getElementById('audit-data');
      const issues = JSON.parse(dataEl.textContent || '[]');
      const sevEl = document.getElementById('f-severity');
      const audEl = document.getElementById('f-auditor');
      const vpEl = document.getElementById('f-viewport');
      const queryEl = document.getElementById('f-query');
      const tbody = document.getElementById('issue-tbody');
      const countEl = document.getElementById('issue-count');

      function esc(v) {
        return String(v == null ? '' : v)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function render() {
        const sev = sevEl.value;
        const aud = audEl.value;
        const vp = vpEl.value;
        const q = (queryEl.value || '').trim().toLowerCase();

        const filtered = issues.filter((item) => {
          if (sev !== 'all' && item.severity !== sev) return false;
          if (aud !== 'all' && item.auditor !== aud) return false;
          if (vp !== 'all' && item.viewport !== vp) return false;
          if (q) {
            const hay = [item.url, item.ruleId, item.selector, item.message, (item.kwcag || []).join(' ')].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        countEl.textContent = 'Showing ' + filtered.length + ' of ' + issues.length + ' issues';
        if (filtered.length === 0) {
          tbody.innerHTML = '<tr><td colspan="7">No matching issues.</td></tr>';
          return;
        }
        tbody.innerHTML = filtered.map((item) => {
          const kw = (item.kwcag || []).map((c) => '<code>' + esc(c) + '</code>').join(' ') || '-';
          const target = '<div>' + esc(item.url) + '</div>' + (item.selector ? '<div><code>' + esc(item.selector) + '</code></div>' : '');
          return '<tr>'
            + '<td><span class="badge badge-' + esc(item.severity) + '">' + esc(item.severity) + '</span></td>'
            + '<td><code>' + esc(item.auditor) + '</code></td>'
            + '<td><code>' + esc(item.ruleId) + '</code></td>'
            + '<td>' + kw + '</td>'
            + '<td><code>' + esc(item.viewport) + '</code></td>'
            + '<td>' + target + '</td>'
            + '<td>' + esc(item.message) + '</td>'
            + '</tr>';
        }).join('');
      }

      sevEl.addEventListener('change', render);
      audEl.addEventListener('change', render);
      vpEl.addEventListener('change', render);
      queryEl.addEventListener('input', render);
      render();
    })();
  </script>
</body>
</html>
`;
}

function writeHtmlReport(suiteResult, filePath) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, formatHtml(suiteResult), 'utf8');
  return resolved;
}

module.exports = {
  formatHtml,
  writeHtmlReport,
  escapeHtml,
};
