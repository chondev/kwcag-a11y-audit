'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { STANDARDS, PROFILES } = require('../config/defaults');
const { getRemediationGuide, VISUALLY_HIDDEN_SAMPLE } = require('./remediation-guides');
const { buildClientPromptHelpersScript } = require('./agent-prompt');
const { buildClientGroupHelpersScript, collectNumberedIssues, pageNameOf } = require('./issue-groups');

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
  return collectNumberedIssues(suiteResult)
    .map((item) => ({ ...item, guide: getRemediationGuide(item) }));
}

const EXECUTION_LABELS = Object.freeze({
  COMPLETED: '완료',
  PARTIAL: '부분 완료',
  FAILED: '실패',
  EMPTY: '대상 없음',
});

const EVALUATION_LABELS = Object.freeze({
  NO_ISSUES: '이상 없음',
  ISSUES_FOUND: '확정 결함 발견',
  MANUAL_REVIEW_REQUIRED: '수동 확인 필요',
  ISSUES_AND_MANUAL_REVIEW: '결함 및 수동 확인 필요',
  NO_RESULTS: '결과 없음',
});

const VIEWPORT_LABELS = Object.freeze({
  desktop: '데스크톱',
  mobile: '모바일',
  all: '전체',
});

const PREFLIGHT_STATUS_LABELS = Object.freeze({
  ready: '준비됨',
  skipped: '건너뜀',
  unavailable: '미등록',
});

function formatViewport(vp) {
  return VIEWPORT_LABELS[vp] ? `${VIEWPORT_LABELS[vp]}(${vp})` : String(vp || '-');
}

function isSafeHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

function renderUrlHtml(value) {
  const text = String(value ?? '');
  if (!isSafeHttpUrl(text)) return escapeHtml(text);
  const escaped = escapeHtml(text.trim());
  return `<a class="url-link" href="${escaped}" target="_blank" rel="noopener noreferrer" title="새 창 열림">${escaped}<span class="visually-hidden"> (새 창 열림)</span></a>`;
}

function renderVisuallyHiddenSample(issues) {
  const isUsed = issues.some(({ guide }) => (
    guide && [guide.summary, guide.after, guide.note].some((text) => String(text || '').includes('visually-hidden'))
  ));
  if (!isUsed) return '';

  return `<details id="visually-hidden-sample" class="guide-box sample-box">
        <summary>공통 예시 · visually-hidden 클래스 (화면에서만 숨기고 보조기술에는 제공)</summary>
        <div class="guide-body">
          <p class="guide-summary">해결 가이드의 예시 코드에 나오는 <code>visually-hidden</code>은 브라우저 기본 기능이 아니므로, 아래 CSS를 프로젝트 공통 스타일에 한 번 추가해야 합니다.</p>
          <div class="guide-code-grid">
            <div class="code-panel good">
              <div class="code-head"><span>CSS</span><button id="btn-copy-sample" type="button" class="btn-copy" aria-label="visually-hidden CSS 코드 복사">코드 복사</button></div>
              <pre><code id="visually-hidden-css">${escapeHtml(VISUALLY_HIDDEN_SAMPLE.css)}</code></pre>
            </div>
            <div class="code-panel good">
              <div class="code-head"><span>사용 예</span></div>
              <pre><code>${escapeHtml(VISUALLY_HIDDEN_SAMPLE.usage)}</code></pre>
            </div>
          </div>
          <p class="guide-note">같은 역할의 클래스(.sr-only, .blind 등)가 이미 있다면 그것을 사용하세요. 링크·버튼처럼 초점을 받는 요소에는 초점을 받았을 때 화면에 보이도록 별도 스타일이 필요합니다.</p>
        </div>
      </details>`;
}

function formatHtml(suiteResult) {
  const meta = suiteResult.meta || {};
  const summary = suiteResult.summary || {};
  const preflight = suiteResult.preflight || {};
  const pages = suiteResult.pages || [];
  const allIssues = collectAllIssues(suiteResult);

  const auditorList = [...new Set(allIssues.map((i) => i.auditor))].sort();
  const viewportList = [...new Set(allIssues.map((i) => i.viewport))].sort();
  const reportPromptMeta = {
    standard: meta.standard ? (STANDARDS[meta.standard]?.label || meta.standard) : null,
    profile: meta.profile ? (PROFILES[meta.profile]?.label || meta.profile) : null,
  };
  const clientHelpers = `${buildClientPromptHelpersScript()}\n\n${buildClientGroupHelpersScript()}`;

  const baselineDiff = suiteResult.baselineDiff || null;
  const baselineSection = baselineDiff
    ? `
    <section aria-labelledby="sec-baseline">
      <h2 id="sec-baseline">기준선 비교 (Baseline Diff)</h2>
      <div class="cards">
        <div class="card card-defect"><div class="card-label">신규 확정 결함</div><div class="card-value">${baselineDiff.summary?.newDefects ?? 0}</div></div>
        <div class="card card-review"><div class="card-label">신규 수동 확인</div><div class="card-value">${baselineDiff.summary?.newReviews ?? 0}</div></div>
        <div class="card"><div class="card-label">해결된 이슈</div><div class="card-value">${baselineDiff.summary?.resolvedTotal ?? 0}</div></div>
        <div class="card"><div class="card-label">유지된 이슈</div><div class="card-value">${baselineDiff.summary?.unchangedTotal ?? 0}</div></div>
      </div>
    </section>`
    : '';

  const preflightRows = Object.entries(preflight)
    .filter(([, state]) => !state.ok)
    .map(([id, state]) => (
      `<tr><td><code>${escapeHtml(id)}</code></td><td>${escapeHtml(PREFLIGHT_STATUS_LABELS[state.status] || state.status)}</td><td>${escapeHtml(state.reason)}</td></tr>`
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
      + `<td>${escapeHtml(formatViewport(p.viewport))}</td>`
      + `<td>${pageNameOf(p) ? `${escapeHtml(pageNameOf(p))}<br>` : ''}${renderUrlHtml(p.url)}</td>`
      + `<td>${escapeHtml(p.title || '-')}</td>`
      + `<td><span class="badge badge-${p.status === 'ok' ? 'ok' : 'defect'}">${p.status === 'ok' ? '정상' : '오류'}</span>${p.error ? `<br>${escapeHtml(p.error)}` : ''}</td>`
      + `<td class="num">${p.counts?.defect ?? 0}</td>`
      + `<td class="num">${p.counts?.review ?? 0}</td>`
      + `<td class="num">${p.counts?.info ?? 0}</td>`
      + `<td class="num">${p.elapsedMs ?? 0} ms</td>`
      + `</tr>`
    ))
    .join('\n');

  const sections = ['summary', ...(preflightRows ? ['preflight'] : []), 'breakdown', 'issues', 'pages'];
  const sectionNo = (id) => sections.indexOf(id) + 1;

  const auditorOptions = auditorList
    .map((id) => `<option value="${escapeHtml(id)}">${escapeHtml(id)}</option>`)
    .join('');
  const viewportOptions = viewportList
    .map((vp) => `<option value="${escapeHtml(vp)}">${escapeHtml(formatViewport(vp))}</option>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>KWCAG 2.2 웹 접근성 점검 리포트</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --text: #0f172a;
      --muted: #475569;
      --border: #cbd5e1;
      --accent: #1d4ed8;
      --defect-bg: #fef2f2;
      --defect-badge-bg: #fee2e2;
      --defect-border: #dc2626;
      --defect-fg: #b91c1c;
      --review-bg: #fefce8;
      --review-badge-bg: #fef08a;
      --review-border: #eab308;
      --review-fg: #854d0e;
      --info-bg: #f0f9ff;
      --info-badge-bg: #e0f2fe;
      --info-border: #0284c7;
      --info-fg: #0369a1;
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
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    .url-link { color: var(--accent); text-decoration: underline; word-break: break-all; display: inline-block; min-width: 24px; min-height: 24px; }
    .url-link:hover { color: #1e3a8a; }
    .url-link:focus { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 2px; }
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
      min-width: 0;
    }
    .card-label { font-size: 0.82rem; color: var(--muted); }
    .card-value { font-size: 1.6rem; font-weight: 700; margin-top: 4px; }
    .card-defect { background: var(--defect-bg); border-left: 4px solid var(--defect-border); }
    .card-defect .card-value { color: var(--defect-fg); }
    .card-review { background: var(--review-bg); border-left: 4px solid var(--review-border); }
    .card-review .card-value { color: var(--review-fg); }
    .card-info { background: var(--info-bg); border-left: 4px solid var(--info-border); }
    .card-info .card-value { color: var(--info-fg); }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    caption { text-align: left; font-weight: 600; margin-bottom: 8px; color: var(--muted); }
    th, td { border: 1px solid var(--border); padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; white-space: nowrap; word-break: keep-all; }
    td { overflow-wrap: anywhere; }
    .issues-table td[data-label="선택"],
    .issues-table td[data-label="번호"],
    .issues-table td[data-label="심각도"],
    .issues-table td[data-label="점검기"],
    .issues-table td[data-label="KWCAG"],
    .issues-table td[data-label="뷰포트"] { white-space: nowrap; }
    .sel-col { width: 38px; text-align: center; }
    .sel-col input[type="checkbox"] {
      width: 24px;
      height: 24px;
      margin: 0;
      vertical-align: middle;
      cursor: pointer;
      accent-color: var(--accent);
    }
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
      white-space: nowrap;
    }
    .badge-defect { background: var(--defect-badge-bg); color: var(--defect-fg); border: 1px solid #fca5a5; }
    .badge-review { background: var(--review-badge-bg); color: var(--review-fg); border: 1px solid #facc15; }
    .badge-info { background: var(--info-badge-bg); color: var(--info-fg); border: 1px solid #7dd3fc; }
    .badge-ok { background: var(--ok-bg); color: var(--ok-fg); border: 1px solid #86efac; }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: flex-end;
      margin-bottom: 14px;
    }
    .filter-field { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; min-width: 0; }
    .filter-field select, .filter-field input {
      padding: 6px 10px;
      border: 1px solid var(--border);
      border-radius: 4px;
      font-size: 0.9rem;
      min-width: 150px;
      max-width: 100%;
    }
    .filter-field input { min-width: 240px; }
    .filter-field select:focus, .filter-field input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
    .result-count { font-size: 0.88rem; color: var(--muted); margin: 0; }
    .issue-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 10px;
    }
    .toolbar-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn-toolbar {
      min-height: 32px;
      padding: 4px 12px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: #ffffff;
      color: var(--text);
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn-toolbar:hover:not(:disabled) { background: #f1f5f9; }
    .btn-toolbar:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .btn-toolbar:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-toolbar.btn-prompt {
      background: var(--accent);
      border-color: var(--accent);
      color: #ffffff;
    }
    .btn-toolbar.btn-prompt:hover:not(:disabled) { background: #1e40af; }
    .btn-toolbar.copied { background: #166534; border-color: #166534; color: #ffffff; }
    .hidden { display: none !important; }
    .page-list > summary { cursor: pointer; min-height: 24px; color: #1e40af; font-weight: 600; }
    .page-list > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .page-list ul { margin: 4px 0 8px; padding-left: 18px; }
    .page-list li { margin-bottom: 6px; }
    .contrast-check { margin-top: 4px; font-size: 0.85rem; font-weight: 600; }
    .msg-wrap { min-width: 0; flex: 1 1 auto; }
    .guide-box {
      margin-top: 8px;
      border: 1px solid #bfdbfe;
      border-radius: 6px;
      background: #f8fafc;
      overflow: hidden;
    }
    .sample-box { margin: 0 0 12px; }
    .code-panel pre:focus-visible { outline: 2px solid #93c5fd; outline-offset: -2px; }
    .table-wrap:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .guide-box > summary {
      cursor: pointer;
      padding: 6px 10px;
      font-size: 0.83rem;
      font-weight: 600;
      color: #1e40af;
      background: #eff6ff;
      user-select: none;
    }
    .guide-box > summary:hover { background: #dbeafe; }
    .guide-box > summary:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: -2px;
    }
    .guide-body { padding: 10px 12px; font-size: 0.85rem; }
    .guide-summary { margin: 0 0 8px; color: var(--text); }
    .guide-note { margin: 8px 0 0; font-size: 0.8rem; color: var(--muted); }
    .guide-code-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
      gap: 10px;
    }
    .code-panel {
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      min-width: 0;
      background: #0f172a;
    }
    .code-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 10px;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .code-panel.bad .code-head { background: #fee2e2; color: #991b1b; }
    .code-panel.good .code-head { background: #dcfce7; color: #166534; }
    .code-panel pre {
      margin: 0;
      padding: 10px;
      overflow-x: auto;
      font-size: 0.79rem;
      line-height: 1.45;
      color: #f8fafc;
      background: #0f172a;
    }
    .code-panel pre code {
      background: transparent;
      color: inherit;
      padding: 0;
      border-radius: 0;
      word-break: normal;
      white-space: pre;
      font-size: inherit;
    }
    .code-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .guide-fallback-actions { margin-top: 8px; }
    .btn-copy, .btn-copy-prompt {
      min-height: 26px;
      padding: 2px 10px;
      border-radius: 4px;
      border: 1px solid #166534;
      background: #ffffff;
      color: #166534;
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn-copy-prompt { border-color: var(--accent); color: var(--accent); }
    .btn-copy:hover { background: #f0fdf4; }
    .btn-copy-prompt:hover { background: #eff6ff; }
    .btn-copy:focus-visible, .btn-copy-prompt:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .btn-copy.copied { background: #166534; color: #ffffff; }
    .btn-copy-prompt.copied { background: var(--accent); color: #ffffff; }
    .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; max-width: 100%; min-width: 0; }
    @media (max-width: 720px) {
      header { padding: 16px; }
      header h1 { font-size: 1.25rem; }
      .meta-line { gap: 8px 14px; font-size: 0.82rem; }
      main { padding: 12px; }
      section { padding: 14px; margin-bottom: 14px; }
      h2 { font-size: 1.08rem; }
      .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .card { padding: 12px; }
      .card-value { font-size: 1.35rem; }
      .grid-2 { grid-template-columns: 1fr; }
      .filters { display: grid; grid-template-columns: 1fr; gap: 10px; }
      .filter-field select, .filter-field input { width: 100%; min-width: 0; }
      .issues-table thead { display: none; }
      .issues-table, .issues-table caption, .issues-table tbody, .issues-table tr, .issues-table td { display: block; width: 100%; }
      .issues-table caption { margin-bottom: 10px; white-space: normal; }
      .issues-table tr {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 10px 12px;
        margin-bottom: 10px;
        background: #ffffff;
      }
      .issues-table td {
        border: 0;
        padding: 4px 0;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: baseline;
        text-align: left;
      }
      .issues-table td.num { text-align: left; }
      .issues-table td::before {
        content: attr(data-label);
        font-weight: 600;
        color: var(--muted);
        font-size: 0.8rem;
        min-width: 72px;
        flex-shrink: 0;
      }
      .issues-table td.empty-row { display: block; text-align: center; }
      .issues-table td.empty-row::before { content: none; }
    }
  </style>
</head>
<body>
  <a class="skip-link" href="#main-content">본문 바로가기</a>
  <header>
    <h1>KWCAG 2.2 웹 접근성 점검 리포트</h1>
    <div class="meta-line">
      <span>실행 상태: <strong>${escapeHtml(EXECUTION_LABELS[suiteResult.executionStatus] || suiteResult.executionStatus || '미확인')}</strong></span>
      <span>평가 상태: <strong>${escapeHtml(EVALUATION_LABELS[suiteResult.evaluationStatus] || suiteResult.evaluationStatus || '미확인')}</strong></span>
      ${meta.standard ? `<span>규격 수준: <strong>${escapeHtml(STANDARDS[meta.standard]?.label || meta.standard)}</strong></span>` : ''}
      ${meta.profile ? `<span>점검 강도: <strong>${escapeHtml(PROFILES[meta.profile]?.label || meta.profile)}</strong></span>` : ''}
      <span>뷰포트: ${escapeHtml((meta.viewports || []).map(formatViewport).join(', ') || '-')}</span>
      <span>시작 시각: ${escapeHtml(meta.startedAt || '-')}</span>
      <span>소요 시간: ${escapeHtml(String(meta.elapsedMs ?? 0))} ms</span>
    </div>
  </header>
  <main id="main-content" tabindex="-1">
    <section aria-labelledby="sec-summary">
      <h2 id="sec-summary">${sectionNo('summary')}. 점검 요약</h2>
      <div class="cards">
        <div class="card"><div class="card-label">점검 페이지 (정상 / 전체)</div><div class="card-value">${summary.pagesOk ?? 0} / ${summary.pagesTotal ?? 0}</div></div>
        <div class="card card-defect"><div class="card-label">확정 결함 (defect)</div><div class="card-value">${summary.defect ?? 0}</div></div>
        <div class="card card-review"><div class="card-label">수동 확인 (review)</div><div class="card-value">${summary.review ?? 0}</div></div>
        <div class="card card-info"><div class="card-label">참고 (info)</div><div class="card-value">${summary.info ?? 0}</div></div>
        <div class="card"><div class="card-label">전체 이슈</div><div class="card-value">${summary.total ?? 0}</div></div>
      </div>
    </section>

    ${baselineSection}

    ${preflightRows ? `
    <section aria-labelledby="sec-preflight">
      <h2 id="sec-preflight">${sectionNo('preflight')}. 사전 점검 안내</h2>
      <div class="table-wrap">
        <table>
          <caption>사전 점검에서 제외되거나 건너뛴 점검기 목록</caption>
          <thead><tr><th scope="col">점검기</th><th scope="col">상태</th><th scope="col">사유</th></tr></thead>
          <tbody>${preflightRows}</tbody>
        </table>
      </div>
    </section>` : ''}

    <section aria-labelledby="sec-breakdown">
      <h2 id="sec-breakdown">${sectionNo('breakdown')}. 항목별 집계</h2>
      <div class="grid-2">
        <div class="table-wrap">
          <table>
            <caption>점검기별 이슈 집계</caption>
            <thead><tr><th scope="col">점검기</th><th scope="col" class="num">확정 결함</th><th scope="col" class="num">수동 확인</th><th scope="col" class="num">참고</th><th scope="col" class="num">합계</th></tr></thead>
            <tbody>${auditorRows || '<tr><td colspan="5">검출된 이슈가 없습니다.</td></tr>'}</tbody>
          </table>
        </div>
        <div class="table-wrap">
          <table>
            <caption>KWCAG 2.2 항목별 이슈 집계</caption>
            <thead><tr><th scope="col">KWCAG 항목</th><th scope="col" class="num">확정 결함</th><th scope="col" class="num">수동 확인</th><th scope="col" class="num">참고</th><th scope="col" class="num">합계</th></tr></thead>
            <tbody>${kwcagRows || '<tr><td colspan="5">기록된 KWCAG 항목이 없습니다.</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    </section>

    <section aria-labelledby="sec-issues">
      <h2 id="sec-issues">${sectionNo('issues')}. 이슈 상세 탐색</h2>
      <div class="filters">
        <div class="filter-field">
          <label for="f-severity">심각도</label>
          <select id="f-severity">
            <option value="all">전체</option>
            <option value="defect">확정 결함 (defect)</option>
            <option value="review">수동 확인 (review)</option>
            <option value="info">참고 (info)</option>
          </select>
        </div>
        <div class="filter-field">
          <label for="f-auditor">점검기</label>
          <select id="f-auditor">
            <option value="all">전체</option>
            ${auditorOptions}
          </select>
        </div>
        <div class="filter-field">
          <label for="f-viewport">뷰포트</label>
          <select id="f-viewport">
            <option value="all">전체</option>
            ${viewportOptions}
          </select>
        </div>
        <div class="filter-field">
          <label for="f-query">검색</label>
          <input id="f-query" type="search" placeholder="#번호, 화면 이름, URL, 규칙 ID, 선택자, 내용 검색...">
        </div>
      </div>
      <div class="issue-toolbar">
        <div id="issue-count" class="result-count" aria-live="polite"></div>
        <div class="toolbar-actions">
          <button id="btn-clear-selection" type="button" class="btn-toolbar hidden">선택 해제</button>
          <button id="btn-copy-batch-prompt" type="button" class="btn-toolbar btn-prompt">현재 필터 AI 프롬프트 복사 (0건)</button>
        </div>
      </div>
      <div id="copy-status" class="visually-hidden" role="status" aria-live="polite"></div>
      ${renderVisuallyHiddenSample(allIssues)}
      <div class="table-wrap">
        <table class="issues-table">
          <caption>필터링된 접근성 점검 이슈 상세 목록</caption>
          <thead>
            <tr>
              <th scope="col" class="sel-col"><input id="select-all-issues" type="checkbox" aria-label="현재 표시된 이슈 전체 선택"></th>
              <th scope="col" class="num">번호</th>
              <th scope="col">심각도</th>
              <th scope="col">점검기</th>
              <th scope="col">규칙</th>
              <th scope="col">KWCAG</th>
              <th scope="col">뷰포트</th>
              <th scope="col">화면 / 선택자</th>
              <th scope="col">내용</th>
            </tr>
          </thead>
          <tbody id="issue-tbody"></tbody>
        </table>
      </div>
    </section>

    <section aria-labelledby="sec-pages">
      <h2 id="sec-pages">${sectionNo('pages')}. 점검 페이지 목록</h2>
      <div class="table-wrap">
        <table>
          <caption>점검 대상 페이지별 실행 결과 및 요약</caption>
          <thead>
            <tr>
              <th scope="col">뷰포트</th>
              <th scope="col">화면 / URL</th>
              <th scope="col">문서 제목</th>
              <th scope="col">상태</th>
              <th scope="col" class="num">확정 결함</th>
              <th scope="col" class="num">수동 확인</th>
              <th scope="col" class="num">참고</th>
              <th scope="col" class="num">소요 시간</th>
            </tr>
          </thead>
          <tbody>${pageRows || '<tr><td colspan="8">점검된 페이지가 없습니다.</td></tr>'}</tbody>
        </table>
      </div>
    </section>
  </main>

  <script id="audit-data" type="application/json">${safeJsonForScript(allIssues)}</script>
  <script id="audit-meta" type="application/json">${safeJsonForScript(reportPromptMeta)}</script>
  <script>
    (function () {
      ${clientHelpers}

      const dataEl = document.getElementById('audit-data');
      const metaEl = document.getElementById('audit-meta');
      const issues = JSON.parse(dataEl.textContent || '[]');
      const reportMeta = JSON.parse((metaEl && metaEl.textContent) || '{}');
      const sevEl = document.getElementById('f-severity');
      const audEl = document.getElementById('f-auditor');
      const vpEl = document.getElementById('f-viewport');
      const queryEl = document.getElementById('f-query');
      const tbody = document.getElementById('issue-tbody');
      const countEl = document.getElementById('issue-count');
      const copyStatusEl = document.getElementById('copy-status');
      const selectAllEl = document.getElementById('select-all-issues');
      const batchCopyBtn = document.getElementById('btn-copy-batch-prompt');
      const clearSelBtn = document.getElementById('btn-clear-selection');
      const sevLabels = { defect: '확정 결함', review: '수동 확인', info: '참고' };
      const issueByNo = new Map();
      const selectedNos = new Set();
      let lastFiltered = [];
      let lastGroups = [];
      issues.forEach((item) => { issueByNo.set(String(item.no), item); });

      function esc(v) {
        return String(v == null ? '' : v)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function renderUrl(u) {
        const s = String(u == null ? '' : u).trim();
        if (!new RegExp('^https?://', 'i').test(s)) return esc(s);
        const safe = esc(s);
        return '<a class="url-link" href="' + safe + '" target="_blank" rel="noopener noreferrer" title="새 창 열림">'
          + safe + '<span class="visually-hidden"> (새 창 열림)</span></a>';
      }

      function groupLabel(group) {
        const rest = group.items.length - 1;
        return '#' + group.first.no + (rest > 0 ? ' 외 ' + rest + '건' : '');
      }

      function groupNos(group) {
        return group.items.map((item) => item.no).join(',');
      }

      function renderPage(page) {
        return (page.name ? '<div>' + esc(page.name) + '</div>' : '') + '<div>' + renderUrl(page.url) + '</div>';
      }

      function renderPages(group) {
        if (group.pages.length === 1) return renderPage(group.pages[0]);
        const hasViewports = new Set(group.pages.map((page) => page.viewport)).size > 1;
        return '<details class="page-list"><summary>' + group.pages.length + '개 화면에서 반복 · 목록 보기</summary><ul>'
          + group.pages.map((page) => {
            const check = formatContrastChecks([page.contrastCheck]);
            return '<li><strong>' + esc(formatIssueNumberRanges(page.nos)) + '</strong>'
              + (hasViewports ? ' <code>' + esc(page.viewport) + '</code>' : '')
              + renderPage(page)
              + (check ? '<div>' + esc(check) + '</div>' : '')
              + '</li>';
          }).join('')
          + '</ul></details>';
      }

      function renderGuide(group) {
        const item = group.first;
        const label = groupLabel(group);
        const g = item.guide;
        if (!g || !g.after) {
          return '<div class="guide-fallback-actions">'
            + '<button type="button" class="btn-copy-prompt" data-issue-no="' + esc(item.no) + '" aria-label="이슈 ' + esc(label) + ' AI 프롬프트 복사">AI 프롬프트 복사</button>'
            + '</div>';
        }
        let panels = '';
        if (g.before) {
          panels += '<div class="code-panel bad">'
            + '<div class="code-head"><span>수정 전 (문제 패턴)</span></div>'
            + '<pre><code>' + esc(g.before) + '</code></pre>'
            + '</div>';
        }
        panels += '<div class="code-panel good">'
          + '<div class="code-head">'
          + '<span>수정 후 (권장 예시)</span>'
          + '<div class="code-actions">'
          + '<button type="button" class="btn-copy" data-issue-no="' + esc(item.no) + '" aria-label="이슈 ' + esc(label) + ' 권장 예시 코드 복사">코드 복사</button>'
          + '<button type="button" class="btn-copy-prompt" data-issue-no="' + esc(item.no) + '" aria-label="이슈 ' + esc(label) + ' AI 프롬프트 복사">AI 프롬프트 복사</button>'
          + '</div>'
          + '</div>'
          + '<pre><code>' + esc(g.after) + '</code></pre>'
          + '</div>';
        return '<details class="guide-box">'
          + '<summary>해결 가이드 · 예시 코드 보기</summary>'
          + '<div class="guide-body">'
          + '<p class="guide-summary">' + esc(g.summary) + '</p>'
          + '<div class="guide-code-grid">' + panels + '</div>'
          + (g.note ? '<p class="guide-note">' + esc(g.note) + '</p>' : '')
          + '</div>'
          + '</details>';
      }

      function copyTextFallback(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
          ok = document.execCommand('copy');
        } catch (_) {
          ok = false;
        }
        document.body.removeChild(ta);
        return ok;
      }

      async function copyCode(text) {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          try {
            await navigator.clipboard.writeText(text);
            return true;
          } catch (_) {}
        }
        return copyTextFallback(text);
      }

      function updateToolbarState() {
        const selCount = selectedNos.size;
        const filtCount = lastFiltered.length;
        countEl.textContent = '전체 ' + issues.length + '건 중 ' + filtCount + '건 표시'
          + (lastGroups.length < filtCount ? (' · 같은 문제를 묶어 ' + lastGroups.length + '줄') : '')
          + (selCount > 0 ? (' · ' + selCount + '건 선택됨') : '');

        if (selCount > 0) {
          batchCopyBtn.textContent = '선택 항목 AI 프롬프트 복사 (' + selCount + '건)';
          batchCopyBtn.disabled = false;
          clearSelBtn.classList.remove('hidden');
        } else {
          batchCopyBtn.textContent = '현재 필터 AI 프롬프트 복사 (' + filtCount + '건)';
          batchCopyBtn.disabled = filtCount === 0;
          clearSelBtn.classList.add('hidden');
        }

        if (selectAllEl) {
          if (filtCount === 0) {
            selectAllEl.checked = false;
            selectAllEl.indeterminate = false;
          } else {
            let checkedVisible = 0;
            for (let i = 0; i < filtCount; i += 1) {
              if (selectedNos.has(String(lastFiltered[i].no))) checkedVisible += 1;
            }
            selectAllEl.checked = checkedVisible === filtCount;
            selectAllEl.indeterminate = checkedVisible > 0 && checkedVisible < filtCount;
          }
        }
      }

      function syncRowChecks() {
        tbody.querySelectorAll('.issue-select').forEach(function (cb) {
          const nos = cb.getAttribute('data-issue-nos').split(',');
          const count = nos.filter((no) => selectedNos.has(no)).length;
          cb.checked = count === nos.length;
          cb.indeterminate = count > 0 && count < nos.length;
        });
      }

      tbody.addEventListener('change', function (ev) {
        const cb = ev.target && ev.target.closest ? ev.target.closest('.issue-select') : null;
        if (!cb) return;
        cb.getAttribute('data-issue-nos').split(',').forEach(function (no) {
          if (cb.checked) selectedNos.add(no);
          else selectedNos.delete(no);
        });
        updateToolbarState();
      });

      if (selectAllEl) {
        selectAllEl.addEventListener('change', function () {
          const check = selectAllEl.checked;
          for (let i = 0; i < lastFiltered.length; i += 1) {
            const no = String(lastFiltered[i].no);
            if (check) selectedNos.add(no);
            else selectedNos.delete(no);
          }
          syncRowChecks();
          updateToolbarState();
        });
      }

      clearSelBtn.addEventListener('click', function () {
        selectedNos.clear();
        syncRowChecks();
        updateToolbarState();
      });

      batchCopyBtn.addEventListener('click', async function () {
        const targets = selectedNos.size > 0
          ? issues.filter((item) => selectedNos.has(String(item.no)))
          : lastFiltered;
        if (targets.length === 0) return;

        const promptText = buildBatchIssuesPrompt(targets, reportMeta, { maxGroups: 30 });
        const copied = await copyCode(promptText);
        if (copied) {
          batchCopyBtn.textContent = '프롬프트 복사됨 ✓ (' + targets.length + '건)';
          batchCopyBtn.classList.add('copied');
          if (copyStatusEl) copyStatusEl.textContent = '이슈 ' + targets.length + '건에 대한 AI 에이전트 프롬프트가 클립보드에 복사되었습니다.';
          setTimeout(function () {
            batchCopyBtn.classList.remove('copied');
            updateToolbarState();
          }, 1800);
        } else {
          if (copyStatusEl) copyStatusEl.textContent = '클립보드 복사에 실패했습니다.';
        }
      });

      tbody.addEventListener('click', async function (ev) {
        const promptBtn = ev.target && ev.target.closest ? ev.target.closest('.btn-copy-prompt') : null;
        if (promptBtn) {
          const no = promptBtn.getAttribute('data-issue-no');
          const group = lastGroups.find((g) => String(g.first.no) === no);
          if (!group) return;
          const promptText = buildSingleIssuePrompt(Object.assign({}, group.first, {
            pages: group.pages,
            contrastNote: formatContrastChecks(group.pages.map((page) => page.contrastCheck)),
          }), reportMeta);
          const copied = await copyCode(promptText);
          if (copied) {
            promptBtn.textContent = '프롬프트 복사됨 ✓';
            promptBtn.classList.add('copied');
            if (copyStatusEl) copyStatusEl.textContent = '이슈 #' + no + ' AI 에이전트 프롬프트가 클립보드에 복사되었습니다.';
            setTimeout(function () {
              promptBtn.textContent = 'AI 프롬프트 복사';
              promptBtn.classList.remove('copied');
            }, 1800);
          } else {
            promptBtn.textContent = '복사 실패';
            if (copyStatusEl) copyStatusEl.textContent = '클립보드 복사에 실패했습니다.';
          }
          return;
        }

        const btn = ev.target && ev.target.closest ? ev.target.closest('.btn-copy') : null;
        if (!btn) return;
        const no = btn.getAttribute('data-issue-no');
        const item = issueByNo.get(no);
        if (!item || !item.guide || !item.guide.after) return;
        const copied = await copyCode(item.guide.after);
        if (copied) {
          btn.textContent = '복사됨 ✓';
          btn.classList.add('copied');
          if (copyStatusEl) copyStatusEl.textContent = '이슈 #' + no + ' 권장 예시 코드가 클립보드에 복사되었습니다.';
          setTimeout(function () {
            btn.textContent = '코드 복사';
            btn.classList.remove('copied');
          }, 1800);
        } else {
          btn.textContent = '복사 실패';
          if (copyStatusEl) copyStatusEl.textContent = '클립보드 복사에 실패했습니다. 코드를 직접 선택해 복사해 주세요.';
        }
      });

      const sampleBtn = document.getElementById('btn-copy-sample');
      if (sampleBtn) {
        sampleBtn.addEventListener('click', async function () {
          const copied = await copyCode(document.getElementById('visually-hidden-css').textContent);
          sampleBtn.textContent = copied ? '복사됨 ✓' : '복사 실패';
          sampleBtn.classList.toggle('copied', copied);
          if (copyStatusEl) {
            copyStatusEl.textContent = copied
              ? 'visually-hidden CSS 코드가 클립보드에 복사되었습니다.'
              : '클립보드 복사에 실패했습니다. 코드를 직접 선택해 복사해 주세요.';
          }
          setTimeout(function () {
            sampleBtn.textContent = '코드 복사';
            sampleBtn.classList.remove('copied');
          }, 1800);
        });
      }

      // Horizontally scrollable areas need focus so that they can be scrolled with the keyboard.
      function updateScrollAreas() {
        document.querySelectorAll('.table-wrap, .code-panel pre').forEach(function (area) {
          if (area.scrollWidth > area.clientWidth) {
            const caption = area.querySelector('caption');
            area.setAttribute('tabindex', '0');
            area.setAttribute('role', 'group');
            area.setAttribute('aria-label', (caption ? caption.textContent : '예시 코드') + ' (가로 스크롤 영역)');
          } else if (area !== document.activeElement) {
            ['tabindex', 'role', 'aria-label'].forEach(function (name) { area.removeAttribute(name); });
          }
        });
      }
      window.addEventListener('resize', updateScrollAreas);
      document.addEventListener('toggle', updateScrollAreas, true);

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
            if (new RegExp('^#[0-9]+$').test(q)) {
              if (('#' + item.no) !== q) return false;
            } else {
              const hay = ['#' + item.no, item.pageName, item.url, item.ruleId, item.selector, item.message, (item.kwcag || []).join(' ')].join(' ').toLowerCase();
              if (!hay.includes(q)) return false;
            }
          }
          return true;
        });

        lastFiltered = filtered;
        lastGroups = groupRepeatedIssues(filtered);
        if (filtered.length === 0) {
          tbody.innerHTML = '<tr><td class="empty-row" colspan="9">조건에 맞는 이슈가 없습니다.</td></tr>';
          updateToolbarState();
          updateScrollAreas();
          return;
        }
        tbody.innerHTML = lastGroups.map((group) => {
          const item = group.first;
          const kw = (item.kwcag || []).map((c) => '<code>' + esc(c) + '</code>').join(' ') || '-';
          const target = '<div class="msg-wrap">' + renderPages(group) + (item.selector ? '<div><code>' + esc(item.selector) + '</code></div>' : '') + '</div>';
          const label = sevLabels[item.severity] || item.severity;
          const check = formatContrastChecks(group.pages.map((page) => page.contrastCheck));
          const viewports = Array.from(new Set(group.pages.map((page) => page.viewport)));
          const content = '<div class="msg-wrap"><div>' + esc(item.message) + '</div>'
            + (check ? '<div class="contrast-check">' + esc(check) + '</div>' : '')
            + renderGuide(group) + '</div>';
          return '<tr>'
            + '<td class="sel-col" data-label="선택"><input type="checkbox" class="issue-select" data-issue-nos="' + esc(groupNos(group)) + '" aria-label="이슈 ' + esc(groupLabel(group)) + ' 선택"></td>'
            + '<td class="num" data-label="번호"><strong>' + esc(groupLabel(group)) + '</strong></td>'
            + '<td data-label="심각도"><span class="badge badge-' + esc(item.severity) + '">' + esc(label) + '</span></td>'
            + '<td data-label="점검기"><code>' + esc(item.auditor) + '</code></td>'
            + '<td data-label="규칙"><code>' + esc(item.ruleId) + '</code></td>'
            + '<td data-label="KWCAG">' + kw + '</td>'
            + '<td data-label="뷰포트">' + viewports.map((v) => '<code>' + esc(v) + '</code>').join('<br>') + '</td>'
            + '<td data-label="대상">' + target + '</td>'
            + '<td data-label="내용">' + content + '</td>'
            + '</tr>';
        }).join('');
        syncRowChecks();
        updateToolbarState();
        updateScrollAreas();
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
