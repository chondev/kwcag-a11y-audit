'use strict';

const DEFAULT_SKIP_WIDTHS = [1440, 1280, 768, 390];
const DEFAULT_MAX_TABS = 60;

const RULE_META = Object.freeze({
  'anchor-without-href': { kwcag: ['10-1'], wcag: ['2.1.1'] },
  'noninteractive-onclick': { kwcag: ['10-1'], wcag: ['2.1.1'] },
  'hidden-focus-target': { kwcag: ['11-3'], wcag: ['2.4.7'] },
  'missing-focus-ring': { kwcag: ['11-2'], wcag: ['2.4.7'] },
  'low-contrast-focus-ring': { kwcag: ['11-2'], wcag: ['1.4.11', '2.4.7'] },
  'focus-order-jump': { kwcag: ['4-1', '11-1'], wcag: ['2.4.3'] },
  'select-arrow-focus-jump': { kwcag: ['26-3', '11-1'], wcag: ['3.2.2'] },
  'skip-nav-invisible-on-focus': { kwcag: ['17-2'], wcag: ['2.4.1'] },
  'skip-nav-target-missing': { kwcag: ['17-2'], wcag: ['2.4.1'] },
  'skip-nav-target-hidden': { kwcag: ['17-2'], wcag: ['2.4.1'] },
  'skip-nav-focus-not-moved': { kwcag: ['17-2'], wcag: ['2.4.1'] },
  'dialog-missing-role': { kwcag: ['11-1'], wcag: ['4.1.2'] },
  'dialog-focus-not-entered': { kwcag: ['11-1'], wcag: ['2.4.3'] },
  'dialog-focus-escaped': { kwcag: ['11-1'], wcag: ['2.1.2'] },
  'dialog-esc-not-closed': { kwcag: ['11-1'], wcag: ['2.1.2'] },
  'dialog-focus-not-returned': { kwcag: ['11-1'], wcag: ['2.4.3'] },
});

function prepareFocusAuditInPage() {
  const issues = [];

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

  function isVisible(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden) return false;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.opacity === '0') return false;
    }
    if (getComputedStyle(el).visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function snapshotPseudo(node) {
    return ['::before', '::after'].map((pseudo) => {
      const ps = getComputedStyle(node, pseudo);
      if (ps.content === 'none' || ps.content === 'normal' || ps.display === 'none'
        || ps.visibility === 'hidden' || ps.opacity === '0') return '';
      return [ps.opacity, ps.outline, ps.border, ps.boxShadow, ps.backgroundColor, ps.width, ps.height].join('|');
    }).join('||');
  }

  function snapshotStyle(el) {
    const cs = getComputedStyle(el);
    return {
      pseudo: snapshotPseudo(el),
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
      outlineColor: cs.outlineColor,
      boxShadow: cs.boxShadow,
      borderTopColor: cs.borderTopColor,
      borderTopWidth: cs.borderTopWidth,
      borderBottomColor: cs.borderBottomColor,
      backgroundColor: cs.backgroundColor,
      textDecorationLine: cs.textDecorationLine,
    };
  }

  document.querySelectorAll('a:not([href])').forEach((a) => {
    if (!isVisible(a)) return;
    const hasTab = a.hasAttribute('tabindex') && Number(a.getAttribute('tabindex')) >= 0;
    const onclick = a.getAttribute('onclick') || '';
    const cursor = getComputedStyle(a).cursor;
    if (!hasTab && (onclick || cursor === 'pointer')) {
      issues.push({
        severity: 'fail',
        category: 'keyboard',
        ruleId: 'anchor-without-href',
        message: `href 없는 <a> 클릭 요소("${(a.textContent || '').trim().slice(0, 40)}") — 키보드 포커스 불가`,
        path: shortPath(a),
      });
    }
  });

  const NON_INTERACTIVE = new Set(['DIV', 'SPAN', 'LABEL', 'TD', 'LI', 'P', 'IMG', 'DD', 'DT', 'STRONG', 'I']);
  document.querySelectorAll('[onclick]').forEach((el) => {
    if (!NON_INTERACTIVE.has(el.tagName)) return;
    if (!isVisible(el)) return;
    if (el.closest('a[href], button, [role="button"], [role="link"]')) return;
    if (el.hasAttribute('tabindex') && Number(el.getAttribute('tabindex')) >= 0) return;
    if (el.tagName === 'LABEL') {
      const f = el.getAttribute('for');
      if ((f && document.getElementById(f)) || el.querySelector('input, select, textarea')) return;
    }
    const hasInnerControl = Array.from(
      el.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).some(isVisible);
    const label = `비대화형 <${el.tagName.toLowerCase()}>에 onclick만 있고 tabindex가 없습니다("${(el.textContent || '').trim().slice(0, 40)}").`;
    issues.push({
      severity: hasInnerControl ? 'review' : 'fail',
      category: 'keyboard',
      ruleId: 'noninteractive-onclick',
      message: hasInnerControl ? `${label} 내부 링크·버튼으로 같은 기능을 쓸 수 있는지 확인하세요.` : label,
      path: shortPath(el),
    });
  });

  const snapMap = new Map();
  let seq = 1;
  document
    .querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')
    .forEach((el) => {
      const kfaId = String(seq++);
      el.dataset.kfaId = kfaId;
      const usesLabelProxy = el.tagName === 'INPUT' && /^(checkbox|radio|file)$/i.test(el.type);
      const assocLabel = (usesLabelProxy && el.id)
        ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
        : null;
      snapMap.set(kfaId, {
        self: snapshotStyle(el),
        parent: el.parentElement ? snapshotStyle(el.parentElement) : null,
        label: assocLabel && assocLabel !== el.parentElement ? snapshotStyle(assocLabel) : null,
      });
    });

  window.__kfaSnap = snapMap;
  if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) {
    document.activeElement.blur();
  }
  return { issues };
}

function inspectActiveElementInPage() {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;

  function shortPath(node) {
    const parts = [];
    for (let n = node; n && n.nodeType === 1 && parts.length < 4; n = n.parentElement) {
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

  function parseRgb(str) {
    const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!m) return null;
    const a = m[4] === undefined ? 1 : Number(m[4]);
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
  }

  function parseBoxShadowColors(boxShadow) {
    if (!boxShadow || boxShadow === 'none') return [];
    const matches = String(boxShadow).match(/rgba?\(\d+,\s*\d+,\s*\d+(?:,\s*[\d.]+)?\)/g) || [];
    return matches.map(parseRgb).filter((c) => c && c.a > 0.1);
  }

  function lum(c) {
    const lin = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  }

  function contrast(c1, c2) {
    const l1 = lum(c1);
    const l2 = lum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function effectiveBg(node) {
    for (let n = node; n && n.nodeType === 1; n = n.parentElement) {
      const c = parseRgb(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0.1) return c;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }

  function snapshotPseudo(node) {
    return ['::before', '::after'].map((pseudo) => {
      const ps = getComputedStyle(node, pseudo);
      if (ps.content === 'none' || ps.content === 'normal' || ps.display === 'none'
        || ps.visibility === 'hidden' || ps.opacity === '0') return '';
      return [ps.opacity, ps.outline, ps.border, ps.boxShadow, ps.backgroundColor, ps.width, ps.height].join('|');
    }).join('||');
  }

  function snapshotStyle(node) {
    const cs = getComputedStyle(node);
    return {
      pseudo: snapshotPseudo(node),
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
      outlineColor: cs.outlineColor,
      boxShadow: cs.boxShadow,
      borderTopColor: cs.borderTopColor,
      borderTopWidth: cs.borderTopWidth,
      borderBottomColor: cs.borderBottomColor,
      backgroundColor: cs.backgroundColor,
      textDecorationLine: cs.textDecorationLine,
    };
  }

  function hasVisualChange(before, after) {
    if (!before || !after) return false;
    const ow = parseFloat(after.outlineWidth) || 0;
    if (after.outlineStyle !== 'none' && ow > 0) return true;
    return (
      before.boxShadow !== after.boxShadow
      || before.borderTopColor !== after.borderTopColor
      || before.borderTopWidth !== after.borderTopWidth
      || before.borderBottomColor !== after.borderBottomColor
      || before.backgroundColor !== after.backgroundColor
      || before.textDecorationLine !== after.textDecorationLine
      || (after.pseudo !== '||' && before.pseudo !== after.pseudo)
    );
  }

  function region(node) {
    if (node.closest('header, [role="banner"]')) return 'header';
    if (node.closest('nav, [role="navigation"]')) return 'nav';
    if (node.closest('aside, [role="complementary"]')) return 'aside';
    if (node.closest('footer, [role="contentinfo"]')) return 'footer';
    if (node.closest('main, [role="main"], article')) return 'main';
    return 'other';
  }

  function finishTransitions(node, withPseudo = false) {
    if (!node || typeof node.getAnimations !== 'function') return;
    try {
      node.getAnimations({ subtree: withPseudo }).forEach((anim) => {
        if (typeof CSSTransition !== 'undefined' && anim instanceof CSSTransition) {
          anim.finish();
        }
      });
    } catch (_) {}
  }

  function isElementVisuallyShown(node) {
    if (!node) return false;
    const nr = node.getBoundingClientRect();
    const ncs = getComputedStyle(node);
    return (
      nr.width > 1
      && nr.height > 1
      && ncs.display !== 'none'
      && ncs.visibility !== 'hidden'
      && ncs.opacity !== '0'
    );
  }

  function computeOutlineContrast(targetNode, styleSnap) {
    const ow = parseFloat(styleSnap.outlineWidth) || 0;
    const hasOut = styleSnap.outlineStyle !== 'none' && ow > 0;
    if (!hasOut || styleSnap.outlineStyle === 'auto') return null;
    const oc = parseRgb(styleSnap.outlineColor);
    const bg = effectiveBg(targetNode.parentElement || targetNode);
    const shadowColors = parseBoxShadowColors(styleSnap.boxShadow);
    const ratios = [];
    if (oc && oc.a > 0.1 && bg) {
      ratios.push(contrast(oc, bg));
    }
    // Dual-color focus ring (e.g. white box-shadow halo + colored outline on dark bg)
    if (bg && shadowColors.length > 0) {
      for (const sc of shadowColors) {
        ratios.push(contrast(sc, bg));
      }
    }
    if (ratios.length === 0) return null;
    return Math.round(Math.max(...ratios) * 100) / 100;
  }

  const usesLabelProxy = el.tagName === 'INPUT' && /^(checkbox|radio|file)$/i.test(el.type);
  const assocLabel = (usesLabelProxy && el.id)
    ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
    : null;
  const siblingLabel = assocLabel && assocLabel !== el.parentElement ? assocLabel : null;

  finishTransitions(el, true);
  finishTransitions(el.parentElement);
  finishTransitions(siblingLabel, true);

  const kfaId = el.dataset ? el.dataset.kfaId : null;
  const before = (window.__kfaSnap && kfaId && window.__kfaSnap.get(kfaId)) || null;
  const afterSelf = snapshotStyle(el);
  const afterParent = el.parentElement ? snapshotStyle(el.parentElement) : null;
  const afterLabel = siblingLabel ? snapshotStyle(siblingLabel) : null;
  const selfOutlineWidth = parseFloat(afterSelf.outlineWidth) || 0;
  const selfHasOutline = afterSelf.outlineStyle !== 'none' && selfOutlineWidth > 0;
  const parentOutlineWidth = afterParent ? (parseFloat(afterParent.outlineWidth) || 0) : 0;
  const parentHasRing = Boolean(
    afterParent
    && (
      (afterParent.outlineStyle !== 'none' && parentOutlineWidth > 0)
      || (before && before.parent && before.parent.boxShadow !== afterParent.boxShadow)
    )
  );
  const labelOutlineWidth = afterLabel ? (parseFloat(afterLabel.outlineWidth) || 0) : 0;
  const labelHasRing = Boolean(
    siblingLabel
    && isElementVisuallyShown(siblingLabel)
    && afterLabel
    && (
      (afterLabel.outlineStyle !== 'none' && labelOutlineWidth > 0)
      || (before && before.label && hasVisualChange(before.label, afterLabel))
      || (!before && parseBoxShadowColors(afterLabel.boxShadow).length > 0)
    )
  );
  const selfHasIndicator = before ? hasVisualChange(before.self, afterSelf) : selfHasOutline;

  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const isSkipCandidate = el.tagName === 'A' && /^#.+/.test(el.getAttribute('href') || '');
  const isFixed = Boolean(el.closest('[style*="position: fixed"], [style*="position:fixed"]'))
    || cs.position === 'fixed';
  const hiddenRect = r.width <= 1
    || r.height <= 1
    || cs.opacity === '0'
    || cs.visibility === 'hidden'
    || r.right <= 0
    || r.left >= window.innerWidth + 50;

  const outlineContrast = (usesLabelProxy && hiddenRect && labelHasRing)
    ? computeOutlineContrast(siblingLabel, afterLabel)
    : computeOutlineContrast(el, afterSelf);

  const labelFallbackText = (() => {
    const alb = el.getAttribute('aria-labelledby');
    if (alb) {
      const joined = alb
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent || '')
        .join(' ')
        .trim();
      if (joined) return joined;
    }
    return (assocLabel && (assocLabel.innerText || assocLabel.textContent)) || '';
  })();

  const posRect = (usesLabelProxy && hiddenRect && labelHasRing && siblingLabel)
    ? siblingLabel.getBoundingClientRect()
    : r;

  return {
    kfaId,
    tag: el.tagName.toLowerCase(),
    type: el.type || '',
    id: el.id || '',
    path: shortPath(el),
    text: (
      el.innerText
      || el.textContent
      || el.getAttribute('aria-label')
      || el.getAttribute('title')
      || labelFallbackText
      || ''
    ).replace(/\s+/g, ' ').trim().slice(0, 40),
    region: region(el),
    usesLabelProxy,
    isSkipCandidate,
    isFixed,
    hiddenRect,
    hasIndicator: selfHasIndicator || parentHasRing || labelHasRing,
    parentHasRing: parentHasRing || labelHasRing,
    labelHasRing,
    outlineStyle: afterSelf.outlineStyle,
    outlineWidth: afterSelf.outlineWidth,
    outlineContrast,
    topDoc: Math.round(posRect.top + window.scrollY),
    leftDoc: Math.round(posRect.left + window.scrollX),
    rightDoc: Math.round(posRect.right + window.scrollX),
    rect: { w: Math.round(r.width), h: Math.round(r.height) },
  };
}

async function scanTabTraversal(page, maxTabs = DEFAULT_MAX_TABS) {
  const issues = [];
  const seenKfa = new Set();
  let prevMain = null;
  let tabCount = 0;

  await page.evaluate(() => {
    window.scrollTo(0, 0);
    const hadTabIndex = document.body.hasAttribute('tabindex');
    const prevTabIndex = document.body.getAttribute('tabindex');
    document.body.setAttribute('tabindex', '-1');
    document.body.focus({ preventScroll: true });
    if (hadTabIndex) document.body.setAttribute('tabindex', prevTabIndex);
    else document.body.removeAttribute('tabindex');
  });

  for (let i = 0; i < maxTabs; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(inspectActiveElementInPage);
    if (!info) break;
    const key = info.kfaId || `${info.path}|${info.text}`;
    if (seenKfa.has(key)) break;
    seenKfa.add(key);
    tabCount += 1;

    if (info.hiddenRect && !(info.usesLabelProxy && info.parentHasRing) && !(info.isSkipCandidate && i < 4)) {
      issues.push({
        severity: 'fail',
        category: 'focus',
        ruleId: 'hidden-focus-target',
        message: `화면에 보이지 않는 요소(${info.rect.w}×${info.rect.h})로 키보드 초점이 이동했습니다("${info.text}").`,
        path: info.path,
      });
      continue;
    }

    if (!info.hasIndicator) {
      issues.push({
        severity: 'fail',
        category: 'focus',
        ruleId: 'missing-focus-ring',
        message: `키보드 초점 시 포커스 표시(outline/box-shadow/border 변화)가 없습니다("${info.text}").`,
        path: info.path,
      });
    } else if (info.outlineContrast != null && info.outlineContrast < 3.0) {
      issues.push({
        severity: 'review',
        category: 'focus',
        ruleId: 'low-contrast-focus-ring',
        message: `포커스링 명도 대비가 부족합니다(${info.outlineContrast}:1 < 3:1, "${info.text}").`,
        path: info.path,
        evidence: { outlineContrast: info.outlineContrast },
      });
    }

    if (info.region === 'main' && !info.isFixed) {
      const movedToRightColumn = prevMain
        && info.leftDoc >= prevMain.rightDoc - 40
        && info.leftDoc >= prevMain.leftDoc + 150;
      if (prevMain && info.topDoc < prevMain.topDoc - 220 && !movedToRightColumn) {
        issues.push({
          severity: 'review',
          category: 'order',
          ruleId: 'focus-order-jump',
          message: `본문 내 초점이 위쪽으로 크게 역행했습니다(${prevMain.topDoc}px → ${info.topDoc}px, "${prevMain.text}" → "${info.text}").`,
          path: info.path,
        });
      }
      prevMain = info;
    }
  }

  return { issues, tabCount };
}

async function scanSkipNavWidths(page, widths = DEFAULT_SKIP_WIDTHS) {
  const issues = [];
  const results = [];
  const origVp = page.viewportSize();

  try {
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(80);
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        const hadTabIndex = document.body.hasAttribute('tabindex');
        const prevTabIndex = document.body.getAttribute('tabindex');
        document.body.setAttribute('tabindex', '-1');
        document.body.focus({ preventScroll: true });
        if (hadTabIndex) document.body.setAttribute('tabindex', prevTabIndex);
        else document.body.removeAttribute('tabindex');
      });

      for (let idx = 1; idx <= 2; idx += 1) {
        await page.keyboard.press('Tab');
        const link = await page.evaluate(() => {
          const a = document.activeElement;
          if (!a || a.tagName !== 'A') return null;
          const href = a.getAttribute('href') || '';
          if (!/^#.+/.test(href)) return null;
          const r = a.getBoundingClientRect();
          return {
            txt: (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim(),
            href,
            shown: r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < window.innerHeight,
          };
        });
        if (!link) continue;

        await page.keyboard.press('Enter');
        await page.waitForTimeout(120);
        const after = await page.evaluate((h) => {
          let t = null;
          try {
            t = document.querySelector(h);
          } catch (_) {
            t = null;
          }
          const a = document.activeElement;
          const r = t ? t.getBoundingClientRect() : null;
          const cs = t ? getComputedStyle(t) : null;
          const targetVisible = Boolean(
            t && r && r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'
          );
          const focusedOnTarget = Boolean(t && a && (a === t || t.contains(a)));
          return {
            exists: Boolean(t),
            targetVisible,
            focusedOnTarget,
            focusedTag: a ? a.tagName.toLowerCase() + (a.id ? `#${a.id}` : '') : '',
          };
        }, link.href);

        let focusedOnNextTab = false;
        if (after.exists && after.targetVisible && !after.focusedOnTarget) {
          // Modern browsers advance the sequential focus navigation starting point
          // even when the landmark target lacks tabindex="-1"; verify via one Tab.
          await page.keyboard.press('Tab');
          focusedOnNextTab = await page.evaluate((h) => {
            let t = null;
            try {
              t = document.querySelector(h);
            } catch (_) {
              return false;
            }
            const a = document.activeElement;
            if (!t || !a || a === document.body || a === document.documentElement) return false;
            if (a === t || t.contains(a)) return true;
            const hasFocusableInside = Boolean(
              t.querySelector('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')
            );
            if (!hasFocusableInside && (t.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)) {
              return true;
            }
            return false;
          }, link.href);
        }

        results.push({ width: w, idx, ...link, after: { ...after, focusedOnNextTab } });

        if (!link.shown) {
          issues.push({
            severity: 'fail',
            category: 'skip-nav',
            ruleId: 'skip-nav-invisible-on-focus',
            message: `폭 ${w}px에서 건너뛰기 링크("${link.txt}" → ${link.href})가 초점 시 화면에 표시되지 않습니다.`,
            path: `a[href="${link.href}"]`,
            evidence: { width: w, href: link.href },
          });
        } else if (!after.exists) {
          issues.push({
            severity: 'fail',
            category: 'skip-nav',
            ruleId: 'skip-nav-target-missing',
            message: `폭 ${w}px에서 건너뛰기 링크("${link.txt}" → ${link.href})의 대상 요소가 존재하지 않습니다.`,
            path: `a[href="${link.href}"]`,
            evidence: { width: w, href: link.href },
          });
        } else if (!after.targetVisible) {
          issues.push({
            severity: 'fail',
            category: 'skip-nav',
            ruleId: 'skip-nav-target-hidden',
            message: `폭 ${w}px에서 건너뛰기 링크("${link.txt}" → ${link.href})의 대상 영역이 숨겨져 있습니다.`,
            path: `a[href="${link.href}"]`,
            evidence: { width: w, href: link.href },
          });
        } else if (!after.focusedOnTarget && !focusedOnNextTab) {
          issues.push({
            severity: 'fail',
            category: 'skip-nav',
            ruleId: 'skip-nav-focus-not-moved',
            message: `폭 ${w}px에서 건너뛰기 링크("${link.txt}" → ${link.href}) Enter 후 초점이 대상으로 이동하지 않았습니다(현재: ${after.focusedTag}).`,
            path: `a[href="${link.href}"]`,
            evidence: { width: w, href: link.href, focusedTag: after.focusedTag },
          });
        }

        await page.evaluate(() => {
          window.scrollTo(0, 0);
          const hadTabIndex = document.body.hasAttribute('tabindex');
          const prevTabIndex = document.body.getAttribute('tabindex');
          document.body.setAttribute('tabindex', '-1');
          document.body.focus({ preventScroll: true });
          if (hadTabIndex) document.body.setAttribute('tabindex', prevTabIndex);
          else document.body.removeAttribute('tabindex');
        });
        for (let k = 0; k < idx; k += 1) await page.keyboard.press('Tab');
      }
    }
  } finally {
    if (origVp && !page.isClosed()) {
      await page.setViewportSize(origVp).catch(() => {});
    }
  }

  return { issues, results };
}

/**
 * On macOS ArrowDown opens the option list instead of changing the value, so the change that
 * the key causes on other systems is reproduced with events. Returns whether that was done.
 */
async function simulateSelectChange(page, sid) {
  const state = await page.evaluate((k) => {
    const el = document.querySelector(`select[data-kfa-sel="${k}"]`);
    return {
      pending: Boolean(el && document.activeElement === el && el.selectedIndex === el.__kfaOrigIdx && !el.__kfaKeyHandled),
      open: Boolean(el && CSS.supports('selector(:open)') && el.matches(':open')),
    };
  }, sid);
  if (state.open) await page.keyboard.press('Escape');
  if (!state.pending) return false;

  return page.evaluate((k) => {
    const el = document.querySelector(`select[data-kfa-sel="${k}"]`);
    if (!el) return false;
    const next = Array.from(el.options).findIndex((option, i) => (
      i > el.selectedIndex && !option.disabled && !option.hidden && !option.closest('optgroup[disabled]')
    ));
    if (next < 0) return false;
    el.selectedIndex = next;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, sid);
}

async function scanSelectArrowDown(page, { platform = process.platform } = {}) {
  const issues = [];
  const selectIds = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('select').forEach((sel, idx) => {
      if (sel.disabled || sel.options.length < 2) return;
      const r = sel.getBoundingClientRect();
      const cs = getComputedStyle(sel);
      if (r.width === 0 || r.height === 0 || cs.display === 'none' || cs.visibility === 'hidden') return;
      const k = `kfa-sel-${idx}`;
      sel.dataset.kfaSel = k;
      out.push(k);
    });
    return out.slice(0, 10);
  });
  if (selectIds.length === 0) return { issues, checked: 0 };

  let navBlocked = false;
  const blocker = (route) => {
    if (route.request().isNavigationRequest()) {
      navBlocked = true;
    }
    route.abort('blockedbyclient').catch(() => {});
  };
  await page.route('**/*', blocker);

  try {
    for (const sid of selectIds) {
      navBlocked = false;
      const before = await page.evaluate((k) => {
        const el = document.querySelector(`select[data-kfa-sel="${k}"]`);
        if (!el) return null;
        const origIdx = el.selectedIndex;
        const blockedBefore = Number(window.__kwcagBlockedSubmits || 0);
        window.__kfaSelectSubmitBlocked = false;
        const form = el.form;
        if (form && !form.__kfaOrigSubmit) {
          form.__kfaOrigSubmit = form.submit;
          form.submit = () => {
            window.__kfaSelectSubmitBlocked = true;
          };
        }
        el.focus();
        el.__kfaOrigIdx = origIdx;
        el.__kfaKeyHandled = false;
        // A page that handles the key itself does not get the default value change.
        window.addEventListener('keydown', (event) => {
          if (event.target === el) el.__kfaKeyHandled = event.defaultPrevented;
        }, { once: true });
        return {
          origIdx,
          blockedBefore,
          path: el.id ? `select#${el.id}` : `select[name="${el.name || ''}"]`,
        };
      }, sid);
      if (!before) continue;

      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(120);

      let simulated = false;
      if (platform === 'darwin' && !navBlocked) {
        simulated = await simulateSelectChange(page, sid);
        if (simulated) await page.waitForTimeout(120);
      }

      const after = await page.evaluate(({ k, blockedBefore }) => {
        const el = document.querySelector(`select[data-kfa-sel="${k}"]`);
        const active = document.activeElement;
        const submitBlocked = Boolean(window.__kfaSelectSubmitBlocked)
          || Number(window.__kwcagBlockedSubmits || 0) > blockedBefore;
        if (el && el.form && el.form.__kfaOrigSubmit) {
          el.form.submit = el.form.__kfaOrigSubmit;
          delete el.form.__kfaOrigSubmit;
        }
        return {
          stillFocused: Boolean(el && active === el),
          activeTag: active ? active.tagName.toLowerCase() + (active.id ? `#${active.id}` : '') : '',
          submitBlocked,
        };
      }, { k: sid, blockedBefore: before.blockedBefore });

      if (navBlocked || after.submitBlocked || !after.stillFocused) {
        issues.push({
          severity: 'fail',
          category: 'keyboard',
          ruleId: 'select-arrow-focus-jump',
          message: `<select> ArrowDown 입력 시 ${navBlocked || after.submitBlocked ? '의도치 않은 이동/제출이 발생했습니다.' : `초점이 이탈했습니다(현재: ${after.activeTag}).`}${simulated ? ' (macOS에서는 방향키가 목록만 열므로 값 변경 이벤트로 재현)' : ''}`,
          path: before.path,
        });
      }

      await page.evaluate(({ k, idx }) => {
        const el = document.querySelector(`select[data-kfa-sel="${k}"]`);
        if (el) el.selectedIndex = idx;
      }, { k: sid, idx: before.origIdx });
    }
  } finally {
    await page.unroute('**/*', blocker).catch(() => {});
  }

  return { issues, checked: selectIds.length };
}

async function scanPopupTriggers(page, triggerSelectors = []) {
  const issues = [];
  for (const sel of triggerSelectors) {
    const loc = page.locator(sel).first();
    if ((await loc.count()) === 0) continue;
    await loc.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);

    const openState = await page.evaluate((triggerSel) => {
      const trigger = document.querySelector(triggerSel);
      const dialogs = Array.from(
        document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open], .modal, .layer_popup, .layer-popup, .popup')
      ).filter((d) => {
        const r = d.getBoundingClientRect();
        const cs = getComputedStyle(d);
        return r.width > 50 && r.height > 50 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
      });
      const dlg = dialogs[dialogs.length - 1] || null;
      if (!dlg) return { opened: false };
      dlg.dataset.kfaDialog = 'active';
      const active = document.activeElement;
      return {
        opened: true,
        hasRoleDialog: dlg.getAttribute('role') === 'dialog' || dlg.tagName === 'DIALOG',
        focusEntered: Boolean(active && (active === dlg || dlg.contains(active))),
        isModal: dlg.getAttribute('aria-modal') === 'true' || dlg.matches(':modal'),
        triggerExists: Boolean(trigger),
      };
    }, sel);

    if (!openState.opened) continue;
    if (!openState.hasRoleDialog) {
      issues.push({
        severity: 'review',
        category: 'dialog',
        ruleId: 'dialog-missing-role',
        message: `레이어 팝업(${sel})에 role="dialog"가 누락되었습니다.`,
        path: sel,
      });
    }
    if (!openState.focusEntered) {
      issues.push({
        severity: 'fail',
        category: 'dialog',
        ruleId: 'dialog-focus-not-entered',
        message: `레이어 팝업(${sel}) 열림 후 초점이 팝업 내부로 이동하지 않았습니다.`,
        path: sel,
      });
    }

    let escaped = false;
    for (let i = 0; i < 15; i += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => {
        const dlg = document.querySelector('[data-kfa-dialog="active"]');
        const a = document.activeElement;
        // Content behind a native modal is inert; focus on <body> means the browser UI, not the background.
        if (dlg && dlg.matches(':modal') && (!a || a === document.body)) return true;
        return Boolean(dlg && a && (a === dlg || dlg.contains(a)));
      });
      if (!inside) {
        escaped = true;
        break;
      }
    }
    if (escaped) {
      issues.push({
        severity: openState.isModal ? 'fail' : 'review',
        category: 'dialog',
        ruleId: 'dialog-focus-escaped',
        message: `레이어 팝업(${sel}) 내부 Tab 순회 시 배경으로 초점이 벗어났습니다.${openState.isModal ? '' : ' 모달로 동작하는 팝업인지 확인하세요.'}`,
        path: sel,
      });
    }

    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const closedState = await page.evaluate((triggerSel) => {
      const trigger = document.querySelector(triggerSel);
      const dlg = document.querySelector('[data-kfa-dialog="active"]');
      let stillOpen = false;
      if (dlg) {
        const r = dlg.getBoundingClientRect();
        const cs = getComputedStyle(dlg);
        stillOpen = r.width > 50 && r.height > 50 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
        delete dlg.dataset.kfaDialog;
      }
      return { stillOpen, returned: Boolean(trigger && document.activeElement === trigger) };
    }, sel);

    if (closedState.stillOpen) {
      issues.push({
        severity: 'review',
        category: 'dialog',
        ruleId: 'dialog-esc-not-closed',
        message: `레이어 팝업(${sel})이 Esc 키로 닫히지 않았습니다. 키보드로 닫을 수 있는 버튼이 있는지 확인하세요.`,
        path: sel,
      });
    } else if (!closedState.returned) {
      issues.push({
        severity: 'fail',
        category: 'dialog',
        ruleId: 'dialog-focus-not-returned',
        message: `레이어 팝업(${sel}) 닫힘 후 초점이 원래 트리거로 복귀하지 않았습니다.`,
        path: sel,
      });
    }
  }
  return { issues };
}

function toStandardIssues(rawIssues, { viewport = 'desktop', url = null } = {}) {
  return rawIssues.map((raw) => {
    const meta = RULE_META[raw.ruleId] || { kwcag: [], wcag: [] };
    return {
      auditor: 'keyboard-focus',
      ruleId: raw.ruleId,
      kwcag: meta.kwcag,
      wcag: meta.wcag,
      severity: raw.severity === 'fail' ? 'defect' : 'review',
      viewport,
      url,
      selector: raw.path || null,
      message: raw.message,
      evidence: {
        category: raw.category,
        ...(raw.evidence || {}),
      },
    };
  });
}

const auditor = {
  id: 'keyboard-focus',
  order: 90,
  supportedViewports: ['desktop'],
  mutatesPage: true,
  dependsOn: [],
  async auditPage({ page, url, viewport, config }) {
    const rules = config?.rules || {};
    const maxTabs = rules.maxTabs ?? DEFAULT_MAX_TABS;
    const skipNavWidths = Array.isArray(rules.skipNavWidths) ? rules.skipNavWidths : DEFAULT_SKIP_WIDTHS;
    const popupTriggers = Array.isArray(rules.popupTriggers) ? rules.popupTriggers : [];

    const prep = await page.evaluate(prepareFocusAuditInPage);
    const tabRes = await scanTabTraversal(page, maxTabs);
    const selRes = await scanSelectArrowDown(page);
    const skipRes = skipNavWidths.length > 0
      ? await scanSkipNavWidths(page, skipNavWidths)
      : { issues: [], results: [] };
    const popRes = popupTriggers.length > 0
      ? await scanPopupTriggers(page, popupTriggers)
      : { issues: [] };

    const rawIssues = [
      ...prep.issues,
      ...tabRes.issues,
      ...selRes.issues,
      ...skipRes.issues,
      ...popRes.issues,
    ];
    const issues = toStandardIssues(rawIssues, { viewport, url });

    return {
      issues,
      data: {
        tabCount: tabRes.tabCount,
        selectsChecked: selRes.checked,
        skipResults: skipRes.results,
      },
      meta: {
        tabCount: tabRes.tabCount,
        selectsChecked: selRes.checked,
      },
    };
  },
};

module.exports = {
  auditor,
  prepareFocusAuditInPage,
  scanTabTraversal,
  scanSkipNavWidths,
  scanSelectArrowDown,
  scanPopupTriggers,
  toStandardIssues,
  RULE_META,
};
