'use strict';

const DEFAULT_DESKTOP_DIAGONAL_MIN_PX = 22.68; // 6.0mm at 96dpi
const DEFAULT_DESKTOP_REFERENCE_PX = 17;
const DEFAULT_MOBILE_MIN_PX = 24;
const DEFAULT_THIN_PX = 10;
const WCAG_AA_PX = 24;
const WCAG_AAA_PX = 44;

function collectTargetsInPage() {
  const SELECTOR = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    'summary',
    '[role="button"]',
    '[role="link"]',
    '[role="tab"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="switch"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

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

  function accName(el) {
    const lb = el.getAttribute('aria-label');
    if (lb && lb.trim()) return lb.trim();
    let t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!t) {
      const img = el.querySelector('img[alt]');
      if (img) t = (img.getAttribute('alt') || '').trim();
    }
    if (!t) {
      t = (
        el.getAttribute('title')
        || el.getAttribute('value')
        || el.getAttribute('placeholder')
        || ''
      ).trim();
    }
    return t.length > 60 ? `${t.slice(0, 60)}…` : t;
  }

  function rendered(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.opacity === '0') return false;
    }
    return getComputedStyle(el).visibility !== 'hidden';
  }

  function boxOf(el) {
    const r = el.getBoundingClientRect();
    if (getComputedStyle(el).display !== 'inline') return r;
    let { left, top, right, bottom } = r;
    el.querySelectorAll('*').forEach((d) => {
      const cs = getComputedStyle(d);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const dr = d.getBoundingClientRect();
      if (dr.width === 0 || dr.height === 0) return;
      left = Math.min(left, dr.left);
      top = Math.min(top, dr.top);
      right = Math.max(right, dr.right);
      bottom = Math.max(bottom, dr.bottom);
    });
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  function clippedRect(el) {
    const r = boxOf(el);
    let { left, top, right, bottom } = r;
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const overflowCombined = `${cs.overflowX} ${cs.overflowY}`;
      if (/(hidden|clip|auto|scroll)/.test(overflowCombined)) {
        const pr = n.getBoundingClientRect();
        if (/(hidden|clip|auto|scroll)/.test(cs.overflowX)) {
          left = Math.max(left, pr.left);
          right = Math.min(right, pr.right);
        }
        if (/(hidden|clip|auto|scroll)/.test(cs.overflowY)) {
          top = Math.max(top, pr.top);
          bottom = Math.min(bottom, pr.bottom);
        }
      }
      if (cs.position === 'fixed') break;
    }
    return {
      left,
      top,
      right,
      bottom,
      w: Math.max(0, right - left),
      h: Math.max(0, bottom - top),
      full: { w: r.width, h: r.height },
      cx: (left + right) / 2,
      cy: (top + bottom) / 2,
    };
  }

  function isInlineInText(el) {
    if (el.tagName !== 'A') return false;
    if (getComputedStyle(el).display !== 'inline') return false;
    const p = el.parentElement;
    if (!p) return false;
    const txt = Array.from(p.childNodes)
      .filter((n) => n !== el)
      .map((n) => {
        if (n.nodeType === 3) return n.nodeValue;
        if (n.nodeType === 1 && getComputedStyle(n).display === 'inline') return n.textContent;
        return '';
      })
      .join('')
      .trim();
    return txt.length > 0;
  }

  function region(el) {
    if (el.closest('header, [role="banner"]')) return 'header';
    if (el.closest('nav, [role="navigation"]')) return 'nav';
    if (el.closest('aside, [role="complementary"]')) return 'aside';
    if (el.closest('footer, [role="contentinfo"]')) return 'footer';
    if (el.closest('main, [role="main"], article')) return 'main';
    return 'other';
  }

  const seen = new Set();
  const out = [];
  const skipped = { notRendered: 0, zeroArea: 0, visuallyHidden: 0, clippedOut: 0 };

  document.querySelectorAll(SELECTOR).forEach((el) => {
    if (seen.has(el)) return;
    let anc = el.parentElement;
    while (anc) {
      if (seen.has(anc)) return;
      anc = anc.parentElement;
    }
    seen.add(el);
    if (el.disabled) return;

    let target = el;
    let viaLabel = false;
    const isCheckOrRadio = el.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(el.type);
    const elRendered = rendered(el);

    if (isCheckOrRadio) {
      const lab = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest('label');
      if (!elRendered) {
        if (lab && rendered(lab)) {
          target = lab;
          viaLabel = true;
        } else {
          skipped.notRendered += 1;
          return;
        }
      } else {
        const r0 = el.getBoundingClientRect();
        const cr0 = clippedRect(el);
        const hiddenInput = r0.width <= 2 || r0.height <= 2 || cr0.w <= 2 || cr0.h <= 2;
        if (lab && hiddenInput && rendered(lab)) {
          target = lab;
          viaLabel = true;
        }
      }
    } else if (!elRendered) {
      skipped.notRendered += 1;
      return;
    }

    const full = boxOf(target);
    let pseudoBox = null;
    if (viaLabel) {
      for (const ps of ['::before', '::after']) {
        const pcs = getComputedStyle(target, ps);
        if (!pcs || !pcs.content || pcs.content === 'none' || pcs.content === 'normal') continue;
        const pw = parseFloat(pcs.width);
        const ph = parseFloat(pcs.height);
        if (Number.isFinite(pw) && Number.isFinite(ph) && pw > 2 && ph > 2) {
          const cand = { pseudo: ps, w: Math.round(pw * 10) / 10, h: Math.round(ph * 10) / 10 };
          if (!pseudoBox || cand.w * cand.h < pseudoBox.w * pseudoBox.h) pseudoBox = cand;
        }
      }
    }

    if (full.width === 0 && full.height === 0) {
      skipped.zeroArea += 1;
      return;
    }
    if (full.width <= 1 || full.height <= 1) {
      skipped.visuallyHidden += 1;
      return;
    }

    const cr = clippedRect(target);
    if (cr.w < 1 || cr.h < 1) {
      skipped.clippedOut += 1;
      return;
    }

    let hrefHost = null;
    if (el.tagName === 'A' && el.href) {
      try {
        hrefHost = new URL(el.href, location.href).host;
      } catch (_) {
        hrefHost = null;
      }
    }

    out.push({
      tag: el.tagName.toLowerCase() + (el.type && el.tagName === 'INPUT' ? `[${el.type}]` : ''),
      tabindex: el.getAttribute('tabindex'),
      hrefHost,
      role: el.getAttribute('role'),
      name: accName(el),
      path: shortPath(el),
      region: region(el),
      viaLabel,
      ...(pseudoBox ? { pseudoBox } : {}),
      inline: isInlineInText(el),
      w: Math.round(cr.w * 10) / 10,
      h: Math.round(cr.h * 10) / 10,
      fullW: Math.round(cr.full.w * 10) / 10,
      fullH: Math.round(cr.full.h * 10) / 10,
      clipped: cr.w + 0.5 < cr.full.w || cr.h + 0.5 < cr.full.h,
      left: cr.left,
      top: cr.top,
      right: cr.right,
      bottom: cr.bottom,
      cx: cr.cx,
      cy: cr.cy,
    });
  });

  return {
    targets: out,
    skipped,
    viewport: { w: window.innerWidth, h: window.innerHeight },
  };
}

function matchExternalRule(rule, target) {
  if (!rule) return false;
  if (typeof rule.match === 'function') {
    return Boolean(rule.match(target));
  }
  const hostOk = !rule.hostPattern
    || (rule.hostPattern instanceof RegExp && rule.hostPattern.test(target.hrefHost || ''));
  const pathOk = !rule.pathPattern
    || (rule.pathPattern instanceof RegExp && rule.pathPattern.test(target.path || ''));
  return Boolean((rule.hostPattern || rule.pathPattern) && hostOk && pathOk);
}

function targetBounds(target) {
  const left = Number.isFinite(target.left) ? target.left : (target.cx - target.w / 2);
  const right = Number.isFinite(target.right) ? target.right : (target.cx + target.w / 2);
  const top = Number.isFinite(target.top) ? target.top : (target.cy - target.h / 2);
  const bottom = Number.isFinite(target.bottom) ? target.bottom : (target.cy + target.h / 2);
  return { left, top, right, bottom };
}

function pointToRectDistance(px, py, rect) {
  const clampedX = Math.max(rect.left, Math.min(px, rect.right));
  const clampedY = Math.max(rect.top, Math.min(py, rect.bottom));
  return Math.hypot(px - clampedX, py - clampedY);
}

function strictLevels(target) {
  if (target.inline) return { aa: false, aaRaw: false, aaa: false };
  const aaRaw = target.w < WCAG_AA_PX || target.h < WCAG_AA_PX;
  const aa = aaRaw && Boolean(target.wcag258SpacingFail);
  return { aa, aaRaw, aaa: target.w < WCAG_AAA_PX || target.h < WCAG_AAA_PX };
}

function analyzeTargets(targets, options = {}) {
  const isMobile = options.viewport === 'mobile';
  const mobileMinPx = options.mobileMinPx ?? DEFAULT_MOBILE_MIN_PX;
  const desktopDiagonalMinPx = options.desktopDiagonalMinPx ?? DEFAULT_DESKTOP_DIAGONAL_MIN_PX;
  const desktopReferenceMinPx = options.desktopReferenceMinPx ?? DEFAULT_DESKTOP_REFERENCE_PX;
  const thinPx = options.thinPx ?? DEFAULT_THIN_PX;
  const externalTargetRules = Array.isArray(options.externalTargetRules) ? options.externalTargetRules : [];

  const minPx = isMobile ? mobileMinPx : desktopReferenceMinPx;
  const analyzed = targets.map((item) => ({ ...item }));
  const boundsList = analyzed.map((item) => targetBounds(item));
  const undersizedFlags = analyzed.map((item) => !item.inline && (item.w < WCAG_AA_PX || item.h < WCAG_AA_PX));
  const wcagRadius = WCAG_AA_PX / 2;
  const eps = 1e-6;

  analyzed.forEach((t, i) => {
    let bestCenter = Infinity;
    let bestEdge = Infinity;
    let bestUndersizedCenter = Infinity;
    let intersectsTargetBox = false;
    let intersectsUndersizedCircle = false;

    analyzed.forEach((o, j) => {
      if (i === j) return;
      const centerDist = Math.hypot(t.cx - o.cx, t.cy - o.cy);
      if (centerDist < bestCenter) bestCenter = centerDist;

      const edgeDist = pointToRectDistance(t.cx, t.cy, boundsList[j]);
      if (edgeDist < bestEdge) bestEdge = edgeDist;

      if (edgeDist < wcagRadius - eps) {
        intersectsTargetBox = true;
      }
      if (undersizedFlags[j]) {
        if (centerDist < bestUndersizedCenter) bestUndersizedCenter = centerDist;
        if (centerDist < WCAG_AA_PX - eps) {
          intersectsUndersizedCircle = true;
        }
      }
    });

    t.nearestCenter = Number.isFinite(bestCenter) ? Math.round(bestCenter * 10) / 10 : null;
    t.nearestEdgeDist = Number.isFinite(bestEdge) ? Math.round(bestEdge * 10) / 10 : null;
    t.nearestUndersizedCenter = Number.isFinite(bestUndersizedCenter)
      ? Math.round(bestUndersizedCenter * 10) / 10
      : null;
    t.wcag258SpacingFail = undersizedFlags[i] && (intersectsTargetBox || intersectsUndersizedCircle);
    t.wcag258ConflictType = !t.wcag258SpacingFail
      ? null
      : (intersectsTargetBox ? 'target-box' : 'undersized-circle');
    const rawDiag = Math.hypot(t.w, t.h);
    t.diagonal = Math.round(rawDiag * 10) / 10;

    const diagOk = rawDiag >= desktopDiagonalMinPx;
    const boxMinOk = t.w >= minPx && t.h >= minPx;
    const sizeOk = isMobile ? (diagOk && boxMinOk) : diagOk;

    const notes = [];
    if (!boxMinOk) {
      notes.push(
        isMobile
          ? `모바일 최소 기준(${minPx}×${minPx}px) 미만`
          : `세부 참고 기준(${minPx}×${minPx}px) 미만`
      );
    }
    if (t.viaLabel && t.pseudoBox && (t.pseudoBox.w < minPx || t.pseudoBox.h < minPx)) {
      notes.push(
        `커스텀 아이콘(${t.pseudoBox.pseudo}) ${t.pseudoBox.w}×${t.pseudoBox.h}px < ${minPx}×${minPx}px`
      );
    }
    if (Math.min(t.w, t.h) < thinPx) {
      notes.push(`한 변 ${thinPx}px 미만(얇음)`);
    }
    if (t.clipped) {
      notes.push('overflow 영역에 의해 잘림');
    }
    t.notes = notes;

    const externalMatch = externalTargetRules.find((rule) => matchExternalRule(rule, t));
    if (externalMatch && (!sizeOk || notes.length > 0)) {
      t.verdict = 'external';
      t.externalId = externalMatch.id || 'external';
    } else if (!sizeOk) {
      t.verdict = t.inline ? 'inline' : 'fail';
    } else if (notes.length > 0) {
      t.verdict = t.inline ? 'inline' : 'note';
    } else {
      t.verdict = 'pass';
    }

    t.strict = strictLevels(t);
  });

  analyzed.forEach((t) => {
    delete t.cx;
    delete t.cy;
    delete t.left;
    delete t.top;
    delete t.right;
    delete t.bottom;
  });

  const count = (verdict) => analyzed.filter((t) => t.verdict === verdict).length;
  return {
    targets: analyzed,
    counts: {
      total: analyzed.length,
      fail: count('fail'),
      note: count('note'),
      inline: count('inline'),
      external: count('external'),
      pass: count('pass'),
    },
  };
}

function toIssues(
  analyzedTargets,
  {
    viewport = 'desktop',
    url = null,
    mobileMinPx = 24,
    desktopDiagonalMinPx = 22.68,
    standard = 'kwcag22',
  } = {}
) {
  const isMobile = viewport === 'mobile';
  const isWcag22Strict = standard === 'wcag22aa' || standard === 'strict';
  const isWcag21AOnly = standard === 'wcag21a';
  const issues = [];

  for (const t of analyzedTargets) {
    const wcag258Failed = Boolean(t.strict && t.strict.aa);
    const wcag258SpacingExempt = Boolean(t.strict && t.strict.aaRaw && !t.strict.aa);
    const wcagCodes = wcag258Failed && !isWcag21AOnly ? ['2.5.8'] : [];

    if (t.verdict === 'external') {
      issues.push({
        auditor: 'target-size',
        ruleId: 'external-target-size',
        kwcag: ['12-1'],
        wcag: wcagCodes,
        severity: isWcag21AOnly ? 'info' : 'review',
        viewport,
        url,
        selector: t.path,
        message: `외부 삽입 컨트롤(${t.externalId}) 조작영역 크기 확인이 필요합니다 (${t.w}×${t.h}px, 대각선 ${t.diagonal}px).`,
        evidence: {
          externalId: t.externalId,
          tag: t.tag,
          name: t.name,
          width: t.w,
          height: t.h,
          diagonal: t.diagonal,
          nearestCenter: t.nearestCenter,
          wcag258Failed,
          wcag258SpacingExempt,
          notes: t.notes,
        },
      });
      continue;
    }

    // Under wcag22aa / strict: enforce WCAG 2.5.8 AA (size < 24x24 AND spacing exception not met)
    if (isWcag22Strict) {
      if (wcag258Failed) {
        const conflictDetail = t.wcag258ConflictType === 'target-box'
          ? `중심-인접요소 거리 ${t.nearestEdgeDist}px < 12px`
          : `인접 소형 요소 중심거리 ${t.nearestUndersizedCenter ?? t.nearestCenter}px < 24px`;
        issues.push({
          auditor: 'target-size',
          ruleId: isMobile ? 'mobile-target-size' : 'wcag-target-size-aa',
          kwcag: ['12-1'],
          wcag: ['2.5.8'],
          severity: 'defect',
          viewport,
          url,
          selector: t.path,
          message: `WCAG 2.5.8 최소 조작영역(24×24px) 미달 및 지름 24px 판정 원 겹침(${t.w}×${t.h}px, ${conflictDetail}).`,
          evidence: {
            tag: t.tag,
            name: t.name,
            width: t.w,
            height: t.h,
            diagonal: t.diagonal,
            minPx: WCAG_AA_PX,
            viaLabel: t.viaLabel,
            pseudoBox: t.pseudoBox || null,
            clipped: t.clipped,
            nearestCenter: t.nearestCenter,
            nearestEdgeDist: t.nearestEdgeDist,
            nearestUndersizedCenter: t.nearestUndersizedCenter,
            wcag258ConflictType: t.wcag258ConflictType,
            wcag258Failed: true,
            wcag258SpacingExempt: false,
            region: t.region,
            notes: t.notes,
          },
        });
      } else if (t.verdict === 'fail' || t.verdict === 'note') {
        const spacingNote = wcag258SpacingExempt
          ? 'WCAG 2.5.8 간격 예외 충족(인접 요소 없음 또는 24px 이상 이격), '
          : '';
        issues.push({
          auditor: 'target-size',
          ruleId: 'target-size-note',
          kwcag: ['12-1'],
          wcag: [],
          severity: 'info',
          viewport,
          url,
          selector: t.path,
          message: `조작영역 참고 사항(${spacingNote}KWCAG 12-1 기준 참고): ${(t.notes || []).join(', ') || `${t.w}×${t.h}px`} (${t.w}×${t.h}px).`,
          evidence: {
            tag: t.tag,
            name: t.name,
            width: t.w,
            height: t.h,
            diagonal: t.diagonal,
            viaLabel: t.viaLabel,
            pseudoBox: t.pseudoBox || null,
            nearestCenter: t.nearestCenter,
            wcag258Failed: false,
            wcag258SpacingExempt,
            notes: t.notes,
          },
        });
      }
      continue;
    }

    // Under wcag21a: WCAG 2.1 Level A does not include SC 2.5.8 or KWCAG 12-1; report as info only
    if (isWcag21AOnly) {
      if (t.verdict === 'fail' || t.verdict === 'note') {
        issues.push({
          auditor: 'target-size',
          ruleId: 'target-size-note',
          kwcag: ['12-1'],
          wcag: [],
          severity: 'info',
          viewport,
          url,
          selector: t.path,
          message: `조작영역 참고 사항(WCAG 2.1 A 범위 외 · KWCAG 12-1 참고): ${t.w}×${t.h}px, 대각선 ${t.diagonal}px.`,
          evidence: {
            tag: t.tag,
            name: t.name,
            width: t.w,
            height: t.h,
            diagonal: t.diagonal,
            nearestCenter: t.nearestCenter,
            wcag258Failed,
            wcag258SpacingExempt,
            notes: t.notes,
          },
        });
      }
      continue;
    }

    // Default (kwcag22): enforce KWCAG 12-1 (PC diagonal 22.68px / mobile 24x24px)
    // Only tag wcag: ['2.5.8'] when WCAG 2.5.8 spacing check also fails
    if (t.verdict === 'fail') {
      issues.push({
        auditor: 'target-size',
        ruleId: isMobile ? 'mobile-target-size' : 'desktop-target-diagonal',
        kwcag: ['12-1'],
        wcag: wcagCodes,
        severity: 'defect',
        viewport,
        url,
        selector: t.path,
        message: isMobile
          ? `모바일 조작영역 크기가 최소 기준(${mobileMinPx}×${mobileMinPx}px) 미만입니다 (${t.w}×${t.h}px, 대각선 ${t.diagonal}px).`
          : `PC 조작영역 대각선이 최소 기준(${desktopDiagonalMinPx}px) 미만입니다 (${t.w}×${t.h}px, 대각선 ${t.diagonal}px).`,
        evidence: {
          tag: t.tag,
          name: t.name,
          width: t.w,
          height: t.h,
          diagonal: t.diagonal,
          minPx: isMobile ? mobileMinPx : desktopDiagonalMinPx,
          viaLabel: t.viaLabel,
          pseudoBox: t.pseudoBox || null,
          clipped: t.clipped,
          nearestCenter: t.nearestCenter,
          wcag258Failed,
          wcag258SpacingExempt,
          region: t.region,
          notes: t.notes,
        },
      });
    } else if (t.verdict === 'note') {
      issues.push({
        auditor: 'target-size',
        ruleId: 'target-size-note',
        kwcag: ['12-1'],
        wcag: wcagCodes,
        severity: 'info',
        viewport,
        url,
        selector: t.path,
        message: `조작영역 크기 참고 사항: ${t.notes.join(', ')} (${t.w}×${t.h}px).`,
        evidence: {
          tag: t.tag,
          name: t.name,
          width: t.w,
          height: t.h,
          diagonal: t.diagonal,
          viaLabel: t.viaLabel,
          pseudoBox: t.pseudoBox || null,
          nearestCenter: t.nearestCenter,
          wcag258Failed,
          wcag258SpacingExempt,
          notes: t.notes,
        },
      });
    }
  }

  return issues;
}

const auditor = {
  id: 'target-size',
  order: 40,
  supportedViewports: ['desktop', 'mobile'],
  mutatesPage: false,
  dependsOn: [],
  async auditPage({ page, url, viewport, config }) {
    const rules = config?.rules || {};
    const mobileMinPx = rules.mobileTargetMinPx ?? DEFAULT_MOBILE_MIN_PX;
    const desktopDiagonalMinPx = rules.desktopTargetDiagonalMinPx ?? DEFAULT_DESKTOP_DIAGONAL_MIN_PX;
    const externalTargetRules = rules.externalTargetRules || [];
    const standard = config?.standard || 'kwcag22';

    const collected = await page.evaluate(collectTargetsInPage);
    const { targets, counts } = analyzeTargets(collected.targets, {
      viewport,
      mobileMinPx,
      desktopDiagonalMinPx,
      externalTargetRules,
    });
    const issues = toIssues(targets, {
      viewport,
      url,
      mobileMinPx,
      desktopDiagonalMinPx,
      standard,
    });

    return {
      issues,
      data: {
        counts,
        skipped: collected.skipped,
        viewport: collected.viewport,
        targets,
      },
      meta: { counts },
    };
  },
};

module.exports = {
  auditor,
  collectTargetsInPage,
  analyzeTargets,
  toIssues,
  strictLevels,
};
