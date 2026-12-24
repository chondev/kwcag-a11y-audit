'use strict';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SCENARIO_SECTION = `
    <section class="card" aria-labelledby="sec-scenario">
      <h2 id="sec-scenario">다단계 시나리오 점검</h2>
      <p class="hint" style="margin-top: 0;">설정 파일에 적은 단계를 순서대로 실행하며 화면을 점검합니다. 위 1·2번의 URL과 옵션은 적용하지 않고 설정 파일의 값을 사용합니다.</p>
      <div class="row" style="margin-top: 12px;">
        <div class="field grow">
          <label for="scenario-select">시나리오</label>
          <select id="scenario-select"></select>
        </div>
        <button id="btn-reload-scenarios" type="button" class="btn btn-secondary">설정 다시 읽기</button>
      </div>
      <div id="scenario-plan" class="scenario-plan" role="region" aria-label="실행 내용 확인"></div>
      <div id="scenario-run" class="hidden">
        <label class="check-item"><input id="scenario-confirm" type="checkbox"> 위 쓰기 요청이 대상 서버로 전송되는 것을 확인했습니다.</label>
        <div class="row" style="margin-top: 12px;">
          <button id="btn-run-scenario" type="button" class="btn btn-primary">시나리오 점검 시작</button>
        </div>
      </div>
      <div id="scenario-error" class="notice-box error hidden" role="alert"></div>
    </section>
`;

function renderUiHtml({ version = '0.1.0', outputDir = './a11y-results', scenariosEnabled = false } = {}) {
  const safeVersion = escapeHtml(version);
  const safeOutDir = escapeHtml(outputDir);

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>KWCAG 2.2 웹 접근성 점검 도구 — 로컬 웹 UI</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-alt: #f1f5f9;
      --text: #0f172a;
      --muted: #475569;
      --border: #cbd5e1;
      --primary: #1d4ed8;
      --primary-hover: #1e40af;
      --defect: #991b1b;
      --defect-bg: #fef2f2;
      --defect-border: #fecaca;
      --review: #92400e;
      --review-bg: #fffbeb;
      --review-border: #fde68a;
      --info: #1e40af;
      --info-bg: #eff6ff;
      --info-border: #bfdbfe;
      --ok: #166534;
      --ok-bg: #f0fdf4;
      --ok-border: #bbf7d0;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Malgun Gothic", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.55;
    }
    a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, [tabindex]:focus-visible {
      outline: 3px solid var(--primary);
      outline-offset: 2px;
      box-shadow: 0 0 0 2px #ffffff;
    }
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
    .skip-link {
      position: absolute;
      left: -9999px;
      top: 0;
      background: #0f172a;
      color: #ffffff;
      padding: 10px 16px;
      z-index: 1000;
      text-decoration: none;
      font-weight: 600;
    }
    .skip-link:focus { left: 8px; top: 8px; border-radius: 6px; }
    header {
      background: #0f172a;
      color: #ffffff;
      padding: 20px 24px;
    }
    .header-inner {
      max-width: 1200px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    header h1 { margin: 0; font-size: 1.4rem; line-height: 1.3; }
    header p { margin: 4px 0 0; color: #cbd5e1; font-size: 0.9rem; overflow-wrap: anywhere; }
    .badge-ver {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      background: #1e293b;
      color: #e2e8f0;
      border: 1px solid #475569;
      font-size: 0.82rem;
      font-weight: 600;
    }
    main {
      max-width: 1200px;
      margin: 24px auto;
      padding: 0 20px 48px;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 20px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 20px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .card h2 {
      margin: 0 0 14px;
      font-size: 1.12rem;
      border-bottom: 1px solid var(--border);
      padding-bottom: 8px;
    }
    .card h3 {
      margin: 16px 0 8px;
      font-size: 0.98rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: flex-end;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 160px;
    }
    .field.grow { flex: 1 1 320px; }
    label {
      font-size: 0.88rem;
      font-weight: 600;
      color: var(--text);
    }
    input[type="text"], input[type="url"], input[type="number"], select, textarea {
      width: 100%;
      padding: 8px 10px;
      min-height: 40px;
      border: 1px solid #94a3b8;
      border-radius: 6px;
      font-size: 0.92rem;
      color: var(--text);
      background: #ffffff;
      font-family: inherit;
    }
    textarea {
      min-height: 112px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 0.86rem;
      line-height: 1.5;
      resize: vertical;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 40px;
      padding: 8px 16px;
      border-radius: 6px;
      border: 1px solid transparent;
      font-size: 0.92rem;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      white-space: nowrap;
    }
    .btn-primary { background: var(--primary); color: #ffffff; }
    .btn-primary:hover:not(:disabled) { background: var(--primary-hover); }
    .btn-secondary { background: #ffffff; color: var(--text); border-color: #94a3b8; }
    .btn-secondary:hover:not(:disabled) { background: var(--surface-alt); }
    .btn-sm { min-height: 32px; padding: 4px 10px; font-size: 0.84rem; }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    fieldset {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px 14px;
      margin: 0;
    }
    legend {
      padding: 0 6px;
      font-weight: 600;
      font-size: 0.9rem;
    }
    .check-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 10px 18px;
      margin-top: 6px;
    }
    .check-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 32px;
      font-weight: 500;
      cursor: pointer;
    }
    .check-item input[type="checkbox"] {
      width: 24px;
      height: 24px;
      margin: 0;
      accent-color: var(--primary);
      flex-shrink: 0;
    }
    .options-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
      gap: 14px;
    }
    .hint {
      font-size: 0.84rem;
      color: var(--muted);
      margin: 6px 0 0;
    }
    .notice-box {
      margin-top: 12px;
      padding: 10px 14px;
      border-radius: 8px;
      border: 1px solid var(--info-border);
      background: var(--info-bg);
      color: var(--info);
      font-size: 0.88rem;
    }
    .notice-box.error {
      border-color: var(--defect-border);
      background: var(--defect-bg);
      color: var(--defect);
    }
    .notice-box.ok {
      border-color: var(--ok-border);
      background: var(--ok-bg);
      color: var(--ok);
    }
    .notice-box ul { margin: 6px 0 0 18px; padding: 0; }
    .discovered-list {
      margin-top: 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px;
      background: var(--surface-alt);
      max-height: 280px;
      overflow-y: auto;
    }
    .discovered-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 4px;
      border-bottom: 1px solid #e2e8f0;
      font-size: 0.88rem;
    }
    .discovered-item:last-child { border-bottom: 0; }
    .discovered-item input[type="checkbox"] {
      width: 24px;
      height: 24px;
      flex: 0 0 auto;
    }
    .discovered-item label {
      font-weight: 400;
      word-break: break-all;
      cursor: pointer;
    }
    .source-tag {
      display: inline-block;
      padding: 1px 7px;
      border-radius: 4px;
      background: #e2e8f0;
      color: #334155;
      font-size: 0.76rem;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      margin-right: 6px;
    }
    .step-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      margin-top: 8px;
      padding: 8px 10px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--surface-alt);
    }
    .step-row select { width: auto; min-width: 120px; }
    .step-row input { flex: 1 1 220px; }
    .progress-wrap {
      margin-top: 14px;
      padding: 14px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface-alt);
    }
    .progress-bar-track {
      width: 100%;
      height: 12px;
      border-radius: 999px;
      background: #cbd5e1;
      overflow: hidden;
      margin: 8px 0;
    }
    .progress-bar-fill {
      height: 100%;
      width: 0%;
      background: var(--primary);
      transition: width 0.2s ease;
    }
    .log-box {
      margin: 10px 0 0;
      padding: 10px;
      border-radius: 6px;
      background: #0f172a;
      color: #e2e8f0;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 0.82rem;
      max-height: 180px;
      overflow-y: auto;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .summary-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
      gap: 12px;
      margin: 14px 0;
    }
    .stat-card {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px 14px;
      background: #ffffff;
    }
    .stat-card .stat-label { font-size: 0.82rem; color: var(--muted); }
    .stat-card .stat-val { font-size: 1.55rem; font-weight: 700; margin-top: 4px; }
    .stat-card.defect { border-color: var(--defect-border); background: var(--defect-bg); }
    .stat-card.defect .stat-val { color: var(--defect); }
    .stat-card.review { border-color: var(--review-border); background: var(--review-bg); }
    .stat-card.review .stat-val { color: var(--review); }
    .stat-card.info { border-color: var(--info-border); background: var(--info-bg); }
    .stat-card.info .stat-val { color: var(--info); }
    .table-wrap { width: 100%; overflow-x: auto; }
    .table-wrap:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    caption {
      text-align: left;
      font-size: 0.84rem;
      color: var(--muted);
      margin-bottom: 8px;
    }
    th, td {
      border: 1px solid var(--border);
      padding: 8px 10px;
      text-align: left;
      vertical-align: middle;
    }
    th {
      background: var(--surface-alt);
      white-space: nowrap;
      word-break: keep-all;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .actions-cell { display: flex; flex-wrap: wrap; gap: 6px; }
    .scenario-plan h3 { margin: 16px 0 6px; font-size: 0.95rem; }
    .scenario-plan ol, .scenario-plan ul { margin: 0; padding-left: 24px; }
    .scenario-plan li, .scenario-plan dd { font-size: 0.88rem; overflow-wrap: anywhere; }
    .scenario-plan dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; margin: 14px 0 0; }
    .scenario-plan dt { font-size: 0.88rem; font-weight: 600; }
    .scenario-plan dd { margin: 0; }
    .scenario-plan .missing { color: var(--defect); font-weight: 600; }
    #scenario-run { margin-top: 14px; }
    .hidden { display: none !important; }
    @media (max-width: 720px) {
      header { padding: 16px; }
      main { padding: 0 12px 32px; margin-top: 16px; }
      .card { padding: 14px; }
    }
  </style>
</head>
<body>
  <a class="skip-link" href="#main-content">본문 바로가기</a>

  <header>
    <div class="header-inner">
      <div>
        <h1>KWCAG 2.2 웹 접근성 점검 도구</h1>
        <p>로컬 웹 UI · 저장 경로: <code>${safeOutDir}</code></p>
      </div>
      <span class="badge-ver">v${safeVersion}</span>
    </div>
  </header>

  <main id="main-content" tabindex="-1">
    <section class="card" aria-labelledby="sec-discover">
      <h2 id="sec-discover">1. 대상 URL 및 SPA 화면 탐색</h2>
      <div class="row">
        <div class="field grow">
          <label for="entry-url">진입 URL (화면 탐색 시작 주소)</label>
          <input id="entry-url" type="url" placeholder="https://example.com 또는 http://localhost:5173">
        </div>
        <div class="field" style="max-width: 110px;">
          <label for="discover-depth">탐색 깊이</label>
          <input id="discover-depth" type="number" min="1" max="3" value="1">
        </div>
        <div class="field" style="max-width: 120px;">
          <label for="discover-max">최대 URL 수</label>
          <input id="discover-max" type="number" min="1" max="100" value="30">
        </div>
        <button id="btn-discover" type="button" class="btn btn-secondary">화면 탐색</button>
      </div>
      <p class="hint">Vue Router 정적 라우트·해시 링크·동일 출처 링크를 먼저 찾아 보여줍니다. 검토 후 체크된 URL만 점검에 반영됩니다.</p>

      <div id="discover-status" class="notice-box hidden" role="status" aria-live="polite"></div>

      <div id="discover-panel" class="hidden">
        <div class="row" style="margin-top: 12px; justify-content: space-between;">
          <strong id="discover-count-label">발견된 화면</strong>
          <div class="row" style="gap: 8px;">
            <button id="btn-select-all" type="button" class="btn btn-secondary btn-sm">전체 선택</button>
            <button id="btn-deselect-all" type="button" class="btn btn-secondary btn-sm">전체 해제</button>
            <button id="btn-apply-discovered" type="button" class="btn btn-primary btn-sm">선택 URL 반영</button>
          </div>
        </div>
        <div id="discovered-list" class="discovered-list"></div>
      </div>

      <div class="field" style="margin-top: 14px;">
        <label for="target-urls">최종 점검 대상 URL 목록 (한 줄에 하나씩 입력·수정 가능)</label>
        <textarea id="target-urls" placeholder="https://example.com/&#10;https://example.com/about"></textarea>
      </div>
    </section>

    <section class="card" aria-labelledby="sec-options">
      <h2 id="sec-options">2. 점검 옵션 및 실행</h2>

      <fieldset style="margin-bottom: 14px;">
        <legend>검증 수준 및 점검 강도 프리셋</legend>
        <div class="row" style="margin-top: 4px;">
          <div class="field grow">
            <label for="opt-standard">규격 수준 (WCAG / KWCAG)</label>
            <select id="opt-standard">
              <option value="kwcag22" selected>KWCAG 2.2 표준 (WCAG 2.1 AA · 기본)</option>
              <option value="wcag21a">최소 기준 (WCAG 2.1 A)</option>
              <option value="wcag22aa">WCAG 2.2 AA 확장</option>
              <option value="strict">엄격 (WCAG 2.2 AA + Best Practice)</option>
            </select>
          </div>
          <div class="field grow">
            <label for="opt-profile">점검 강도 프리셋</label>
            <select id="opt-profile">
              <option value="quick">빠른 점검 (핵심 3종: axe · heading-title · kwcag-dom)</option>
              <option value="standard" selected>표준 (KWCAG 2.2 기본 6종)</option>
              <option value="thorough">심사 대비 정밀 (7종 전체 + 포커스 명도 + 비활성 탭 확장)</option>
            </select>
          </div>
        </div>
        <p class="hint">강도 프리셋을 바꾸면 아래 점검 항목과 옵션이 자동 설정되며, 이후 개별 항목을 자유롭게 조정할 수 있습니다.</p>
      </fieldset>

      <div class="options-grid">
        <fieldset>
          <legend>뷰포트</legend>
          <div class="check-grid">
            <label class="check-item"><input id="vp-desktop" type="checkbox" checked> 데스크톱 (1400×900)</label>
            <label class="check-item"><input id="vp-mobile" type="checkbox"> 모바일 (iPhone 12)</label>
          </div>
        </fieldset>

        <fieldset>
          <legend>안전 및 추가 옵션</legend>
          <div class="row" style="margin-top: 4px;">
            <div class="field grow">
              <label for="opt-guard">Read-Only Guard</label>
              <select id="opt-guard">
                <option value="strict" selected>strict (비허용 POST/PUT/DELETE 차단)</option>
                <option value="navigation-only">navigation-only (페이지 이동 제출만 차단)</option>
                <option value="off">off (차단 안 함)</option>
              </select>
            </div>
            <div class="field" style="max-width: 130px;">
              <label for="opt-timeout">타임아웃(ms)</label>
              <input id="opt-timeout" type="number" min="3000" max="120000" step="1000" value="30000">
            </div>
          </div>
          <div class="check-grid" style="margin-top: 8px;">
            <label class="check-item"><input id="opt-expand-tabs" type="checkbox"> 비활성 탭 확장 점검</label>
            <label class="check-item"><input id="opt-include-states" type="checkbox"> 포커스 상태 명도 포함</label>
          </div>
        </fieldset>
      </div>

      <fieldset style="margin-top: 14px;">
        <legend>점검 항목 (Auditors)</legend>
        <div id="auditor-checks" class="check-grid">
          <label class="check-item"><input type="checkbox" name="check" value="markup" checked> HTML 문법 (markup)</label>
          <label class="check-item"><input type="checkbox" name="check" value="axe" checked> axe-core (WCAG 2.1 AA)</label>
          <label class="check-item"><input type="checkbox" name="check" value="heading-title" checked> 헤딩·제목 (heading-title)</label>
          <label class="check-item"><input type="checkbox" name="check" value="target-size" checked> 조작 영역 크기 (target-size)</label>
          <label class="check-item"><input type="checkbox" name="check" value="kwcag-dom" checked> KWCAG DOM 규칙 (kwcag-dom)</label>
          <label class="check-item"><input type="checkbox" name="check" value="keyboard-focus" checked> 키보드·초점 (keyboard-focus)</label>
          <label class="check-item"><input type="checkbox" name="check" value="contrast"> 픽셀 명도 대비 (contrast, 시간 소요)</label>
        </div>
      </fieldset>

      <fieldset style="margin-top: 14px;">
        <legend>사전 동작 (선택 · 모달 닫기 등 선언형 스텝)</legend>
        <p class="hint">페이지 로드 직후 점검 전에 실행할 안전한 동작을 추가할 수 있습니다. 대상이 없으면 자동으로 건너뜁니다.</p>
        <div id="pre-steps-container"></div>
        <div class="row" style="margin-top: 10px;">
          <button id="btn-add-click-step" type="button" class="btn btn-secondary btn-sm">+ 선택자 클릭 추가</button>
          <button id="btn-add-wait-step" type="button" class="btn btn-secondary btn-sm">+ 대기(ms) 추가</button>
        </div>
      </fieldset>

      <div class="row" style="margin-top: 16px;">
        <button id="btn-run-audit" type="button" class="btn btn-primary">점검 시작</button>
        <span id="run-inline-hint" class="hint" style="margin: 0;"></span>
      </div>

      <div id="audit-error" class="notice-box error hidden" role="alert"></div>
    </section>
${scenariosEnabled ? SCENARIO_SECTION : ''}
    <section id="run-section" class="card hidden" aria-labelledby="sec-run">
      <h2 id="sec-run">진행 상황 및 결과</h2>
      <div id="run-notice" class="notice-box error hidden" role="alert"></div>

      <div id="progress-wrap" class="progress-wrap hidden" role="status" aria-live="polite">
        <div class="row" style="justify-content: space-between; align-items: center;">
          <strong id="progress-label">점검 준비 중...</strong>
          <span id="progress-pct">0%</span>
        </div>
        <div class="progress-bar-track" aria-hidden="true">
          <div id="progress-bar-fill" class="progress-bar-fill"></div>
        </div>
        <pre id="progress-log" class="log-box"></pre>
      </div>

      <div id="latest-result" class="hidden">
        <h3>최근 완료 결과</h3>
        <div id="latest-summary-cards" class="summary-cards"></div>
        <div id="latest-report-links" class="row"></div>
      </div>
    </section>

    <section class="card" aria-labelledby="sec-history">
      <div class="row" style="justify-content: space-between; align-items: center; margin-bottom: 10px;">
        <h2 id="sec-history" style="border: 0; margin: 0; padding: 0;">3. 저장된 리포트 목록</h2>
        <button id="btn-refresh-reports" type="button" class="btn btn-secondary btn-sm">목록 새로고침</button>
      </div>
      <div class="table-wrap" tabindex="0" role="group" aria-label="저장된 리포트 목록 표">
        <table>
          <caption>출력 폴더에 저장된 최근 접근성 점검 리포트 목록</caption>
          <thead>
            <tr>
              <th scope="col">생성 시각</th>
              <th scope="col">대상 대표 URL</th>
              <th scope="col" class="num">페이지</th>
              <th scope="col" class="num">확정 결함</th>
              <th scope="col" class="num">수동 확인</th>
              <th scope="col">리포트 열기 / 다운로드</th>
            </tr>
          </thead>
          <tbody id="reports-tbody">
            <tr><td colspan="6">저장된 리포트를 불러오는 중...</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>

  <script>
    (function () {
      const entryUrlEl = document.getElementById('entry-url');
      const depthEl = document.getElementById('discover-depth');
      const maxUrlsEl = document.getElementById('discover-max');
      const btnDiscover = document.getElementById('btn-discover');
      const discoverStatus = document.getElementById('discover-status');
      const discoverPanel = document.getElementById('discover-panel');
      const discoverCountLabel = document.getElementById('discover-count-label');
      const discoveredList = document.getElementById('discovered-list');
      const targetUrlsEl = document.getElementById('target-urls');
      const btnSelectAll = document.getElementById('btn-select-all');
      const btnDeselectAll = document.getElementById('btn-deselect-all');
      const btnApplyDiscovered = document.getElementById('btn-apply-discovered');

      const optStandard = document.getElementById('opt-standard');
      const optProfile = document.getElementById('opt-profile');
      const vpDesktop = document.getElementById('vp-desktop');
      const vpMobile = document.getElementById('vp-mobile');
      const optGuard = document.getElementById('opt-guard');
      const optTimeout = document.getElementById('opt-timeout');
      const optExpandTabs = document.getElementById('opt-expand-tabs');
      const optIncludeStates = document.getElementById('opt-include-states');

      const PROFILE_PRESETS = {
        quick: {
          checks: ['axe', 'heading-title', 'kwcag-dom'],
          expandTabs: false,
          includeStates: false,
        },
        standard: {
          checks: ['markup', 'axe', 'heading-title', 'target-size', 'kwcag-dom', 'keyboard-focus'],
          expandTabs: false,
          includeStates: false,
        },
        thorough: {
          checks: ['markup', 'axe', 'heading-title', 'target-size', 'kwcag-dom', 'keyboard-focus', 'contrast'],
          expandTabs: true,
          includeStates: true,
        },
      };

      optProfile.addEventListener('change', function () {
        const preset = PROFILE_PRESETS[optProfile.value];
        if (!preset) return;
        const set = new Set(preset.checks);
        document.querySelectorAll('input[name="check"]').forEach(function (cb) {
          cb.checked = set.has(cb.value);
        });
        optExpandTabs.checked = preset.expandTabs;
        optIncludeStates.checked = preset.includeStates;
      });
      const preStepsContainer = document.getElementById('pre-steps-container');
      const btnAddClickStep = document.getElementById('btn-add-click-step');
      const btnAddWaitStep = document.getElementById('btn-add-wait-step');

      const btnRunAudit = document.getElementById('btn-run-audit');
      const runInlineHint = document.getElementById('run-inline-hint');
      const runSection = document.getElementById('run-section');
      const runNotice = document.getElementById('run-notice');
      const btnRunScenario = document.getElementById('btn-run-scenario');
      const auditError = document.getElementById('audit-error');
      const progressWrap = document.getElementById('progress-wrap');
      const progressLabel = document.getElementById('progress-label');
      const progressPct = document.getElementById('progress-pct');
      const progressBarFill = document.getElementById('progress-bar-fill');
      const progressLog = document.getElementById('progress-log');

      const latestResult = document.getElementById('latest-result');
      const latestSummaryCards = document.getElementById('latest-summary-cards');
      const latestReportLinks = document.getElementById('latest-report-links');
      const reportsTbody = document.getElementById('reports-tbody');
      const btnRefreshReports = document.getElementById('btn-refresh-reports');

      let activeEventSource = null;
      let stepSeq = 0;

      function esc(val) {
        return String(val == null ? '' : val)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function showNotice(el, html, kind) {
        el.className = 'notice-box' + (kind ? ' ' + kind : '');
        el.innerHTML = html;
        el.classList.remove('hidden');
      }

      function appendLog(line) {
        progressLog.textContent += (progressLog.textContent ? '\\n' : '') + line;
        progressLog.scrollTop = progressLog.scrollHeight;
      }

      function addPreStepRow(action) {
        stepSeq += 1;
        const rowId = 'pre-step-' + stepSeq;
        const div = document.createElement('div');
        div.className = 'step-row';
        div.dataset.action = action;
        if (action === 'click') {
          div.innerHTML =
            '<label for="' + rowId + '">클릭 선택자</label>' +
            '<input id="' + rowId + '" type="text" placeholder="예: button:has-text(&quot;안내 종료&quot;) 또는 .modal-close">' +
            '<button type="button" class="btn btn-secondary btn-sm btn-remove-step">삭제</button>';
        } else {
          div.innerHTML =
            '<label for="' + rowId + '">대기 시간(ms)</label>' +
            '<input id="' + rowId + '" type="number" min="50" max="10000" step="100" value="500">' +
            '<button type="button" class="btn btn-secondary btn-sm btn-remove-step">삭제</button>';
        }
        div.querySelector('.btn-remove-step').addEventListener('click', function () {
          div.remove();
        });
        preStepsContainer.appendChild(div);
      }

      btnAddClickStep.addEventListener('click', function () { addPreStepRow('click'); });
      btnAddWaitStep.addEventListener('click', function () { addPreStepRow('wait'); });

      function collectPreAuditSteps() {
        const rows = preStepsContainer.querySelectorAll('.step-row');
        const out = [];
        rows.forEach(function (row) {
          const action = row.dataset.action;
          const inp = row.querySelector('input');
          if (!inp) return;
          if (action === 'click') {
            const sel = inp.value.trim();
            if (sel) out.push({ action: 'click', selector: sel, optional: true });
          } else if (action === 'wait') {
            const ms = Number(inp.value);
            if (ms >= 50) out.push({ action: 'wait', ms: ms });
          }
        });
        return out;
      }

      function applyCheckedDiscoveredUrls() {
        const checked = Array.from(discoveredList.querySelectorAll('input[type="checkbox"]:checked'))
          .map(function (cb) { return cb.value; });
        targetUrlsEl.value = checked.join('\\n');
      }

      btnSelectAll.addEventListener('click', function () {
        discoveredList.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { cb.checked = true; });
      });
      btnDeselectAll.addEventListener('click', function () {
        discoveredList.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { cb.checked = false; });
      });
      btnApplyDiscovered.addEventListener('click', applyCheckedDiscoveredUrls);

      btnDiscover.addEventListener('click', async function () {
        const url = entryUrlEl.value.trim();
        if (!url) {
          showNotice(discoverStatus, '탐색할 진입 URL을 입력해 주세요.', 'error');
          entryUrlEl.focus();
          return;
        }
        btnDiscover.disabled = true;
        showNotice(discoverStatus, '화면(URL)을 탐색하고 있습니다...', '');

        try {
          const res = await fetch('/api/discover', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: url,
              depth: Number(depthEl.value) || 1,
              maxUrls: Number(maxUrlsEl.value) || 30,
              readOnlyGuard: optGuard.value,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || '화면 탐색 중 오류가 발생했습니다.');
          }

          let noticeHtml =
            '<strong>탐색 완료</strong>: ' + esc(data.framework) + ' (' + esc(data.routingMode) + '), ' +
            'URL <strong>' + data.urls.length + '건</strong> 발견';
          if (Array.isArray(data.notices) && data.notices.length > 0) {
            noticeHtml += '<ul>' + data.notices.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
          }
          showNotice(discoverStatus, noticeHtml, 'ok');

          discoverCountLabel.textContent = '발견된 화면 (' + data.urls.length + '건)';
          discoveredList.innerHTML = data.urls.map(function (item, idx) {
            const cid = 'disc-url-' + idx;
            return (
              '<div class="discovered-item">' +
                '<input id="' + cid + '" type="checkbox" value="' + esc(item.url) + '" checked>' +
                '<label for="' + cid + '"><span class="source-tag">' + esc(item.source) + '</span>' + esc(item.url) + '</label>' +
              '</div>'
            );
          }).join('');
          discoverPanel.classList.remove('hidden');
          applyCheckedDiscoveredUrls();
        } catch (err) {
          showNotice(discoverStatus, esc(err.message || String(err)), 'error');
        } finally {
          btnDiscover.disabled = false;
        }
      });

      function renderLatestResult(job) {
        const s = job.summary || {};
        latestSummaryCards.innerHTML =
          '<div class="stat-card"><div class="stat-label">점검 페이지</div><div class="stat-val">' + esc(s.pagesOk) + ' / ' + esc(s.pagesTotal) + '</div></div>' +
          '<div class="stat-card defect"><div class="stat-label">확정 결함 (defect)</div><div class="stat-val">' + esc(s.defect) + '</div></div>' +
          '<div class="stat-card review"><div class="stat-label">수동 확인 (review)</div><div class="stat-val">' + esc(s.review) + '</div></div>' +
          '<div class="stat-card info"><div class="stat-label">참고 (info)</div><div class="stat-val">' + esc(s.info) + '</div></div>';

        const r = job.reports || {};
        const links = [];
        if (r.html) {
          links.push('<a class="btn btn-primary" href="/api/reports/' + encodeURIComponent(r.html) + '" target="_blank" rel="noopener noreferrer">HTML 리포트 열기<span class="visually-hidden"> (새 창)</span></a>');
          links.push('<a class="btn btn-secondary" href="/api/reports/' + encodeURIComponent(r.html) + '?download=1">HTML 다운로드</a>');
        }
        if (r.markdown) {
          links.push('<a class="btn btn-secondary" href="/api/reports/' + encodeURIComponent(r.markdown) + '?download=1">Markdown 다운로드</a>');
        }
        if (r.json) {
          links.push('<a class="btn btn-secondary" href="/api/reports/' + encodeURIComponent(r.json) + '?download=1">JSON 다운로드</a>');
        }
        latestReportLinks.innerHTML = links.join('');
        latestResult.classList.remove('hidden');
      }

      async function loadReportsHistory() {
        try {
          const res = await fetch('/api/reports');
          const data = await res.json();
          const list = Array.isArray(data.reports) ? data.reports : [];
          if (list.length === 0) {
            reportsTbody.innerHTML = '<tr><td colspan="6">저장된 리포트가 아직 없습니다.</td></tr>';
            return;
          }
          reportsTbody.innerHTML = list.map(function (rep) {
            const dt = rep.finishedAt ? rep.finishedAt.replace('T', ' ').slice(0, 19) : rep.baseName;
            const actions = [];
            if (rep.files.html) {
              actions.push('<a class="btn btn-primary btn-sm" href="/api/reports/' + encodeURIComponent(rep.files.html) + '" target="_blank" rel="noopener noreferrer">HTML<span class="visually-hidden"> 열기 (새 창)</span></a>');
            }
            if (rep.files.markdown) {
              actions.push('<a class="btn btn-secondary btn-sm" href="/api/reports/' + encodeURIComponent(rep.files.markdown) + '?download=1">MD</a>');
            }
            if (rep.files.json) {
              actions.push('<a class="btn btn-secondary btn-sm" href="/api/reports/' + encodeURIComponent(rep.files.json) + '?download=1">JSON</a>');
            }
            return (
              '<tr>' +
                '<td>' + esc(dt) + '</td>' +
                '<td style="word-break:break-all;">' + (rep.scenarioId ? '<span class="source-tag">시나리오 ' + esc(rep.scenarioId) + '</span>' : '') + esc(rep.firstUrl || '-') + '</td>' +
                '<td class="num">' + esc(rep.pagesOk) + ' / ' + esc(rep.pagesTotal) + '</td>' +
                '<td class="num">' + esc(rep.defect) + '</td>' +
                '<td class="num">' + esc(rep.review) + '</td>' +
                '<td><div class="actions-cell">' + actions.join('') + '</div></td>' +
              '</tr>'
            );
          }).join('');
        } catch (_) {
          reportsTbody.innerHTML = '<tr><td colspan="6">리포트 목록을 불러오지 못했습니다.</td></tr>';
        }
      }

      btnRefreshReports.addEventListener('click', loadReportsHistory);

      function setRunning(running) {
        btnRunAudit.disabled = running;
        if (btnRunScenario) btnRunScenario.disabled = running;
        runInlineHint.textContent = running ? '점검이 실행 중입니다...' : '';
      }

      function showRunStart() {
        setRunning(true);
        runNotice.classList.add('hidden');
        latestResult.classList.add('hidden');
        progressWrap.classList.remove('hidden');
        progressLog.textContent = '';
        progressBarFill.style.width = '0%';
        progressPct.textContent = '0%';
        progressLabel.textContent = '작업 생성 중...';
      }

      // Sends the request first, so a refused job shows its reason beside the button that was pressed.
      async function startJob(path, payload, errorEl) {
        errorEl.classList.add('hidden');
        setRunning(true);
        try {
          const res = await fetch(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json();
          if (!res.ok) {
            const err = new Error(data.error || '점검 작업을 시작하지 못했습니다.');
            err.code = data.code;
            throw err;
          }
          showRunStart();
          runSection.classList.remove('hidden');
          runSection.scrollIntoView({ block: 'nearest' });
          connectJobEvents(data.id);
          return null;
        } catch (err) {
          showNotice(errorEl, esc(err.message || String(err)), 'error');
          setRunning(false);
          return err;
        }
      }

      function connectJobEvents(jobId) {
        if (activeEventSource) {
          activeEventSource.close();
          activeEventSource = null;
        }
        const es = new EventSource('/api/jobs/' + encodeURIComponent(jobId) + '/events');
        activeEventSource = es;

        es.addEventListener('started', function (ev) {
          const d = JSON.parse(ev.data);
          progressLabel.textContent = '점검 시작 (총 ' + d.totalSteps + '단계)';
          appendLog('[시작] 화면 ' + d.urlsCount + '건, 뷰포트: ' + d.viewports.join(', '));
        });

        es.addEventListener('progress', function (ev) {
          const d = JSON.parse(ev.data);
          const pct = d.totalSteps > 0 ? Math.min(99, Math.round(((d.step - 1) / d.totalSteps) * 100)) : 0;
          progressBarFill.style.width = pct + '%';
          progressPct.textContent = pct + '%';
          progressLabel.textContent = '[' + d.viewport + ' ' + d.index + '/' + d.total + '] 점검 중...';
          appendLog('[' + d.viewport + ' ' + d.index + '/' + d.total + '] ' + d.url);
        });

        es.addEventListener('done', function (ev) {
          const job = JSON.parse(ev.data);
          progressBarFill.style.width = '100%';
          progressPct.textContent = '100%';
          const complete = job.executionStatus === 'COMPLETED';
          progressLabel.textContent = complete ? '점검 완료!' : '점검을 모두 마치지 못했습니다 (' + job.executionStatus + ')';
          if (!complete) {
            showNotice(runNotice, '<strong>점검하지 못한 화면이나 항목이 있습니다.</strong> 자세한 내용은 리포트에서 확인하세요.' +
              (job.pageErrors.length > 0 ? '<ul>' + job.pageErrors.map(function (p) {
                return '<li>' + esc(p.name || p.url) + ': ' + esc(p.error) + '</li>';
              }).join('') + '</ul>' : ''), 'error');
          }
          appendLog('[완료] 확정 결함=' + job.summary.defect + ', 수동 확인=' + job.summary.review + ', 참고=' + job.summary.info);
          setRunning(false);
          renderLatestResult(job);
          loadReportsHistory();
          es.close();
          activeEventSource = null;
        });

        es.addEventListener('failed', function (ev) {
          const job = JSON.parse(ev.data);
          progressLabel.textContent = '점검 실패';
          appendLog('[오류] ' + (job.error || '알 수 없는 오류'));
          showNotice(runNotice, esc(job.error || '점검 실행 중 오류가 발생했습니다.'), 'error');
          setRunning(false);
          es.close();
          activeEventSource = null;
        });
      }

      btnRunAudit.addEventListener('click', async function () {
        auditError.classList.add('hidden');
        const lineRe = new RegExp('\\\\r?\\\\n');
        let urls = targetUrlsEl.value
          .split(lineRe)
          .map(function (s) { return s.trim(); })
          .filter(function (s) { return s && !s.startsWith('#'); });

        if (urls.length === 0 && entryUrlEl.value.trim()) {
          urls = [entryUrlEl.value.trim()];
          targetUrlsEl.value = urls[0];
        }
        if (urls.length === 0) {
          showNotice(auditError, '점검할 URL을 1개 이상 입력해 주세요.', 'error');
          targetUrlsEl.focus();
          return;
        }

        const viewports = [];
        if (vpDesktop.checked) viewports.push('desktop');
        if (vpMobile.checked) viewports.push('mobile');
        if (viewports.length === 0) {
          showNotice(auditError, '뷰포트를 1개 이상 선택해 주세요.', 'error');
          return;
        }

        const checks = Array.from(document.querySelectorAll('input[name="check"]:checked'))
          .map(function (cb) { return cb.value; });
        if (checks.length === 0) {
          showNotice(auditError, '점검 항목을 1개 이상 선택해 주세요.', 'error');
          return;
        }

        await startJob('/api/audit', {
          urls: urls,
          viewports: viewports,
          standard: optStandard.value,
          profile: optProfile.value,
          checks: checks,
          preAuditSteps: collectPreAuditSteps(),
          options: {
            readOnlyGuard: optGuard.value,
            timeoutMs: Number(optTimeout.value) || 30000,
            expandTabs: optExpandTabs.checked,
            withContrast: checks.includes('contrast'),
            includeStates: optIncludeStates.checked,
          },
        }, auditError);
      });

      if (btnRunScenario) {
        const scenarioSelect = document.getElementById('scenario-select');
        const scenarioPlan = document.getElementById('scenario-plan');
        const scenarioRun = document.getElementById('scenario-run');
        const scenarioConfirm = document.getElementById('scenario-confirm');
        const scenarioError = document.getElementById('scenario-error');
        let scenarios = [];

        const listHtml = function (tag, items) {
          return items.length > 0
            ? '<' + tag + '>' + items.map(function (item) { return '<li>' + item + '</li>'; }).join('') + '</' + tag + '>'
            : '<p class="hint" style="margin: 0;">없음</p>';
        };

        const renderPlan = function () {
          const plan = scenarios.find(function (s) { return s.id === scenarioSelect.value; });
          scenarioConfirm.checked = false;
          scenarioError.classList.add('hidden');
          scenarioRun.classList.toggle('hidden', !plan || Boolean(plan.error));
          if (!plan || plan.error) {
            scenarioPlan.innerHTML = plan ? '<div class="notice-box error">' + esc(plan.error) + '</div>' : '';
            return;
          }
          scenarioPlan.innerHTML =
            '<dl>' +
              '<dt>대상</dt><dd><strong>' + esc(plan.target) + '</strong></dd>' +
              '<dt>화면 크기</dt><dd>' + esc(plan.viewports.join(', ')) + ' (화면 크기마다 처음부터 실행)</dd>' +
              '<dt>로그인</dt><dd>' + esc(plan.authType === 'none' ? '없음' : '설정 파일의 auth 사용 (' + plan.authType + ')') + '</dd>' +
              '<dt>점검 기준</dt><dd>' + esc(plan.standard) + ' · ' + esc(plan.checks.join(', ')) + '</dd>' +
            '</dl>' +
            '<h3>실행 단계</h3>' + listHtml('ol', plan.steps.map(esc)) +
            '<h3>서버로 보낼 수 있는 쓰기 요청 (화면 크기마다)</h3>' +
            listHtml('ul', plan.writes.map(function (w) {
              return '<strong>' + esc(w.method + ' ' + w.path) + '</strong> · ' + w.step + '단계 · 최대 ' + w.max + '회';
            })) +
            '<h3>환경 변수</h3>' + listHtml('ul', plan.env.map(function (e) {
              return esc(e.name) + ': ' + (e.set ? '설정됨' : '<span class="missing">설정 안 됨 (설정한 뒤 UI를 다시 시작하세요)</span>');
            }));
        };

        const loadScenarios = async function () {
          const selected = scenarioSelect.value;
          try {
            const res = await fetch('/api/scenarios');
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || '시나리오를 불러오지 못했습니다.');
            scenarios = data.scenarios;
            scenarioSelect.innerHTML = scenarios.map(function (s) {
              return '<option value="' + esc(s.id) + '">' + esc(s.name) + ' (' + esc(s.id) + ')</option>';
            }).join('');
            if (scenarios.some(function (s) { return s.id === selected; })) scenarioSelect.value = selected;
            renderPlan();
          } catch (err) {
            scenarios = [];
            scenarioSelect.innerHTML = '';
            renderPlan();
            showNotice(scenarioError, esc(err.message || String(err)), 'error');
          }
        };

        scenarioSelect.addEventListener('change', renderPlan);
        document.getElementById('btn-reload-scenarios').addEventListener('click', loadScenarios);
        btnRunScenario.addEventListener('click', async function () {
          const plan = scenarios.find(function (s) { return s.id === scenarioSelect.value; });
          if (!plan) return;
          if (!scenarioConfirm.checked) {
            showNotice(scenarioError, '실행 내용을 확인하고 확인란을 선택해 주세요.', 'error');
            scenarioConfirm.focus();
            return;
          }
          const err = await startJob('/api/scenarios', { scenario: plan.id, planId: plan.planId }, scenarioError);
          // Every run needs a new confirmation.
          scenarioConfirm.checked = false;
          if (err && err.code === 'PLAN_CHANGED') {
            await loadScenarios();
            showNotice(scenarioError, esc(err.message), 'error');
          }
        });
        loadScenarios();
      }

      loadReportsHistory();
    })();
  </script>
</body>
</html>`;
}

module.exports = {
  renderUiHtml,
};
