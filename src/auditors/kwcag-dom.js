'use strict';

const { isWcagOnlyStandard } = require('../config/defaults');

const RULE_META = Object.freeze({
  'table-layout-no-role': { kwcag: ['3-1'], wcag: ['1.3.1'] },
  'table-missing-caption': { kwcag: ['3-1'], wcag: ['1.3.1'] },
  'table-hidden-caption': { kwcag: ['3-1'], wcag: ['1.3.1'] },
  'table-empty-caption': { kwcag: ['3-1'], wcag: ['1.3.1'] },
  'table-caption-generic': { kwcag: ['3-1'], wcag: ['1.3.1'] },
  'table-th-no-scope': { kwcag: ['3-2'], wcag: ['1.3.1'] },
  'table-complex-headers': { kwcag: ['3-2'], wcag: ['1.3.1'] },
  'state-tab-missing': { kwcag: ['1-6', '6-1'], wcag: ['4.1.2'] },
  'state-active-missing': { kwcag: ['6-1', '6-2'], wcag: ['1.4.1', '4.1.2'] },
  'slider-aria-live': { kwcag: ['1-6'], wcag: ['2.2.2', '4.1.2'] },
  'close-btn-popup-prefix': { kwcag: ['19-1'], wcag: ['2.4.4'] },
  'new-window-notice-hidden-by-css': { kwcag: ['26-1'], wcag: ['3.2.2'] },
  'missing-new-window-notice': { kwcag: ['26-1'], wcag: ['3.2.2'] },
  'duplicate-ambiguous-link': { kwcag: ['19-1'], wcag: ['2.4.4'] },
  'broken-label-for': { kwcag: ['29-1'], wcag: ['1.3.1', '3.3.2'] },
  'hidden-input-exposed-to-at': { kwcag: ['29-1'], wcag: ['1.3.1'] },
  'placeholder-only-label': { kwcag: ['29-1'], wcag: ['3.3.2'] },
  'label-in-name-mismatch': { kwcag: ['23-1'], wcag: ['2.5.3'] },
  'readonly-date-input': { kwcag: ['10-1'], wcag: ['2.1.1'] },
  'select-onchange-jump': { kwcag: ['26-3'], wcag: ['3.2.2'] },
  'vague-split-input-label': { kwcag: ['29-1'], wcag: ['3.3.2'] },
  'duplicate-row-input-label': { kwcag: ['29-1'], wcag: ['3.3.2'] },
  'alt-meaningless': { kwcag: ['1-1'], wcag: ['1.1.1'] },
  'alt-redundant-word': { kwcag: ['1-1'], wcag: ['1.1.1'] },
  'alt-quality-suspect': { kwcag: ['1-1'], wcag: ['1.1.1'] },
  'alt-duplicate-link-text': { kwcag: ['1-1'], wcag: ['1.1.1'] },
  'sensory-instruction': { kwcag: ['5-1'], wcag: ['1.3.3'] },
});

const DEFAULT_GENERIC_LINK_NAMES = [
  '더 보기', '더보기', '상세 보기', '상세보기', '자세히 보기', '자세히보기', '보기',
  '선택', '선택하기', '바로 가기', '바로가기', '다운로드', '열기', '닫기',
  '가입하기', '신청하기', '수정', '삭제', '인쇄', '출력',
  'more', 'view', 'detail', 'details', 'download', 'select', 'open', 'close', 'read more',
];

const DEFAULT_STATE_CONTAINER_HINTS = ['tab', 'step', 'process', 'progress', 'filter', 'category', 'sort'];

// Raw failures that are certification findings rather than WCAG failures.
function isCertificationOnly(raw) {
  return raw.ruleId === 'alt-redundant-word' || (raw.ruleId === 'table-th-no-scope' && !raw.complexTable);
}

function collectKwcagDomInPage(opts = {}) {
  const issues = [];
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const ignoreSelectors = Array.isArray(opts.ignoreSelectors) ? opts.ignoreSelectors : [];
  const genericLinkNames = new Set(
    (opts.genericLinkNames || []).map((name) => norm(name).toLowerCase()).filter(Boolean)
  );
  const stateHintTokens = (opts.stateContainerHints || [])
    .map((token) => String(token).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .filter(Boolean);
  const STATE_CONTAINER_RE = new RegExp(`(${stateHintTokens.join('|') || 'tab|step'})`, 'i');

  function isIgnored(el) {
    if (!el || ignoreSelectors.length === 0) return false;
    return ignoreSelectors.some((sel) => {
      try {
        return Boolean(el.closest(sel));
      } catch (_) {
        return false;
      }
    });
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

  function isHiddenFromAT(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden || n.getAttribute('aria-hidden') === 'true') return true;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return true;
    }
    return false;
  }

  function isVisuallyRendered(el) {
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

  function exposedText(el) {
    let out = '';
    (function walk(n) {
      if (!n) return;
      if (n.nodeType === 3) {
        out += n.nodeValue;
        return;
      }
      if (n.nodeType !== 1) return;
      const tag = n.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
      if (n.hidden || n.getAttribute('aria-hidden') === 'true') return;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      if (tag === 'IMG' || (tag === 'INPUT' && n.type === 'image')) {
        out += ` ${n.getAttribute('alt') || ''} `;
        return;
      }
      n.childNodes.forEach(walk);
    })(el);
    return norm(out);
  }

  function effectiveAccName(el) {
    const al = norm(el.getAttribute('aria-label'));
    if (al) return al;
    const alb = norm(el.getAttribute('aria-labelledby'));
    if (alb) {
      const txt = norm(
        alb
          .split(/\s+/)
          .map((id) => document.getElementById(id))
          .filter(Boolean)
          .map((n) => exposedText(n))
          .join(' ')
      );
      if (txt) return txt;
    }
    const txt = exposedText(el);
    if (txt) return txt;
    return norm(el.getAttribute('title') || el.getAttribute('value') || '');
  }

  function effectiveFullNoticeText(el) {
    return norm([
      exposedText(el),
      el.getAttribute('aria-label') || '',
      el.getAttribute('title') || '',
    ].join(' '));
  }

  function region(el) {
    if (el.closest('header, [role="banner"]')) return 'header';
    if (el.closest('nav, [role="navigation"]')) return 'nav';
    if (el.closest('aside, [role="complementary"]')) return 'aside';
    if (el.closest('footer, [role="contentinfo"]')) return 'footer';
    if (el.closest('main, [role="main"], article')) return 'main';
    return 'other';
  }

  function pushIssue(severity, category, ruleId, message, el, extra) {
    if (isIgnored(el)) return;
    issues.push({
      severity,
      category,
      ruleId,
      message,
      path: el ? shortPath(el) : '',
      region: el ? region(el) : 'other',
      ...(extra || {}),
    });
  }

  // 1. Tables (3-1, 3-2)
  document.querySelectorAll('table').forEach((table) => {
    if (!isVisuallyRendered(table) || isHiddenFromAT(table) || isIgnored(table)) return;
    const role = (table.getAttribute('role') || '').toLowerCase();
    if (role === 'presentation' || role === 'none') return;

    const caption = table.querySelector(':scope > caption');
    const ths = Array.from(table.querySelectorAll('th')).filter((th) => !isHiddenFromAT(th));
    const tds = Array.from(table.querySelectorAll('td')).filter((td) => !isHiddenFromAT(td));

    if (ths.length === 0 && !caption) {
      if (tds.length > 0) {
        pushIssue(
          'review',
          'table',
          'table-layout-no-role',
          'caption과 th가 없는 표에 role="presentation"이 미지정되었습니다(데이터 표 여부 확인).',
          table
        );
      }
      return;
    }

    const isComplexTable = (table.tHead ? table.tHead.rows.length : 0) > 1
      || table.querySelector('th[colspan], th[rowspan]') !== null;

    if (!caption) {
      const labelledBy = norm(table.getAttribute('aria-labelledby'))
        .split(' ')
        .map((id) => (id ? document.getElementById(id) : null))
        .filter(Boolean)
        .map((el) => norm(el.textContent))
        .join(' ');
      const figcaption = table.closest('figure')?.querySelector('figcaption');
      const altName = norm(table.getAttribute('aria-label')) || norm(labelledBy)
        || (figcaption && !isHiddenFromAT(figcaption) ? exposedText(figcaption) : '');
      if (altName) {
        pushIssue(
          'review',
          'table',
          'table-missing-caption',
          `<caption> 없이 다른 방법으로 표 제목("${altName.slice(0, 40)}")을 제공합니다. 표의 제목과 구성을 충분히 알 수 있는지 확인하세요.`,
          table
        );
      } else {
        pushIssue('fail', 'table', 'table-missing-caption', '데이터 표에 <caption>이 누락되었습니다.', table);
      }
    } else if (isHiddenFromAT(caption)) {
      pushIssue(
        'fail',
        'table',
        'table-hidden-caption',
        '<caption>이 display:none·visibility:hidden·hidden·aria-hidden으로 숨겨져 보조기술에 노출되지 않습니다.',
        caption
      );
    } else {
      const capText = exposedText(caption);
      if (!capText) {
        pushIssue('fail', 'table', 'table-empty-caption', '<caption> 내용이 비어 있습니다.', caption);
      } else if (/(?:정보\s*제공|정보가\s*기재된\s*표|안내\s*표)\s*$/.test(capText)) {
        pushIssue(
          'review',
          'table',
          'table-caption-generic',
          `<caption>이 포괄 문구로 끝납니다("${capText.slice(0, 60)}") — 표 제목과 항목 요약을 구체적으로 제공하세요.`,
          caption
        );
      }
    }

    const noScopeThs = ths.filter((th) => !norm(th.getAttribute('scope')) && !norm(th.getAttribute('id')));
    if (noScopeThs.length > 0) {
      pushIssue(
        'fail',
        'table',
        'table-th-no-scope',
        `<th> ${noScopeThs.length}개에 scope(또는 id) 속성이 누락되었습니다.`,
        table,
        { missingCount: noScopeThs.length, complexTable: isComplexTable }
      );
    }

    const theadRows = table.tHead ? table.tHead.rows.length : 0;
    const spanThs = table.querySelectorAll('th[colspan], th[rowspan]').length;
    const hasHeaders = table.querySelectorAll('td[headers]').length > 0;
    const hasGroupScope = ths.some((th) => /group/i.test(th.getAttribute('scope') || ''));
    if ((theadRows > 1 || (spanThs > 0 && theadRows > 0)) && !hasHeaders && !hasGroupScope) {
      pushIssue(
        'review',
        'table',
        'table-complex-headers',
        `다단/병합 머리글 표(thead ${theadRows}행, span th ${spanThs}개)에 headers/id 또는 colgroup/rowgroup 사용 여부 확인이 필요합니다.`,
        table
      );
    }
  });

  // 2. Active state / STEP state & slider aria-live (1-6, 6-1, 6-2)
  const STATE_TEXT_RE = /(선택됨|선택\s*상태|현재\s*단계|현재\s*페이지|현재\s*위치|진행\s*단계|진행됨|활성|selected|current)/i;
  const checkedStateEls = new Set();

  document.querySelectorAll('[role="tab"], .active, .on, .current, .selected').forEach((el) => {
    if (!isVisuallyRendered(el) || isHiddenFromAT(el) || isIgnored(el)) return;
    if (el.closest('header, nav, footer, .slick-dots, .swiper-pagination, .bx-pager')) return;
    if (checkedStateEls.has(el)) return;

    const isRoleTab = el.getAttribute('role') === 'tab';
    const hasActiveClass = el.classList.contains('active')
      || el.classList.contains('on')
      || el.classList.contains('current')
      || el.classList.contains('selected');
    if (isRoleTab && !hasActiveClass) return;

    if (!isRoleTab) {
      if (!/^(LI|A|BUTTON|DIV)$/.test(el.tagName)) return;
      const hintParts = [el.className || '', el.id || ''];
      for (let anc = el.parentElement, depth = 0; anc && depth < 3; anc = anc.parentElement, depth += 1) {
        hintParts.push(anc.className || '', anc.id || '', anc.getAttribute('role') || '');
      }
      if (!STATE_CONTAINER_RE.test(hintParts.join(' '))) return;
      if (el.querySelector('.active, .on, .current, .selected')) return;
    }
    checkedStateEls.add(el);

    const interactiveChild = el.querySelector(':scope > a, :scope > button');
    const candidates = interactiveChild ? [el, interactiveChild] : [el];
    const hasAriaState = candidates.some((c) => {
      const sel = c.getAttribute('aria-selected');
      const cur = c.getAttribute('aria-current');
      const prs = c.getAttribute('aria-pressed');
      return sel === 'true' || (cur && cur !== 'false') || prs === 'true';
    });
    const fullText = candidates.map((c) => effectiveFullNoticeText(c)).join(' ');
    if (!hasAriaState && !STATE_TEXT_RE.test(fullText)) {
      // Without role="tab" the active state is only guessed from class names.
      pushIssue(
        isRoleTab ? 'fail' : 'review',
        'state',
        isRoleTab ? 'state-tab-missing' : 'state-active-missing',
        `활성 상태 항목("${exposedText(el).slice(0, 40)}")에 aria-selected/aria-current 또는 상태 텍스트('선택됨'/'현재단계')가 누락되었습니다.`,
        el
      );
    }
  });

  document.querySelectorAll('[aria-live]').forEach((el) => {
    if (isIgnored(el)) return;
    const live = (el.getAttribute('aria-live') || '').toLowerCase();
    if (live !== 'polite' && live !== 'assertive') return;
    const sliderAnc = el.closest(
      '[class*="slide"], [class*="swiper"], [class*="slick"], [class*="carousel"], [class*="banner"], [id*="slider"]'
    );
    if (sliderAnc) {
      // aria-live="polite" is recommended for carousels that do not rotate automatically.
      pushIssue(
        'review',
        'state',
        'slider-aria-live',
        `슬라이드/배너 영역에 aria-live="${live}"가 지정되어 자동 전환되는 경우 스크린리더 탐색을 방해할 수 있습니다. 자동 전환 여부를 확인하세요.`,
        el
      );
    }
  });

  // 3. Repeated ambiguous links & effective new-window notice (19-1, 26-1)
  const NEW_WIN_NOTICE_RE = /(새\s*창|새\s*탭|new\s*(?:window|tab))/i;
  const NEW_WIN_FUNC_RE = /(?:window\.open\s*\(|(?:^|[^\w])(?:openPopup|openWindow)\s*\()/i;
  const ambGroups = new Map();

  document.querySelectorAll('a[href], button, [role="button"], [role="link"]').forEach((el) => {
    if (!isVisuallyRendered(el) || isHiddenFromAT(el) || isIgnored(el)) return;
    if (el.disabled) return;
    const acc = effectiveAccName(el);
    const fullNotice = effectiveFullNoticeText(el);
    const reg = region(el);

    if (/팝업\s*닫기/.test(acc)) {
      pushIssue(
        'review',
        'link',
        'close-btn-popup-prefix',
        `닫기 버튼에 불필요한 '팝업' 접두어가 포함되어 있습니다("${acc.slice(0, 40)}").`,
        el
      );
    }

    if (reg !== 'header' && reg !== 'nav' && reg !== 'footer' && genericLinkNames.has(acc.toLowerCase())) {
      const targetKey = norm(
        `${el.getAttribute('href') || ''}|${el.getAttribute('onclick') || ''}|${el.dataset ? JSON.stringify(el.dataset) : ''}`
      );
      const key = acc.toLowerCase();
      if (!ambGroups.has(key)) ambGroups.set(key, { name: acc, targets: new Set(), count: 0, firstEl: el });
      const group = ambGroups.get(key);
      group.count += 1;
      group.targets.add(targetKey || `idx:${group.count}`);
    }

    const targetAttr = (el.getAttribute('target') || '').toLowerCase();
    const onclickAttr = el.getAttribute('onclick') || '';
    const hrefAttr = el.getAttribute('href') || '';
    const opensNewWin = targetAttr === '_blank'
      || NEW_WIN_FUNC_RE.test(onclickAttr)
      || NEW_WIN_FUNC_RE.test(hrefAttr);

    if (opensNewWin && !NEW_WIN_NOTICE_RE.test(fullNotice)) {
      const rawText = norm(el.textContent || '');
      const hiddenNoticeLost = NEW_WIN_NOTICE_RE.test(rawText);
      pushIssue(
        'fail',
        'link',
        hiddenNoticeLost ? 'new-window-notice-hidden-by-css' : 'missing-new-window-notice',
        hiddenNoticeLost
          ? `새 창 안내 텍스트가 DOM에 있으나 CSS(display:none 등)로 가려져 보조기술에 노출되지 않습니다("${acc.slice(0, 40)}").`
          : `새 창 열림 요소에 실효 '새 창' 안내가 누락되었습니다("${acc.slice(0, 40)}").`,
        el
      );
    }
  });

  for (const g of ambGroups.values()) {
    if (g.count >= 2 && g.targets.size >= 2) {
      // WCAG 2.4.4 allows the purpose to come from surrounding context, which needs human judgement.
      pushIssue(
        'review',
        'link',
        'duplicate-ambiguous-link',
        `동일한 모호 링크/버튼 이름("${g.name}")이 서로 다른 대상에 ${g.count}회 반복되었습니다.`,
        g.firstEl,
        { count: g.count, name: g.name }
      );
    }
  }

  // 4. Form labels, label-in-name, readonly datepicker, select onchange (29-1, 23-1, 10-1, 26-3)
  const DATE_KO_RE = /(기간|일자|날짜|생년월일)/;
  const DATE_WORD_RE = /^(?:date|cal|calendar|datepicker|ymd|birth|birthday|day|dt|(?:start|strt|end|from|to|birth|reg)(?:date|dt|day|ymd))$/;
  // Compare whole words so that "width" (dt) or "vertical" (cal) are not taken for dates.
  const isDateHint = (text) => DATE_KO_RE.test(text) || String(text)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .some((word) => DATE_WORD_RE.test(word));
  const SELECT_JUMP_RE = /(submit\s*\(|location\.|goPage|changePage|movePage)/i;
  const rowLabels = new Map();

  document.querySelectorAll('label[for]').forEach((lab) => {
    if (!isVisuallyRendered(lab) || isHiddenFromAT(lab) || isIgnored(lab)) return;
    const f = norm(lab.getAttribute('for'));
    if (f && !document.getElementById(f)) {
      pushIssue('review', 'form', 'broken-label-for', `<label for="${f}"> 대상 id="${f}" 요소가 DOM에 없습니다.`, lab);
    }
  });

  document
    .querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea'
    )
    .forEach((ctrl) => {
      if (ctrl.disabled || isIgnored(ctrl)) return;
      const isCheckOrRadio = ctrl.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(ctrl.type);
      const id = norm(ctrl.getAttribute('id'));
      const labelFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      const wrapLabel = ctrl.closest('label');
      const lab = labelFor || wrapLabel;
      const rendered = isVisuallyRendered(ctrl);

      if (!rendered) {
        if (!isHiddenFromAT(ctrl) && !(isCheckOrRadio && lab && isVisuallyRendered(lab))) {
          const r = ctrl.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) {
            pushIssue(
              'review',
              'form',
              'hidden-input-exposed-to-at',
              '화면에 미표시(0×0)이나 display:none·aria-hidden 없이 보조기술에 노출된 입력 서식입니다.',
              ctrl
            );
          }
        }
        return;
      }
      if (isHiddenFromAT(ctrl)) return;

      const ariaLabel = norm(ctrl.getAttribute('aria-label'));
      const titleAttr = norm(ctrl.getAttribute('title'));
      const placeholder = norm(ctrl.getAttribute('placeholder'));
      const labText = lab ? exposedText(lab) : '';
      const hasAnyLabel = Boolean(labText || ariaLabel || norm(ctrl.getAttribute('aria-labelledby')) || titleAttr);

      if (!hasAnyLabel && placeholder) {
        pushIssue(
          'fail',
          'form',
          'placeholder-only-label',
          `placeholder("${placeholder.slice(0, 30)}")만 있고 label/title/aria-label이 누락되었습니다.`,
          ctrl
        );
      }

      if (
        lab
        && isVisuallyRendered(lab)
        && labText.length >= 2
        && ariaLabel
        && !ariaLabel.toLowerCase().includes(labText.toLowerCase())
      ) {
        pushIssue(
          'review',
          'form',
          'label-in-name-mismatch',
          `보이는 레이블("${labText.slice(0, 30)}")이 aria-label("${ariaLabel.slice(0, 30)}")에 포함되지 않았습니다.`,
          ctrl
        );
      }

      if (ctrl.tagName === 'INPUT' && ctrl.readOnly) {
        const hint = [ctrl.id, ctrl.name, ctrl.className, titleAttr, placeholder, labText].join(' ');
        const nearCalBtn = ctrl.parentElement
          && Array.from(ctrl.parentElement.querySelectorAll('button, img')).some((el) => (
            el.classList.contains('ui-datepicker-trigger') || isDateHint(el.getAttribute('class') || '')
          ));
        if (ctrl.classList.contains('hasDatepicker') || nearCalBtn || isDateHint(hint)) {
          pushIssue(
            'review',
            'form',
            'readonly-date-input',
            `달력/날짜 입력칸에 readonly 속성이 지정되어 직접 입력할 수 없습니다("${(labText || titleAttr || ctrl.name || ctrl.id).slice(0, 30)}"). 키보드로 날짜를 선택할 수 있는지 확인하세요.`,
            ctrl
          );
        }
      }

      if (ctrl.tagName === 'SELECT') {
        const onchange = ctrl.getAttribute('onchange') || '';
        if (SELECT_JUMP_RE.test(onchange)) {
          pushIssue(
            'review',
            'form',
            'select-onchange-jump',
            '<select onchange>가 즉시 이동/제출을 호출하여 방향키 탐색 시 초점 이탈 위험이 있습니다.',
            ctrl
          );
        }
      }

      const row = ctrl.closest('tr');
      const effLabel = ariaLabel || labText || titleAttr;
      if (row && effLabel && !isCheckOrRadio) {
        if (/^(앞자리|뒷자리|가운데\s*자리|번호)$/.test(effLabel)) {
          pushIssue(
            'review',
            'form',
            'vague-split-input-label',
            `분할 입력칸 이름이 모호합니다("${effLabel}") — 항목명을 함께 제공하세요.`,
            ctrl
          );
        }
        if (!rowLabels.has(row)) rowLabels.set(row, new Map());
        const m = rowLabels.get(row);
        const k = effLabel.toLowerCase();
        m.set(k, (m.get(k) || 0) + 1);
        if (m.get(k) === 2) {
          pushIssue(
            'review',
            'form',
            'duplicate-row-input-label',
            `같은 행 내 여러 입력 서식이 동일한 이름("${effLabel.slice(0, 30)}")을 공유합니다.`,
            ctrl
          );
        }
      }
    });

  // 5. Alt quality & sensory instructions (1-1, 5-1)
  const IMAGE_FILE_RE = /\.(?:jpe?g|png|gif|svg|webp|bmp)(?![a-z0-9])/i;
  const ALT_GUIDE_RE = /(?:아래|하단|상세|자세한)[^.]{0,20}(?:참고|참조)/;
  // Only a word that ends the alt text names the image type; elsewhere it is usually content.
  // "subject" finds pages or captions that are about that very thing, where the word must stay.
  const ALT_TYPE_WORDS = [
    { re: /(?:이미지|(?<![a-z])(?:images?|img))$/i, subject: /이미지|image/i, strong: true },
    { re: /(?:버튼|(?<![a-z])(?:button|btn))$/i, subject: /버튼|button/i, strong: true },
    { re: /(?:로고|(?<![a-z])logo)$/i, subject: /로고|logo|심[벌볼]|(?<![a-z])[cb]i(?![a-z])/i, strong: true },
    { re: /(?:아이콘|(?<![a-z])icon)$/i, subject: /아이콘|icon/i, strong: true },
    { re: /(?:[섬썸]네일|(?<![a-z])thumbnail)$/i, subject: /[섬썸]네일|thumbnail/i, strong: true },
    { re: /(?:사진들?|(?<![a-z])(?:photo|picture))$/i, subject: /사진|포토|photo|picture/i },
    { re: /그림$/, subject: /그림/ },
    { re: /(?:배너|(?<![a-z])banner)$/i, subject: /배너|banner/i },
    { re: /(?<![A-Za-z])[CB]I$/, subject: /로고|logo|심[벌볼]|(?<![a-z])[cb]i(?![a-z])/i },
  ];
  const ALT_COMPOUND_RE = /(?:(?:브랜드|기업|국가|도시|위성|의료|현미경|초음파|CT|MRI|brand|satellite)\s*(?:이미지|images?)|(?:라디오|푸시|radio|push)\s*(?:버튼|button)|(?:앱|패션|app|fashion)\s*(?:아이콘|icon)|청사진|밑그림|power\s*bi)$/i;

  function trimAltTail(text) {
    let prev;
    let out = text;
    do {
      prev = out;
      out = out
        .replace(/\s*[([][^()[\]]*[)\]]$/, '')
        .replace(/\s*새\s*창(?:\s*열림)?$/, '')
        .replace(/[\s\d_.,!~/#:-]+$/, '')
        .replace(/\s*입니다$/, '');
    } while (out !== prev);
    return out;
  }

  function checkAltWording(img, alt) {
    const quoted = `("${alt.slice(0, 50)}")`;
    if (/^\S+$/.test(alt) && IMAGE_FILE_RE.test(alt.slice(-5))) {
      pushIssue('fail', 'content', 'alt-meaningless', `alt에 이미지 내용 대신 파일명이 들어 있습니다${quoted}.`, img);
      return;
    }
    if (IMAGE_FILE_RE.test(alt) || ALT_GUIDE_RE.test(alt)) {
      pushIssue('review', 'content', 'alt-quality-suspect', `alt에 파일명이나 "아래 참고" 같은 안내 문구가 있습니다${quoted}. 이미지에 적힌 글자가 아니라면 빼세요.`, img);
      return;
    }

    const core = trimAltTail(alt.replace(/^[([]([^()[\]]*)[)\]]$/, '$1'));
    const type = ALT_TYPE_WORDS.find(({ re }) => re.test(core));
    if (!type || ALT_COMPOUND_RE.test(core)) return;

    const context = [
      document.title,
      ...Array.from(document.querySelectorAll('h1'), (h) => h.textContent),
      img.closest('figure')?.querySelector('figcaption')?.textContent,
      img.closest('section, article')?.querySelector('h2, h3, h4, h5, h6')?.textContent,
    ].join(' ');
    if (type.subject.test(context)) return;

    let rest = core;
    for (let hit = type; hit; hit = ALT_TYPE_WORDS.find(({ re }) => re.test(rest))) {
      rest = trimAltTail(rest.replace(hit.re, ''));
    }
    const word = core.match(type.re)[0];
    if (!rest) {
      // In a link or button the word can be the name of the destination, e.g. a "사진" menu.
      const mayBeName = img.closest('a[href], button, [role="button"]') !== null || /^[CB]I$/.test(core);
      if (mayBeName) {
        pushIssue('review', 'content', 'alt-quality-suspect', `alt가 "${word}"처럼 종류만 나타냅니다${quoted}. 링크·버튼의 목적을 알 수 있는지 확인하세요.`, img);
      } else {
        pushIssue('fail', 'content', 'alt-meaningless', `alt가 종류만 나타내고 이미지 내용을 설명하지 않습니다${quoted}.`, img);
      }
    } else if (type.strong) {
      pushIssue('fail', 'content', 'alt-redundant-word', `alt 끝에 불필요한 단어 "${word}"가 있습니다${quoted}. 이미지에 실제로 적힌 글자가 아니라면 빼세요.`, img);
    } else {
      pushIssue('review', 'content', 'alt-quality-suspect', `alt 끝의 "${word}"가 꼭 필요한지 확인하세요${quoted}.`, img);
    }
  }
  const SENSORY_RE = /(빨간\s*색|파란\s*색|초록\s*색|붉은\s*색|오른쪽\s*버튼|왼쪽\s*버튼|상단\s*박스|위\s*박스|아래\s*그림)/;

  const invImagesMap = new Map();
  document.querySelectorAll('img').forEach((img) => {
    if (!isVisuallyRendered(img) || isHiddenFromAT(img) || isIgnored(img)) return;
    const alt = norm(img.getAttribute('alt'));
    if (alt) checkAltWording(img, alt);
    const parentLink = img.closest('a[href]');
    if (parentLink && alt) {
      let siblingText = '';
      parentLink.childNodes.forEach((n) => {
        if (n === img || (n.nodeType === 1 && n.contains(img))) return;
        siblingText += ` ${n.nodeType === 3 ? n.nodeValue : exposedText(n)}`;
      });
      if (norm(siblingText).toLowerCase() === alt.toLowerCase()) {
        pushIssue(
          'review',
          'content',
          'alt-duplicate-link-text',
          `같은 링크 안 텍스트와 동일한 alt가 중복됩니다("${alt.slice(0, 40)}") — 장식/아이콘이면 alt=""를 검토하세요.`,
          img
        );
      }
    }
    const reg = region(img);
    if (reg === 'main' || reg === 'other') {
      const r = img.getBoundingClientRect();
      if (img.naturalWidth >= 40 || r.width >= 40) {
        let srcPath = img.getAttribute('src') || '';
        try {
          srcPath = new URL(img.currentSrc || img.src, location.href).pathname;
        } catch (_) {}
        if (!invImagesMap.has(srcPath)) {
          invImagesMap.set(srcPath, {
            src: srcPath,
            alt: img.getAttribute('alt'),
            renderedW: Math.round(r.width),
            naturalW: img.naturalWidth,
            scaleRatio: img.naturalWidth > 0 ? Math.round((r.width / img.naturalWidth) * 100) / 100 : null,
          });
        }
      }
    }
  });

  document.querySelectorAll('input[type="image"]').forEach((input) => {
    if (!isVisuallyRendered(input) || isHiddenFromAT(input) || isIgnored(input)) return;
    const alt = norm(input.getAttribute('alt'));
    if (alt) checkAltWording(input, alt);
  });

  const mainRoot = document.querySelector('main, [role="main"]') || document.body;
  const seenSensory = new Set();
  mainRoot.querySelectorAll('p, li, span, div.txt, .info, .notice, .guide').forEach((el) => {
    if (!isVisuallyRendered(el) || el.children.length > 3 || isIgnored(el)) return;
    const txt = exposedText(el);
    if (!txt || txt.length > 200) return;
    const m = txt.match(SENSORY_RE);
    if (m && !seenSensory.has(txt)) {
      seenSensory.add(txt);
      pushIssue(
        'review',
        'content',
        'sensory-instruction',
        `색·위치 등 감각 특성에 의존하는 지시문 의심("${m[0]}"): "${txt.slice(0, 70)}"`,
        el
      );
    }
  });

  // 6. Manual inspection inventory
  const media = [];
  document.querySelectorAll('video, iframe').forEach((el) => {
    if (!isVisuallyRendered(el)) return;
    if (el.tagName === 'VIDEO') {
      media.push({
        tag: 'video',
        src: el.currentSrc || el.getAttribute('src') || '',
        hasTrack: el.querySelectorAll('track[kind="captions"], track[kind="subtitles"]').length > 0,
        title: el.getAttribute('title') || '',
      });
    } else {
      const src = el.getAttribute('src') || '';
      if (/(youtube\.com|youtu\.be|vimeo\.com|tv\.naver|kakaotv)/i.test(src)) {
        media.push({
          tag: 'iframe',
          src,
          hasTrack: false,
          title: el.getAttribute('title') || '',
        });
      }
    }
  });

  const attachments = [];
  const seenAtt = new Set();
  document.querySelectorAll('a[href]').forEach((a) => {
    if (!isVisuallyRendered(a)) return;
    const href = a.getAttribute('href') || '';
    if (/\.(zip|pdf|hwp|hwpx)(\?|$)/i.test(href) && !seenAtt.has(href)) {
      seenAtt.add(href);
      attachments.push({ href: href.slice(0, 120), name: effectiveAccName(a).slice(0, 60) });
    }
  });

  return {
    issues,
    inventory: {
      media,
      attachments: attachments.slice(0, 50),
      images: [...invImagesMap.values()].slice(0, 80),
    },
  };
}

function toStandardIssues(rawIssues, { viewport = 'desktop', url = null, standard = 'kwcag22' } = {}) {
  return rawIssues.map((raw) => {
    const needsReviewOnly = isWcagOnlyStandard(standard) && isCertificationOnly(raw);
    const meta = RULE_META[raw.ruleId] || { kwcag: [], wcag: [] };
    return {
      auditor: 'kwcag-dom',
      ruleId: raw.ruleId,
      kwcag: meta.kwcag,
      wcag: meta.wcag,
      severity: raw.severity === 'fail' && !needsReviewOnly ? 'defect' : 'review',
      viewport,
      url,
      selector: raw.path || null,
      message: raw.message,
      evidence: {
        category: raw.category,
        region: raw.region,
        ...(raw.count != null ? { count: raw.count } : {}),
        ...(raw.name != null ? { name: raw.name } : {}),
        ...(raw.missingCount != null ? { missingCount: raw.missingCount } : {}),
      },
    };
  });
}

function summarizeRawIssues(issues = []) {
  const fail = issues.filter((i) => i.severity === 'fail').length;
  const review = issues.filter((i) => i.severity === 'review').length;
  const byCategory = {};
  for (const item of issues) {
    byCategory[item.category] = (byCategory[item.category] || 0) + 1;
  }
  return { total: issues.length, fail, review, byCategory };
}

const auditor = {
  id: 'kwcag-dom',
  order: 50,
  supportedViewports: ['desktop', 'mobile'],
  mutatesPage: false,
  dependsOn: [],
  async auditPage({ page, url, viewport, config }) {
    const rules = config?.rules || {};
    const evalOpts = {
      genericLinkNames: [...DEFAULT_GENERIC_LINK_NAMES, ...(rules.genericLinkNames || [])],
      stateContainerHints: [...DEFAULT_STATE_CONTAINER_HINTS, ...(rules.stateContainerHints || [])],
      ignoreSelectors: rules.kwcagDomIgnoreSelectors || [],
    };

    const collected = await page.evaluate(collectKwcagDomInPage, evalOpts);
    const issues = toStandardIssues(collected.issues, { viewport, url, standard: config?.standard });
    const counts = summarizeRawIssues(collected.issues);

    return {
      issues,
      data: {
        counts,
        inventory: collected.inventory,
      },
      meta: {
        counts,
        mediaCount: collected.inventory.media.length,
        attachmentCount: collected.inventory.attachments.length,
        inventory: collected.inventory,
      },
    };
  },
};

module.exports = {
  auditor,
  collectKwcagDomInPage,
  toStandardIssues,
  summarizeRawIssues,
  RULE_META,
};
