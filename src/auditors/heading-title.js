'use strict';

const { DEFAULT_RULES, isWcagOnlyStandard } = require('../config/defaults');

const DEFAULT_MODIFY_PATTERNS = DEFAULT_RULES.modifyUrlPatterns;
const DEFAULT_DETAIL_PATTERNS = [/\/detail\b|\/view\b/i];
const DEFAULT_WRITE_PATTERNS = [/\/write\b|\/register\b|\/create\b/i];
const DEFAULT_STEP_PATTERNS = [/step\d+/i];
const DEFAULT_IGNORE_QUERY_PARAMS = ['page', 'pageIndex', 'currentPage', 'searchKeyword'];
const DEFAULT_AJAX_TIMEOUT_MS = 5000;
const HEADING_ORDER_RULES = new Set(['no-h1', 'multiple-h1', 'heading-level-skip', 'before-first-h1']);

function headingSeverity(issue, standard) {
  if (issue.category === 'known') return 'info';
  return isWcagOnlyStandard(standard) && HEADING_ORDER_RULES.has(issue.type) ? 'review' : 'defect';
}

function collectHeadingsInPage(ajaxSelectors = []) {
  const POP = /popup|modal|dialog|^layer/i;
  const nodes = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]'));

  function isVisibleBox(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden) return false;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.opacity === '0') return false;
    }
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  const hasActiveModal = Array.from(document.querySelectorAll('[aria-modal="true"], dialog[open]')).some((m) => {
    for (let n = m; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden) return false;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    }
    const r = m.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return true;
    // Wrapper around position:fixed modal child can collapse to 0x0
    return Array.from(m.children).some((child) => isVisibleBox(child));
  });

  function hiddenFromAT(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden || n.getAttribute('aria-hidden') === 'true') return true;
      const cs = getComputedStyle(n);
      if (cs.display === 'none') return true;
      if (n === el && cs.visibility === 'hidden') return true;
    }
    return getComputedStyle(el).visibility === 'hidden';
  }

  function hiddenOnlyByAncestorAriaHidden(el) {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    const selfCs = getComputedStyle(el);
    if (selfCs.display === 'none' || selfCs.visibility === 'hidden') return false;
    let hasAncestorAriaHidden = false;
    for (let n = el.parentElement; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden || getComputedStyle(n).display === 'none') return false;
      if (n.getAttribute('aria-hidden') === 'true') hasAncestorAriaHidden = true;
    }
    return hasAncestorAriaHidden;
  }

  function visuallyHidden(el) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return (
      r.width <= 1
      || r.height <= 1
      || cs.clip === 'rect(0px, 0px, 0px, 0px)'
      || cs.clipPath === 'inset(50%)'
    );
  }

  function accName(el) {
    const lb = el.getAttribute('aria-label');
    if (lb && lb.trim()) return lb.trim();
    const ids = el.getAttribute('aria-labelledby');
    if (ids) {
      const t = ids
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .filter(Boolean)
        .map((e) => e.textContent)
        .join(' ');
      if (t.trim()) return t.replace(/\s+/g, ' ').trim();
    }
    let out = '';
    (function walk(n) {
      if (n.nodeType === 3) {
        out += n.nodeValue;
        return;
      }
      if (n.nodeType !== 1) return;
      if (getComputedStyle(n).display === 'none' || n.getAttribute('aria-hidden') === 'true') return;
      if (n.tagName === 'IMG' || (n.tagName === 'INPUT' && n.type === 'image')) {
        out += ` ${n.getAttribute('alt') || ''} `;
      }
      n.childNodes.forEach(walk);
    })(el);
    return out.replace(/\s+/g, ' ').trim();
  }

  function region(el) {
    if (el.closest('aside, [role="complementary"]')) return 'aside';
    if (el.closest('header, [role="banner"]')) return 'header';
    if (el.closest('nav, [role="navigation"]')) return 'nav';
    if (el.closest('footer, [role="contentinfo"]')) return 'footer';
    if (el.closest('main, [role="main"], article')) return 'main';
    return 'other';
  }

  function inPopup(el) {
    for (let n = el.parentElement; n && n.nodeType === 1; n = n.parentElement) {
      if (n.getAttribute('role') === 'dialog' || n.getAttribute('aria-modal') === 'true') return true;
      if (n.tagName === 'DIALOG') return true;
      const cls = (n.getAttribute('class') || '').split(/\s+/);
      if (cls.some((t) => POP.test(t))) return true;
    }
    return false;
  }

  function shortPath(el) {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 4; n = n.parentElement) {
      let s = n.tagName.toLowerCase();
      if (n.id) {
        s += '#' + n.id;
        parts.unshift(s);
        break;
      }
      const cls = (n.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
      if (cls.length) s += '.' + cls.join('.');
      parts.unshift(s);
    }
    return parts.join(' > ');
  }

  return nodes.map((el, idx) => {
    const tag = el.tagName.toLowerCase();
    const isRole = el.getAttribute('role') === 'heading';
    const m = /^h([1-6])$/.exec(tag);
    let level = m ? Number(m[1]) : null;
    if (isRole) level = Number(el.getAttribute('aria-level')) || 2;
    const name = accName(el);

    return {
      idx,
      level,
      tag,
      role: isRole ? 'heading' : null,
      text: name.length > 100 ? `${name.slice(0, 100)}…` : name,
      empty: name.length === 0,
      id: el.id || null,
      cls: el.getAttribute('class') || null,
      path: shortPath(el),
      region: region(el),
      exposed: !hiddenFromAT(el),
      hiddenByModalBackdrop: hasActiveModal && !inPopup(el) && hiddenOnlyByAncestorAriaHidden(el),
      visuallyHidden: visuallyHidden(el),
      inPopup: inPopup(el),
      inAjax: ajaxSelectors.some((s) => Boolean(el.closest(s))),
    };
  });
}

function compactFlow(levels) {
  const out = [];
  for (const level of levels) {
    const last = out[out.length - 1];
    if (last && last.level === level) last.count += 1;
    else out.push({ level, count: 1 });
  }
  return out.map((x) => `h${x.level}${x.count > 1 ? '+' : ''}`).join(' ');
}

function analyzeHeadings(headings, headingExceptions = []) {
  const flow = headings.filter((h) => h.exposed && !h.inPopup);
  const rawIssues = [];
  const h1s = flow.filter((h) => h.level === 1);

  const hasModalBackdropH1 = headings.some((h) => h.level === 1 && !h.inPopup && h.hiddenByModalBackdrop);
  if (h1s.length === 0 && !hasModalBackdropH1) {
    rawIssues.push({ type: 'no-h1', message: '문서에 노출된 h1 헤딩이 없습니다.' });
  }
  if (h1s.length > 1) {
    for (const h of h1s.slice(1)) {
      rawIssues.push({
        type: 'multiple-h1',
        to: 1,
        message: `h1 헤딩이 ${h1s.length}개 존재합니다 (추가 h1: "${h.text}").`,
        heading: h.idx,
      });
    }
  }

  const firstH1 = flow.findIndex((h) => h.level === 1);
  if (firstH1 > 0) {
    for (const h of flow.slice(0, firstH1)) {
      rawIssues.push({
        type: 'before-first-h1',
        to: h.level,
        message: `첫 번째 h1보다 앞선 헤딩 h${h.level} ("${h.text}")이 존재합니다.`,
        heading: h.idx,
      });
    }
  }

  for (let i = 1; i < flow.length; i += 1) {
    const prev = flow[i - 1];
    const cur = flow[i];
    if (cur.level > prev.level + 1) {
      rawIssues.push({
        type: 'heading-level-skip',
        from: prev.level,
        to: cur.level,
        message: `헤딩 레벨 건너뜀: h${prev.level} → h${cur.level} ("${prev.text}" → "${cur.text}").`,
        heading: cur.idx,
      });
    }
  }

  for (const h of flow.filter((item) => item.empty)) {
    rawIssues.push({
      type: 'empty-heading',
      to: h.level,
      message: `내용이 비어 있는 h${h.level} 헤딩입니다.`,
      heading: h.idx,
    });
  }

  const byIdx = new Map(headings.map((h) => [h.idx, h]));
  for (const iss of rawIssues) {
    const h = iss.heading != null ? byIdx.get(iss.heading) : null;
    const ex = headingExceptions.find((rule) => typeof rule?.match === 'function' && rule.match(iss, h));
    iss.category = ex ? 'known' : 'defect';
    if (ex) iss.known = ex.id || 'exception';
    if (h) iss.selector = h.path;
  }

  return {
    flow: flow.map((h) => `h${h.level}`).join(' '),
    flowCompact: compactFlow(flow.map((h) => h.level)),
    h1Count: h1s.length,
    exposedCount: flow.length,
    hiddenCount: headings.filter((h) => !h.exposed).length,
    popupCount: headings.filter((h) => h.exposed && h.inPopup).length,
    issues: rawIssues,
  };
}

function normalizeUrlForTitle(rawUrl, ignoreQueryParams = DEFAULT_IGNORE_QUERY_PARAMS) {
  const ignoreSet = new Set((ignoreQueryParams || []).map((k) => String(k).toLowerCase()));
  try {
    const parsed = new URL(rawUrl);
    const cleanPath = (parsed.pathname || '/').split(';')[0] || '/';
    const kept = [];
    for (const [key, value] of parsed.searchParams.entries()) {
      if (!ignoreSet.has(key.toLowerCase())) {
        kept.push(`${key}=${value}`);
      }
    }
    kept.sort();
    return kept.length > 0 ? `${parsed.origin}${cleanPath}?${kept.join('&')}` : `${parsed.origin}${cleanPath}`;
  } catch (_) {
    return String(rawUrl || '').split('#')[0];
  }
}

function matchesAny(value, patterns = []) {
  return patterns.some((p) => (p instanceof RegExp ? p.test(value) : String(value).includes(String(p))));
}

function analyzeSinglePageTitle({ url, title, headings = [], rules = {} }) {
  const trimmed = String(title || '').trim();
  const issues = [];

  if (!trimmed) {
    issues.push({
      ruleId: 'empty-title',
      kwcag: ['18-2'],
      wcag: ['2.4.2'],
      severity: 'defect',
      selector: 'head > title',
      message: '문서 <title>이 비어 있습니다.',
      evidence: { title: '' },
    });
    return issues;
  }

  let pathname = '';
  try {
    pathname = new URL(url).pathname;
  } catch (_) {
    pathname = String(url || '').split('?')[0];
  }

  const modifyPatterns = rules.modifyUrlPatterns ?? DEFAULT_MODIFY_PATTERNS;
  const detailPatterns = rules.detailUrlPatterns ?? DEFAULT_DETAIL_PATTERNS;
  const writePatterns = rules.writeUrlPatterns ?? DEFAULT_WRITE_PATTERNS;
  const stepPatterns = rules.stepUrlPatterns ?? DEFAULT_STEP_PATTERNS;

  if (matchesAny(pathname, modifyPatterns) && !/(수정|변경|편집|modify|edit)/i.test(trimmed)) {
    issues.push({
      ruleId: 'title-missing-modify',
      kwcag: ['18-2'],
      wcag: ['2.4.2'],
      severity: 'defect',
      selector: 'head > title',
      message: `수정 화면 URL인데 <title>에 '수정' 등 세부 구분이 없습니다 ("${trimmed}").`,
      evidence: { title: trimmed, pathname },
    });
  } else if (matchesAny(pathname, detailPatterns) && !/(상세|보기|열람|내용|확인|view|detail)/i.test(trimmed)) {
    issues.push({
      ruleId: 'title-detail-check',
      kwcag: ['18-2'],
      wcag: ['2.4.2'],
      severity: 'review',
      selector: 'head > title',
      message: `상세 화면 URL인데 <title>에 세부 구분이 포함되어 있는지 확인이 필요합니다 ("${trimmed}").`,
      evidence: { title: trimmed, pathname },
    });
  } else if (matchesAny(pathname, writePatterns) && !/(작성|등록|글쓰기|신청|신고|제안|문의|write|register|create)/i.test(trimmed)) {
    issues.push({
      ruleId: 'title-write-check',
      kwcag: ['18-2'],
      wcag: ['2.4.2'],
      severity: 'review',
      selector: 'head > title',
      message: `작성/등록 화면 URL인데 <title>에 세부 구분이 포함되어 있는지 확인이 필요합니다 ("${trimmed}").`,
      evidence: { title: trimmed, pathname },
    });
  } else if (matchesAny(pathname, stepPatterns) && !/(step|단계|\d단계)/i.test(trimmed)) {
    issues.push({
      ruleId: 'title-step-check',
      kwcag: ['18-2'],
      wcag: ['2.4.2'],
      severity: 'review',
      selector: 'head > title',
      message: `단계(STEP) 화면 URL인데 <title>에 단계 구분이 포함되어 있는지 확인이 필요합니다 ("${trimmed}").`,
      evidence: { title: trimmed, pathname },
    });
  }

  const h1 = headings.find((h) => h.exposed && !h.inPopup && h.level === 1 && !h.empty);
  if (h1 && h1.text) {
    const tokens = h1.text
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !/^(안내|목록|조회|확인|전체|홈|home|main)$/i.test(t));
    if (tokens.length > 0 && !tokens.some((tok) => trimmed.toLowerCase().includes(tok.toLowerCase()))) {
      issues.push({
        ruleId: 'title-h1-mismatch',
        kwcag: ['18-2'],
        wcag: ['2.4.2'],
        severity: 'review',
        selector: 'head > title',
        message: `본문 h1("${h1.text}") 핵심 텍스트가 <title>("${trimmed}")에 반영되어 있는지 확인이 필요합니다.`,
        evidence: { title: trimmed, h1: h1.text },
      });
    }
  }

  return issues;
}

function analyzePageTitles(pages, rules = {}) {
  const ignoreQueryParams = rules.ignoreQueryParams ?? DEFAULT_IGNORE_QUERY_PARAMS;
  const byTitle = new Map();

  for (const page of pages) {
    const title = String(page.title || '').trim();
    if (!title) continue;
    const norm = normalizeUrlForTitle(page.url, ignoreQueryParams);
    if (!byTitle.has(title)) byTitle.set(title, new Map());
    if (!byTitle.get(title).has(norm)) {
      byTitle.get(title).set(norm, page.url);
    }
  }

  const issues = [];
  const duplicateGroups = [];
  for (const [title, normMap] of byTitle.entries()) {
    if (normMap.size >= 2) {
      const urls = [...normMap.values()];
      duplicateGroups.push({ title, count: urls.length, urls });
      issues.push({
        auditor: 'heading-title',
        ruleId: 'duplicate-title',
        kwcag: ['18-2'],
        wcag: ['2.4.2'],
        severity: 'defect',
        viewport: 'all',
        url: urls[0],
        selector: 'head > title',
        message: `서로 다른 ${urls.length}개 페이지가 동일한 <title>을 공유합니다 ("${title}").`,
        evidence: { title, count: urls.length, urls },
      });
    }
  }

  return { issues, duplicateGroups };
}

async function waitForAjaxContainers(page, ajaxContainers = []) {
  const status = [];
  for (const selector of ajaxContainers) {
    if ((await page.locator(selector).count()) > 0) {
      const loaded = await page
        .waitForFunction(
          (sel) => {
            const el = document.querySelector(sel);
            return Boolean(el && el.children.length > 0);
          },
          selector,
          { timeout: DEFAULT_AJAX_TIMEOUT_MS }
        )
        .then(() => true)
        .catch(() => false);
      status.push({ selector, loaded });
    }
  }
  return status;
}

const auditor = {
  id: 'heading-title',
  order: 30,
  supportedViewports: ['desktop', 'mobile'],
  mutatesPage: false,
  dependsOn: [],
  async auditPage({ page, url, viewport, config }) {
    const rules = config?.rules || {};
    const ajaxContainers = rules.ajaxContainers || [];
    const headingExceptions = rules.headingExceptions || [];

    const ajaxStatus = await waitForAjaxContainers(page, ajaxContainers);
    const title = await page.title();
    const headings = await page.evaluate(collectHeadingsInPage, ajaxContainers);
    const headingAnalysis = analyzeHeadings(headings, headingExceptions);
    const titleIssues = analyzeSinglePageTitle({ url, title, headings, rules });

    const issues = [];
    for (const hIssue of headingAnalysis.issues) {
      issues.push({
        auditor: 'heading-title',
        ruleId: hIssue.type,
        kwcag: ['18-1'],
        wcag: ['1.3.1', '2.4.6'],
        severity: headingSeverity(hIssue, config?.standard),
        viewport,
        url,
        selector: hIssue.selector || null,
        message: hIssue.message,
        evidence: {
          from: hIssue.from ?? null,
          to: hIssue.to ?? null,
          known: hIssue.known || null,
          flowCompact: headingAnalysis.flowCompact,
        },
      });
    }

    for (const tIssue of titleIssues) {
      issues.push({
        auditor: 'heading-title',
        viewport,
        url,
        ...tIssue,
      });
    }

    const incomplete = ajaxStatus
      .filter((item) => !item.loaded)
      .map((item) => `Ajax content not loaded: ${item.selector}`);

    return {
      issues,
      incomplete,
      data: {
        title,
        flowCompact: headingAnalysis.flowCompact,
        h1Count: headingAnalysis.h1Count,
        headings,
        ajaxStatus,
      },
      meta: {
        flowCompact: headingAnalysis.flowCompact,
        h1Count: headingAnalysis.h1Count,
      },
    };
  },
  async postSuite({ pages, config }) {
    // A page can be "partial" because of another auditor; its title is still valid evidence.
    const titledPages = pages.filter((p) => {
      const ownMeta = p.auditorMeta?.['heading-title'];
      return ownMeta ? ownMeta.status === 'ok' : p.status === 'ok';
    });
    const { issues } = analyzePageTitles(titledPages, config?.rules || {});
    return { issues };
  },
};

module.exports = {
  auditor,
  collectHeadingsInPage,
  analyzeHeadings,
  analyzeSinglePageTitle,
  analyzePageTitles,
  normalizeUrlForTitle,
};
