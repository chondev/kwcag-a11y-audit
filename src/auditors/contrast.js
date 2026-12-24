'use strict';

const DEFAULT_MAX_MATCHES = 30;
const DEFAULT_NORMAL_MIN = 4.5;
const DEFAULT_LARGE_MIN = 3.0;
const STYLE_TAG_ID = 'kwcag-contrast-freeze-style';

// severity "info": nothing visible to measure; "review": text may exist but was not measured.
const UNMEASURED_REASONS = Object.freeze({
  'nested-or-iframe-selector': { severity: 'review', label: 'iframe 또는 중첩 선택자' },
  'invalid-selector': { severity: 'review', label: '선택자 오류' },
  'element-not-found': { severity: 'review', label: '측정 시점에 요소 없음' },
  'unparseable-form-color': { severity: 'review', label: '폼 글자색 해석 불가' },
  'form-control-skipped': { severity: 'review', label: '설정에 따라 폼 컨트롤 측정 제외' },
  'hidden-form-control': { severity: 'info', label: '화면에 표시되지 않는 폼 컨트롤' },
  'tiny-form-control': { severity: 'info', label: '측정 가능한 폼 영역 없음' },
  'empty-form-control': { severity: 'info', label: '표시 텍스트가 없는 폼 컨트롤' },
  'no-measurable-text': { severity: 'info', label: '측정 가능한 텍스트 없음' },
});

function rgbToHex(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return null;
  return `#${rgb.slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
}

function collectInPage({
  selectors,
  maxMatches = 30,
  viewportOnly = false,
  onlySelector,
  onlyIndex,
  skipForms = false,
  normalMin = 4.5,
  largeMin = 3.0,
}) {
  const desc = (e) => (
    e.tagName.toLowerCase()
    + (e.id ? `#${e.id}` : '')
    + (typeof e.className === 'string' && e.className.trim()
      ? `.${e.className.trim().split(/\s+/).join('.')}`
      : '')
  );

  let overlay = null;
  for (const e of document.querySelectorAll('body *')) {
    const s = getComputedStyle(e);
    if (s.position !== 'fixed' || s.display === 'none' || s.visibility !== 'visible' || Number(s.opacity) === 0) {
      continue;
    }
    const r = e.getBoundingClientRect();
    if (r.width < window.innerWidth * 0.9 || r.height < window.innerHeight * 0.9) continue;
    const bg = s.backgroundColor.match(/rgba?\(([^)]+)\)/);
    const alpha = bg ? (bg[1].split(',')[3] === undefined ? 1 : Number(bg[1].split(',')[3])) : 0;
    if (alpha * Number(s.opacity) > 0.05) {
      overlay = desc(e);
      break;
    }
  }

  const rows = [];
  selectors.forEach((selector) => {
    if (onlySelector !== undefined && selector !== onlySelector) return;
    if (typeof selector !== 'string') {
      rows.push({ selector, reason: 'nested-or-iframe-selector', texts: [], unsupported: [] });
      return;
    }
    let nodes;
    try {
      nodes = [...document.querySelectorAll(selector)];
    } catch (_) {
      rows.push({ selector, reason: 'invalid-selector', texts: [], unsupported: [] });
      return;
    }
    if (!nodes.length) {
      rows.push({ selector, reason: 'element-not-found', texts: [], unsupported: [] });
      return;
    }

    const total = nodes.length;
    nodes.slice(0, maxMatches).forEach((el, index) => {
      if (onlyIndex !== undefined && index !== onlyIndex) return;
      const row = { selector, index, total, texts: [], unsupported: [] };
      const formEl = el.closest('input, textarea, select');

      if (formEl) {
        if (skipForms) {
          rows.push({ ...row, reason: 'form-control-skipped' });
          return;
        }
        const style = getComputedStyle(formEl);
        if (style.visibility !== 'visible' || style.display === 'none') {
          rows.push({ ...row, reason: 'hidden-form-control' });
          return;
        }
        const r = formEl.getBoundingClientRect();
        if (r.width <= 4 || r.height <= 4) {
          rows.push({ ...row, reason: 'tiny-form-control' });
          return;
        }
        let txt = '';
        if (formEl.tagName === 'SELECT') {
          const opt = formEl.options[formEl.selectedIndex];
          txt = opt ? opt.textContent.trim() : '';
        } else {
          txt = (formEl.value || formEl.getAttribute('placeholder') || '').trim();
        }
        if (!txt) {
          rows.push({ ...row, reason: 'empty-form-control' });
          return;
        }
        const colorStr = formEl.value || formEl.tagName === 'SELECT'
          ? style.webkitTextFillColor
          : (getComputedStyle(formEl, '::placeholder').color || style.webkitTextFillColor);
        const m = String(colorStr || '').match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);
        if (!m) {
          rows.push({ ...row, reason: 'unparseable-form-color' });
          return;
        }
        const x0 = viewportOnly ? 0 : window.scrollX;
        const y0 = viewportOnly ? 0 : window.scrollY;
        const pad = 2;
        const rect = [r.left + x0 + pad, r.top + y0 + pad, r.right + x0 - pad, r.bottom + y0 - pad];
        const size = parseFloat(style.fontSize);
        const weight = Number(style.fontWeight) || 400;
        const large = size >= 24 || (size >= 56 / 3 && weight >= 700);
        formEl.setAttribute('data-contrast-sample', '');
        row.texts.push({
          text: txt.replace(/\s+/g, ' ').slice(0, 150),
          rects: [rect],
          color: [1, 2, 3].map((i) => Number(m[i])),
          size,
          weight,
          required: large ? largeMin : normalMin,
          formControl: true,
        });
        rows.push(row);
        return;
      }

      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!node.textContent.trim() || !parent) continue;
        if (parent.closest('script, style, .visually-hidden, .blind, .sr-only, [hidden]')) continue;
        const style = getComputedStyle(parent);
        if (style.visibility !== 'visible') continue;

        const range = document.createRange();
        range.selectNodeContents(node);
        const x0 = viewportOnly ? 0 : window.scrollX;
        const y0 = viewportOnly ? 0 : window.scrollY;
        const rects = [...range.getClientRects()]
          .filter((r) => r.width > 2 && r.height > 2)
          .map((r) => [r.left + x0, r.top + y0, r.right + x0, r.bottom + y0]);
        if (!rects.length) continue;

        const m = String(style.webkitTextFillColor || style.color || '')
          .match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);
        let composited = style.textShadow !== 'none' || !m || (m[4] !== undefined && Number(m[4]) < 1);
        for (let p = parent; p; p = p.parentElement) {
          const s = getComputedStyle(p);
          if (
            s.opacity !== '1'
            || s.filter !== 'none'
            || s.mixBlendMode !== 'normal'
            || s.backgroundClip === 'text'
          ) {
            composited = true;
          }
        }

        if (composited && !m) {
          row.unsupported.push(node.textContent.trim().slice(0, 100));
          continue;
        }

        const size = parseFloat(style.fontSize);
        const weight = Number(style.fontWeight) || 400;
        const large = size >= 24 || (size >= 56 / 3 && weight >= 700);
        parent.setAttribute('data-contrast-sample', '');
        row.texts.push({
          text: node.textContent.trim().replace(/\s+/g, ' ').slice(0, 150),
          rects,
          color: [1, 2, 3].map((i) => Number(m[i])),
          size,
          weight,
          required: large ? largeMin : normalMin,
          ...(composited ? { composited: true } : {}),
        });
      }

      if (!row.texts.length && !row.unsupported.length) {
        row.reason = 'no-measurable-text';
      }
      rows.push(row);
    });
  });

  return { rows, overlay };
}

async function analyzeInPage({ rows, overlay, visible, background, restored }) {
  async function decode(base64) {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.width, image.height);
  }

  const [front, back, again] = await Promise.all([visible, background, restored].map(decode));
  const linear = (x) => (x <= 10.31475 ? (x / 255) / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4);
  const lum = (r, g, b) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const w = front.width;
  const h = front.height;

  if ([back, again].some((d) => d.width !== w || d.height !== h)) {
    throw new Error('Screenshot dimensions changed during contrast capture.');
  }

  return rows.map((row) => ({
    ...row,
    texts: row.texts.map(({ rects, color, ...record }) => {
      let min = Infinity;
      let samples = 0;
      let unstable = 0;
      let worstBackground = null;
      let worstPoint = null;
      const fg = lum(...color);

      for (const [left, top, right, bottom] of rects) {
        for (let y = Math.max(0, Math.floor(top)); y < Math.min(h, Math.ceil(bottom)); y += 1) {
          for (let x = Math.max(0, Math.floor(left)); x < Math.min(w, Math.ceil(right)); x += 1) {
            const p = (y * w + x) * 4;
            const rgb = [back.data[p], back.data[p + 1], back.data[p + 2]];
            if (rgb.some((v, i) => Math.abs(front.data[p + i] - again.data[p + i]) > 3)) {
              unstable += 1;
              continue;
            }
            if (rgb.every((v, i) => Math.abs(front.data[p + i] - v) < 12)) continue;
            if (color.some((v, i) => Math.abs(front.data[p + i] - v) > 18)) continue;
            const bg = lum(...rgb);
            const ratio = (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
            if (ratio < min) {
              min = ratio;
              worstBackground = rgb;
              worstPoint = [x, y];
            }
            samples += 1;
          }
        }
      }

      let result = samples < 4 || unstable > 0
        ? 'review'
        : min < record.required
          ? 'below'
          : 'measured-above';
      if (record.composited) result = 'review-composited';
      if (overlay && result !== 'measured-above') result = 'review-overlay';

      return {
        ...record,
        color,
        samples,
        unstable,
        worstBackground,
        worstPoint,
        ratio: samples >= 4 ? Math.round(min * 100) / 100 : null,
        result,
      };
    }),
  }));
}

async function preparePageForContrast(page) {
  await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {});
  await page
    .evaluate(() => Promise.all(
      [...document.images]
        .filter((img) => !img.complete)
        .map((img) => new Promise((resolve) => {
          img.onload = img.onerror = resolve;
          setTimeout(resolve, 3000);
        }))
    ))
    .catch(() => {});

  await page.evaluate((styleId) => {
    if (document.getElementById(styleId)) return;
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
    document.head.appendChild(style);
  }, STYLE_TAG_ID);
}

async function cleanupPageAfterContrast(page) {
  if (page.isClosed()) return;
  await page.evaluate((styleId) => {
    document.getElementById(styleId)?.remove();
    document.querySelectorAll('[data-contrast-sample]').forEach((el) => {
      el.removeAttribute('data-contrast-sample');
    });
  }, STYLE_TAG_ID).catch(() => {});
}

async function measureSelectors(page, selectors, opts = {}) {
  const {
    focus = null,
    maxMatches = DEFAULT_MAX_MATCHES,
    skipForms = false,
    normalMin = DEFAULT_NORMAL_MIN,
    largeMin = DEFAULT_LARGE_MIN,
  } = opts;

  if (focus) {
    await page.evaluate(({ s, i }) => {
      const e = document.querySelectorAll(s)[i];
      if (e) e.scrollIntoView({ block: 'center', behavior: 'instant' });
    }, { s: focus.selector, i: focus.index });
    await page.waitForTimeout(150);
  }

  await page.evaluate(() => {
    document.querySelectorAll('[data-contrast-sample]').forEach((el) => {
      el.removeAttribute('data-contrast-sample');
    });
  });

  const { rows, overlay } = await page.evaluate(collectInPage, {
    selectors,
    maxMatches,
    viewportOnly: Boolean(focus),
    onlySelector: focus ? focus.selector : undefined,
    onlyIndex: focus ? focus.index : undefined,
    skipForms,
    normalMin,
    largeMin,
  });

  if (!rows.some((r) => r.texts.length > 0)) {
    return { rows, overlay };
  }

  const shotOpts = { fullPage: !focus, scale: 'css', animations: 'disabled', timeout: 30000 };
  const visible = await page.screenshot(shotOpts);
  const background = await page.screenshot({
    ...shotOpts,
    style:
      '[data-contrast-sample]{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}'
      + '[data-contrast-sample]::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important}',
  });
  const restored = await page.screenshot(shotOpts);

  const measured = await page.evaluate(analyzeInPage, {
    rows,
    overlay,
    visible: visible.toString('base64'),
    background: background.toString('base64'),
    restored: restored.toString('base64'),
  });

  return { rows: measured, overlay };
}

function toStandardIssues(rows, { viewport = 'desktop', url = null, overlay = null } = {}) {
  const issues = [];
  const pushUnmeasured = (row, severity, label, evidence) => {
    issues.push({
      auditor: 'contrast',
      ruleId: 'contrast-unmeasured',
      kwcag: ['8-1'],
      wcag: ['1.4.3'],
      severity,
      viewport,
      url,
      selector: typeof row.selector === 'string' ? row.selector : JSON.stringify(row.selector),
      message: `명도 대비를 측정하지 못했습니다(${label})${evidence.text ? `: "${evidence.text.slice(0, 40)}"` : '.'}`,
      evidence,
    });
  };

  for (const row of rows) {
    if (row.reason) {
      const { severity, label } = UNMEASURED_REASONS[row.reason] || { severity: 'review', label: row.reason };
      pushUnmeasured(row, severity, label, { reason: row.reason });
    }
    for (const text of row.unsupported || []) {
      pushUnmeasured(row, 'review', '글자색 해석 불가', { reason: 'unsupported-text-color', text });
    }
    for (const textRec of row.texts || []) {
      if (textRec.result === 'measured-above') continue;

      const isDefect = textRec.result === 'below';
      const isFocus = textRec.state === 'focus';
      const ruleId = isDefect
        ? (isFocus ? 'contrast-focus-below' : 'contrast-below')
        : `contrast-${textRec.result}`;

      const fgHex = rgbToHex(textRec.color);
      const bgHex = rgbToHex(textRec.worstBackground);
      const reviewReasons = {
        review: '픽셀 샘플 부족 또는 변동',
        'review-composited': '합성 효과(opacity·text-shadow 등)',
        'review-overlay': '전면 오버레이 감지',
      };

      const message = isDefect
        ? `${isFocus ? ':focus 상태 ' : ''}명도 대비 기준(${textRec.required}:1) 미달: 실측 ${textRec.ratio}:1 (${fgHex} / ${bgHex}, "${textRec.text.slice(0, 40)}")`
        : `명도 대비 수동 확인 필요(${reviewReasons[textRec.result] || textRec.result}): "${textRec.text.slice(0, 40)}"${textRec.ratio != null ? ` (참고 ${textRec.ratio}:1)` : ''}`;

      issues.push({
        auditor: 'contrast',
        ruleId,
        kwcag: ['8-1'],
        wcag: ['1.4.3'],
        severity: isDefect ? 'defect' : 'review',
        viewport,
        url,
        selector: row.selector,
        message,
        evidence: {
          result: textRec.result,
          ratio: textRec.ratio,
          required: textRec.required,
          color: fgHex,
          worstBackground: bgHex,
          fontSize: textRec.size,
          fontWeight: textRec.weight,
          samples: textRec.samples,
          unstable: textRec.unstable,
          text: textRec.text,
          state: textRec.state || 'default',
          formControl: Boolean(textRec.formControl),
          overlay: overlay || null,
        },
      });
    }
  }

  return issues;
}

/** Counts how the texts that axe left undecided measured in their default (not :focus) state. */
function summarizeAxeTargets(rows, axeTargets) {
  const targets = new Set(axeTargets);
  const counts = { measuredTexts: 0, passed: 0, failed: 0, review: 0, unmeasured: 0 };
  for (const row of rows) {
    if (!targets.has(row.selector)) continue;
    counts.unmeasured += (row.reason ? 1 : 0) + (row.unsupported || []).length;
    for (const { result, state } of row.texts || []) {
      if (state === 'focus') continue;
      counts.measuredTexts += 1;
      if (result === 'measured-above') counts.passed += 1;
      else if (result === 'below') counts.failed += 1;
      else counts.review += 1;
    }
  }
  return counts;
}

const auditor = {
  id: 'contrast',
  order: 70,
  supportedViewports: ['desktop', 'mobile'],
  mutatesPage: true,
  dependsOn: ['axe'],
  async auditPage({ page, url, viewport, config, previousResults }) {
    const axeIncomplete = previousResults?.axe?.incomplete || [];
    const axeTargets = axeIncomplete.find((r) => r.id === 'color-contrast')?.targets || [];
    const rules = config?.rules || {};
    const extraSelectors = Array.isArray(rules.contrastSelectors) ? rules.contrastSelectors : [];
    const selectors = [...new Set([...axeTargets, ...extraSelectors])].filter(Boolean);

    if (selectors.length === 0) {
      return {
        issues: [],
        data: { selectorCount: 0, rows: [] },
        meta: { selectorCount: 0, measuredTexts: 0 },
      };
    }

    const measureOpts = {
      maxMatches: rules.contrastMaxMatches ?? DEFAULT_MAX_MATCHES,
      skipForms: Boolean(rules.contrastSkipForms),
      normalMin: rules.contrastNormalMin ?? DEFAULT_NORMAL_MIN,
      largeMin: rules.contrastLargeMin ?? DEFAULT_LARGE_MIN,
    };

    const includeStates = Boolean(config?.options?.includeStates);

    await preparePageForContrast(page);
    try {
      const first = await measureSelectors(page, selectors, measureOpts);
      const rows = first.rows;
      const overlay = first.overlay;

      // Re-measure review items in viewport in case fullPage had scroll/sticky instability
      for (const row of rows) {
        if (!row.texts.some((t) => t.result === 'review')) continue;
        try {
          const again = await measureSelectors(page, [row.selector], {
            ...measureOpts,
            focus: { selector: row.selector, index: row.index },
          });
          const match = again.rows.find((r) => r.selector === row.selector && r.index === row.index);
          if (match) {
            row.texts = match.texts;
            row.remeasured = true;
          }
        } catch (_) {}
      }

      if (includeStates) {
        for (const row of rows.slice(0, 10)) {
          if (!row.texts.length || typeof row.selector !== 'string') continue;
          try {
            const loc = page.locator(row.selector).nth(row.index);
            if ((await loc.count()) === 0) continue;
            const isInteractive = await loc
              .evaluate((e) => /^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName))
              .catch(() => false);
            if (!isInteractive) continue;
            await loc.focus();
            await page.waitForTimeout(100);
            const focused = await measureSelectors(page, [row.selector], {
              ...measureOpts,
              focus: { selector: row.selector, index: row.index },
            });
            const fRow = focused.rows.find((r) => r.selector === row.selector && r.index === row.index);
            if (fRow) {
              fRow.texts
                .filter((t) => t.result === 'below')
                .forEach((t) => {
                  row.texts.push({ ...t, state: 'focus' });
                });
            }
          } catch (_) {}
        }
      }

      const issues = toStandardIssues(rows, { viewport, url, overlay });
      const measuredTexts = rows.reduce((sum, r) => sum + (r.texts?.length || 0), 0);

      return {
        issues,
        data: { selectorCount: selectors.length, overlay, rows },
        meta: {
          selectorCount: selectors.length,
          measuredTexts,
          ...(axeTargets.length > 0 ? { axeTargets: summarizeAxeTargets(rows, axeTargets) } : {}),
        },
      };
    } finally {
      await cleanupPageAfterContrast(page);
    }
  },
};

module.exports = {
  auditor,
  collectInPage,
  analyzeInPage,
  measureSelectors,
  toStandardIssues,
  summarizeAxeTargets,
  rgbToHex,
};
