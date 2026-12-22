'use strict';

// Shared by the caption guide and the one-time sample in the HTML report.
const VISUALLY_HIDDEN_SAMPLE = Object.freeze({
  css: '.visually-hidden {\n  position: absolute;\n  width: 1px;\n  height: 1px;\n  padding: 0;\n  margin: -1px;\n  overflow: hidden;\n  clip: rect(0, 0, 0, 0);\n  white-space: nowrap;\n  border: 0;\n}',
  usage: '<a href="/notice/1">\n  <span class="visually-hidden">공지사항 </span>더보기\n</a>',
});

function cleanStr(val, fallback = '') {
  const s = String(val == null ? '' : val).replace(/\s+/g, ' ').trim();
  return s || fallback;
}

function safeTag(raw, fallback = 'div') {
  const m = String(raw || '').toLowerCase().match(/^[a-z][a-z0-9-]*$/);
  return m ? m[0] : fallback;
}

function safeAttr(raw, fallback = 'attribute') {
  const m = String(raw || '').toLowerCase().match(/^[a-z][a-z0-9:_-]*$/);
  return m ? m[0] : fallback;
}

function safeSelector(sel, fallback = '.target-element') {
  const s = cleanStr(sel);
  if (!s || /^line:\d+/i.test(s)) return fallback;
  return s.length > 80 ? fallback : s;
}

const KWCAG_FALLBACKS = Object.freeze({
  '1-1': {
    summary: '텍스트가 아닌 콘텐츠(이미지·아이콘·버튼 등)에는 동등한 목적의 대체 텍스트를 제공하세요.',
    before: '<img src="/img/banner.png">',
    after: '<img src="/img/banner.png" alt="[이미지 핵심 내용 설명]">',
    note: '장식용 이미지는 alt=""(빈 값)으로 지정해 보조기술이 불필요하게 읽지 않도록 합니다.',
  },
  '3-1': {
    summary: '데이터 표에는 제목(<caption>)과 머리글 셀(<th scope>)을 올바르게 제공하세요.',
    before: '<table>\n  <tr><td>구분</td><td>내용</td></tr>\n</table>',
    after: '<table>\n  <caption class="visually-hidden">[표 제목 및 주요 항목 안내]</caption>\n  <thead>\n    <tr><th scope="col">구분</th><th scope="col">내용</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>항목</td><td>값</td></tr>\n  </tbody>\n</table>',
    note: '캡션을 시각적으로 숨길 때는 display:none 대신 .visually-hidden 클래스를 사용하세요.',
  },
  '8-1': {
    summary: '텍스트와 배경 간 명도 대비를 일반 텍스트 4.5:1 이상(큰 텍스트·UI 구성요소 3:1 이상)으로 확보하세요.',
    before: '.text-muted { color: #999999; background: #ffffff; } /* 2.85:1 */',
    after: '.text-muted { color: #595959; background: #ffffff; } /* 7.0:1 */',
    note: '배경 이미지나 그라디언트 위 텍스트는 어두운 반투명 오버레이나 텍스트 외곽선/배경 박스를 함께 적용하면 안전합니다.',
  },
  '10-1': {
    summary: '모든 기능은 마우스 없이 키보드(Tab, Enter, Space, 방향키)만으로 조작할 수 있어야 합니다.',
    before: '<div onclick="openDetail()">상세 보기</div>',
    after: '<button type="button" onclick="openDetail()">상세 보기</button>',
    note: '네이티브 <button> 또는 <a href> 요소를 사용하면 키보드 초점과 Enter/Space 동작이 자동 지원됩니다.',
  },
  '11-2': {
    summary: '키보드 초점이 이동했을 때 시각적으로 명확히 구분되는 포커스링(배경 대비 3:1 이상)을 제공하세요.',
    before: 'a:focus, button:focus { outline: none; }',
    after: 'a:focus-visible, button:focus-visible {\n  outline: 3px solid #172638;\n  outline-offset: 2px;\n  box-shadow: 0 0 0 3px #ffffff;\n}',
    note: '어두운 outline과 흰색 box-shadow 이중 링을 함께 쓰면 밝은 배경과 어두운 배경 모두에서 3:1 이상 대비를 만족합니다.',
  },
  '12-1': {
    summary: '터치·클릭 조작 영역은 충분한 크기(PC 대각선 6mm≒22.68px, 모바일 24×24px 이상)를 확보하세요.',
    before: '.icon-btn { width: 16px; height: 16px; padding: 0; }',
    after: '.icon-btn {\n  min-width: 24px;\n  min-height: 24px;\n  padding: 4px;\n}',
    note: '아이콘 자체 크기를 키우기 어렵다면 버튼의 padding을 넓혀 클릭 영역을 확보하세요.',
  },
  '17-2': {
    summary: '페이지 최상단에 본문으로 바로 이동하는 건너뛰기 링크를 제공하고 대상 영역에 정확히 연결하세요.',
    before: '<a href="#missing">본문 바로가기</a>',
    after: '<a class="skip-link" href="#content">본문 바로가기</a>\n...\n<main id="content" tabindex="-1">...</main>',
    note: '반응형(모바일) 폭에서 숨겨지는 대상(#gnb 등)의 건너뛰기 링크는 해당 폭에서 함께 숨기거나 모바일 메뉴 버튼으로 연결하세요.',
  },
  '18-1': {
    summary: '문서 제목 구조(h1~h6)는 단계를 건너뛰지 않고 논리적 계층으로 구성하세요.',
    before: '<h1>서비스 안내</h1>\n<h3>세부 절차</h3>',
    after: '<h1>서비스 안내</h1>\n<h2>세부 절차</h2>',
    note: '시각적 글자 크기는 태그 단계가 아닌 CSS 클래스로 조절하세요.',
  },
  '18-2': {
    summary: '각 페이지의 핵심 용도를 구분할 수 있도록 고유하고 명확한 <title>을 제공하세요.',
    before: '<title>사이트명</title>',
    after: '<title>[현재 페이지명] | 사이트명</title>',
    note: '목록·상세·등록·수정 화면은 상태가 드러나도록 제목을 구분하세요.',
  },
  '19-1': {
    summary: '링크나 버튼의 이름만으로 목적지와 동작을 이해할 수 있도록 구체적인 텍스트를 제공하세요.',
    before: '<a href="/notice/1">더보기</a>',
    after: '<a href="/notice/1"><span class="visually-hidden">공지사항 </span>더보기</a>',
    note: '주변 문맥 없이 링크 목록만 읽는 스크린리더 사용자를 위해 .visually-hidden 또는 aria-label로 대상을 보충하세요.',
  },
  '29-1': {
    summary: '모든 입력 서식에 <label for="id"> 또는 aria-label/title로 명확한 레이블을 연결하세요.',
    before: '<input type="text" placeholder="검색어 입력">',
    after: '<label for="search-keyword" class="visually-hidden">검색어</label>\n<input id="search-keyword" type="text" placeholder="검색어 입력">',
    note: 'placeholder는 값을 입력하면 사라지므로 단독 레이블로 사용할 수 없습니다.',
  },
  '32-1': {
    summary: 'HTML5 표준 문법(태그 열고 닫음, 요소 중첩, 속성 중복, 고유 ID)을 준수하세요.',
    before: '<label for="opt1"><div>항목 1</div></label>',
    after: '<label for="opt1"><span>항목 1</span></label>',
    note: '마크업 오류가 있으면 브라우저와 보조기술의 DOM 해석이 달라질 수 있습니다.',
  },
  '33-1': {
    summary: 'ARIA role·상태·속성은 명세에 맞게 올바른 요소와 유효한 값으로 선언하세요.',
    before: '<div role="tab" aria-selected="yes">탭 1</div>',
    after: '<button type="button" role="tab" aria-selected="true">탭 1</button>',
    note: '가능하면 ARIA로 흉내 내기보다 네이티브 HTML 요소(<button>, <a href>, <input>)를 우선 사용하세요.',
  },
});

function buildMarkupNestingGuide(issue) {
  const raw = String(issue.evidence?.rawMessage || '');
  const childParent = raw.match(/Element\s+[“"']([^”"']+)[”"']\s+not allowed as child of element\s+[“"']([^”"']+)[”"']/i)
    || raw.match(/The element\s+[“"']([^”"']+)[”"']\s+must not appear as a descendant of the\s+[“"']([^”"']+)[”"']\s+element/i);

  const child = safeTag(childParent?.[1], 'div');
  const parent = safeTag(childParent?.[2], 'label');

  if (parent === 'label' && child === 'div') {
    return {
      summary: '<label> 요소는 인라인(Phrasing) 요소만 자식으로 허용합니다. 내부 <div>를 <span>으로 변경하세요.',
      before: '<label for="item1" class="d-flex">\n  <div class="icon"></div>\n  <div>항목 텍스트</div>\n</label>',
      after: '<label for="item1" class="d-flex">\n  <span class="icon"></span>\n  <span>항목 텍스트</span>\n</label>',
      note: 'd-flex 등 기존 CSS 클래스를 유지하면 <span>으로 바꿔도 화면 레이아웃이 그대로 유지됩니다.',
    };
  }

  if ((parent === 'a' || parent === 'button') && (child === 'a' || child === 'button' || child === 'input')) {
    return {
      summary: `<${parent}> 내부에 대화형 요소(<${child}>)를 중첩할 수 없습니다. 두 요소를 형제 구조로 분리하세요.`,
      before: `<${parent}>카드 내용 <${child}>버튼</${child}></${parent}>`,
      after: `<div class="card-item">\n  <${parent}>카드 내용</${parent}>\n  <${child}>버튼</${child}>\n</div>`,
      note: '중첩된 대화형 요소는 클릭 이벤트 충돌과 스크린리더 초점 누락을 유발합니다.',
    };
  }

  return {
    summary: `<${parent}> 요소 내부에 <${child}> 요소를 중첩할 수 없습니다. HTML5 콘텐츠 모델에 맞는 태그로 교체하거나 바깥으로 분리하세요.`,
    before: `<${parent}>\n  <${child}>내용</${child}>\n</${parent}>`,
    after: child === 'div' || child === 'p'
      ? `<${parent}>\n  <span>내용</span>\n</${parent}>`
      : `<${parent}>내용</${parent}>\n<${child}>별도 영역</${child}>`,
    note: '필요한 시각적 배치는 블록 태그 대신 CSS display 속성으로 지정하세요.',
  };
}

function buildMarkupObsoleteGuide(issue) {
  const raw = String(issue.evidence?.rawMessage || '');
  const attrElem = raw.match(/The\s+[“"']([^”"']+)[”"']\s+attribute on the\s+[“"']([^”"']+)[”"']\s+element is obsolete/i);
  const attr = safeAttr(attrElem?.[1], '');
  const elem = safeTag(attrElem?.[2], '');

  if (elem === 'iframe' && attr === 'frameborder') {
    return {
      summary: '<iframe>의 frameborder 속성은 HTML5에서 폐지되었습니다. CSS border: 0으로 대체하세요.',
      before: '<iframe src="calculator.html" frameborder="0" title="계산기"></iframe>',
      after: '<iframe src="calculator.html" style="border: 0;" title="계산기"></iframe>',
      note: '공통 CSS에 iframe { border: 0; }를 선언하면 frameborder 속성을 일괄 제거할 수 있습니다.',
    };
  }

  if (elem === 'col' && attr === 'width') {
    return {
      summary: '<col>의 width 속성은 HTML5에서 폐지되었습니다. CSS style="width: ...;" 또는 클래스로 지정하세요.',
      before: '<colgroup>\n  <col width="120">\n  <col width="*">\n</colgroup>',
      after: '<colgroup>\n  <col style="width: 120px;">\n  <col>\n</colgroup>',
      note: '나머지 폭을 자동으로 채우는 열은 width 속성을 생략하면 됩니다.',
    };
  }

  if (elem && attr) {
    return {
      summary: `<${elem}> 요소의 폐지된 "${attr}" 속성을 제거하고 CSS로 표현하세요.`,
      before: `<${elem} ${attr}="...">...</${elem}>`,
      after: `<${elem} class="styled-${elem}">...</${elem}>\n/* CSS에서 스타일 정의 */`,
      note: '표현용 HTML 속성(align, border, cellpadding, cellspacing, width 등)은 모두 CSS로 대체하는 것이 표준입니다.',
    };
  }

  return {
    summary: 'HTML5에서 폐지된 태그 또는 속성을 제거하고 최신 표준 태그와 CSS로 대체하세요.',
    before: '<table border="0" cellpadding="0" cellspacing="0">',
    after: '<table class="data-table">\n/* CSS: .data-table { border-collapse: collapse; } */',
    note: '폐지된 표현 속성을 제거하면 마크업 검증 경고와 유지보수 비용이 함께 줄어듭니다.',
  };
}

function buildMarkupOtherGuide(issue) {
  const raw = String(issue.evidence?.rawMessage || '');
  let match;

  if ((match = raw.match(/^CSS:\s*[“"']([^”"']+)[”"']:\s*only\s+[“"']0[”"']\s+can be a\s+[“"']unit[”"']/i))) {
    const prop = safeAttr(match[1], 'right');
    return {
      summary: `CSS "${prop}" 속성 값에 단위(px, %, rem 등)가 빠졌습니다. 0 이외의 숫자에는 반드시 단위를 붙이세요.`,
      before: `.selector {\n  ${prop}: 12;\n}`,
      after: `.selector {\n  ${prop}: 12px;\n}`,
      note: '단위가 빠진 CSS 선언은 브라우저에서 무시되어 의도한 레이아웃이 깨질 수 있습니다.',
    };
  }

  if (/style.*element in.*body/i.test(raw)) {
    return {
      summary: '<body> 안에 선언된 <style> 태그는 HTML 표준에 어긋납니다. <head> 또는 외부 CSS 파일로 이동하세요.',
      before: '<body>\n  <style>.popup { width: 400px; }</style>\n  <div class="popup">...</div>\n</body>',
      after: '<head>\n  <link rel="stylesheet" href="/css/popup.css">\n</head>',
      note: '공통 팝업·위젯 스타일은 별도 CSS 파일로 분리해 <head>에서 로드하는 것이 안전합니다.',
    };
  }

  if ((match = raw.match(/^[“"']([^”"']+)[”"']\s+start tag in table body/i))) {
    const cell = safeTag(match[1], 'td');
    return {
      summary: `<tbody> 안에는 반드시 <tr> 행으로 감싼 뒤 <${cell}> 셀을 선언해야 합니다.`,
      before: `<tbody>\n  <${cell}>내용</${cell}>\n</tbody>`,
      after: `<tbody>\n  <tr>\n    <${cell}>내용</${cell}>\n  </tr>\n</tbody>`,
      note: '<tr>이 누락되면 브라우저마다 표 셀을 복구하는 방식이 달라져 보조기술의 행·열 인식이 깨질 수 있습니다.',
    };
  }

  return {
    summary: 'W3C HTML 문법 검증에서 오류가 감지되었습니다. 해당 라인의 태그 구조와 속성 문법을 확인해 수정하세요.',
    before: '<!-- 속성 값·태그 구조 오류 위치 확인 -->',
    after: '<!-- HTML5 표준에 맞게 속성 값과 태그 계층 정리 -->',
    note: '선택자에 표시된 line:column 위치를 HTML 원문 또는 렌더링 DOM에서 확인하세요.',
  };
}

const RULE_BUILDERS = {
  // === markup ===
  'markup-unclosed': (issue) => {
    const raw = String(issue.evidence?.rawMessage || '');
    const m = raw.match(/[“"']([^”"']+)[”"']/);
    const tag = safeTag(m?.[1], 'div');
    return {
      summary: `<${tag}> 시작 태그와 종료 태그(</${tag}>)의 쌍이 맞지 않습니다. 누락된 닫힘 태그를 추가하거나 여분의 종료 태그를 제거하세요.`,
      before: `<${tag} class="box">\n  <p>내용</p>\n<!-- </${tag}> 누락 또는 여분의 </${tag}> 존재 -->`,
      after: `<${tag} class="box">\n  <p>내용</p>\n</${tag}>`,
      note: 'JSP/템플릿 include 경계에서 조건문(c:if/v-if) 안팎으로 태그가 어긋나는 경우가 가장 흔합니다.',
    };
  },
  'markup-nesting': buildMarkupNestingGuide,
  'markup-duplicate-attr': (issue) => {
    const raw = String(issue.evidence?.rawMessage || '');
    const m = raw.match(/[“"']([^”"']+)[”"']/);
    const attr = safeAttr(m?.[1], 'class');
    return {
      summary: `동일 요소에 "${attr}" 속성이 2회 이상 선언되었습니다. 하나의 속성으로 합치세요.`,
      before: `<div ${attr}="box" ${attr}="active">...</div>`,
      after: `<div ${attr}="box active">...</div>`,
      note: '속성이 중복되면 브라우저는 첫 번째 값만 적용하고 뒤의 값을 무시합니다.',
    };
  },
  'markup-duplicate-id': (issue) => {
    const raw = String(issue.evidence?.rawMessage || '');
    const m = raw.match(/[“"']([^”"']+)[”"']/);
    const id = cleanStr(m?.[1], 'item-id');
    return {
      summary: `문서 내 중복된 id="${id}"를 고유한 값으로 변경하거나 공통 스타일 용도라면 class로 교체하세요.`,
      before: `<div id="${id}">첫 번째</div>\n<div id="${id}">두 번째</div>`,
      after: `<div id="${id}-1" class="${id}">첫 번째</div>\n<div id="${id}-2" class="${id}">두 번째</div>`,
      note: '중복 ID는 <label for>, aria-labelledby, 건너뛰기 링크(#id)가 잘못된 요소를 가리키게 만듭니다.',
    };
  },
  'markup-runtime-duplicate-id': (issue) => {
    const id = cleanStr(issue.evidence?.id, 'dynamic-id');
    return {
      summary: `스크립트/컴포넌트 렌더링 중 id="${id}"가 중복 생성되었습니다. 목록 인덱스나 고유 키를 접미사로 붙이세요.`,
      before: `<!-- 반복 컴포넌트 내부 고정 ID -->\n<input id="${id}" type="checkbox">`,
      after: `<!-- 고유 키 조합 (예: Vue/React/JSTL index 활용) -->\n<input id="${id}-1" type="checkbox">\n<label for="${id}-1">항목 1</label>`,
      note: '동일 컴포넌트를 한 페이지에 여러 번 마운트할 때 고정 ID를 쓰지 않도록 주의하세요.',
    };
  },
  'markup-obsolete': buildMarkupObsoleteGuide,
  'markup-other-error': buildMarkupOtherGuide,
  'markup-control-char': () => ({
    summary: 'HTML 원문에 비인쇄 제어문자(복사·붙여넣기 잔여 문자 등)가 포함되어 있습니다. 해당 문자를 삭제하세요.',
    before: '<p>안내 문구\u0007입니다.</p>',
    after: '<p>안내 문구입니다.</p>',
    note: '문서 편집기(HWP/Word)에서 복사한 텍스트를 저장할 때 제어문자가 유입되는 경우가 많습니다.',
  }),

  // === heading-title ===
  'no-h1': () => ({
    summary: '문서의 주제를 대표하는 <h1> 헤딩을 1개 제공하세요.',
    before: '<main>\n  <div class="page-title">공지사항</div>\n</main>',
    after: '<main>\n  <h1 class="page-title">공지사항</h1>\n</main>',
    note: '디자인상 제목을 숨겨야 하는 메인/인트로 화면이라면 <h1 class="visually-hidden">사이트명 - 핵심 주제</h1>를 제공하세요.',
  }),
  'multiple-h1': () => ({
    summary: '페이지당 최상위 <h1>은 1개만 두고, 나머지 대제목은 <h2> 이하로 조정하세요.',
    before: '<h1>사이트 로고</h1>\n<main>\n  <h1>공지사항</h1>\n</main>',
    after: '<a class="site-logo" href="/">사이트 로고</a>\n<main>\n  <h1>공지사항</h1>\n</main>',
    note: '헤더 로고를 <h1> 대신 <a>로 두고 본문 주 제목에 <h1>을 부여하는 구조가 가장 명확합니다.',
  }),
  'before-first-h1': () => ({
    summary: '<h1> 이전에 <h2>~<h6> 헤딩이 등장하지 않도록 문서 헤딩 계층을 <h1>부터 시작하세요.',
    before: '<aside><h2>메뉴</h2></aside>\n<main><h1>본문 제목</h1></main>',
    after: '<main><h1>본문 제목</h1></main>\n<!-- 또는 사이드 제목을 <p class="aside-title">로 변경 -->',
    note: '스크린리더 사용자가 헤딩 탐색 시 본문 주제(h1)를 먼저 인지할 수 있어야 합니다.',
  }),
  'heading-level-skip': () => ({
    summary: '헤딩 단계(예: h1 → h3)를 건너뛰지 말고 순차적으로(h1 → h2 → h3) 구성하세요.',
    before: '<h1>시험 안내</h1>\n<h3>응시 자격</h3>',
    after: '<h1>시험 안내</h1>\n<h2 class="title-sm">응시 자격</h2>',
    note: '글자 크기를 작게 보이게 하려면 태그 단계를 건너뛰지 말고 CSS 클래스를 적용하세요.',
  }),
  'empty-heading': () => ({
    summary: '빈 헤딩 태그를 삭제하거나 의미 있는 제목 텍스트(또는 이미지 alt)를 넣으세요.',
    before: '<h2></h2>',
    after: '<h2>공지사항</h2>',
    note: '배경 이미지로 제목을 표현한 경우 <span class="visually-hidden">제목</span>을 내부에 제공하세요.',
  }),
  'empty-title': () => ({
    summary: '<head> 내부에 현재 페이지의 용도를 설명하는 비어 있지 않은 <title>을 선언하세요.',
    before: '<title></title>',
    after: '<title>[페이지명] | [사이트명]</title>',
    note: 'SPA에서는 라우트 전환 시 document.title을 각 화면 이름으로 갱신해야 합니다.',
  }),
  'duplicate-title': () => ({
    summary: '서로 다른 페이지가 동일한 <title>을 공유하고 있습니다. 각 페이지의 고유 목적을 앞쪽에 표기하세요.',
    before: '<!-- 인트로와 메인 모두 동일 -->\n<title>기관명</title>',
    after: '<!-- 인트로 -->\n<title>사이트 선택 | 기관명</title>\n<!-- 메인 -->\n<title>대표 홈페이지 | 기관명</title>',
    note: '가장 구체적인 페이지명을 앞쪽에 두면 브라우저 탭과 스크린리더에서 즉시 구분됩니다.',
  }),
  'title-missing-modify': () => ({
    summary: '수정 화면의 <title>에 "수정" 상태를 명시해 등록/조회 화면과 구분하세요.',
    before: '<title>게시글 | 사이트명</title>',
    after: '<title>게시글 수정 | 사이트명</title>',
    note: '목록·상세·작성·수정 화면의 <title>이 서로 구분되어야 합니다.',
  }),
  'title-detail-check': () => ({
    summary: '상세 화면 <title>에 글 제목이나 "상세" 구분을 포함해 목록 화면과 구별되도록 하세요.',
    before: '<title>공지사항 | 사이트명</title>',
    after: '<title>[게시글 제목] - 공지사항 상세 | 사이트명</title>',
    note: '게시글 제목이 길면 앞부분 30~40자 정도로 요약해 포함하세요.',
  }),
  'title-write-check': () => ({
    summary: '작성/등록 화면 <title>에 "작성" 또는 "등록"을 명시하세요.',
    before: '<title>문의하기 | 사이트명</title>',
    after: '<title>문의글 작성 | 사이트명</title>',
    note: '목록 화면과 동일한 제목을 쓰지 않도록 분리하세요.',
  }),
  'title-step-check': () => ({
    summary: '단계별 진행 화면의 <title>에 현재 단계명(예: 1단계 약관동의)을 포함하세요.',
    before: '<title>원서접수 | 사이트명</title>',
    after: '<title>1단계 약관동의 - 원서접수 | 사이트명</title>',
    note: '단계 이동 시마다 제목이 갱신되어야 현재 진행 위치를 파악할 수 있습니다.',
  }),
  'title-h1-mismatch': () => ({
    summary: '문서 <title>과 본문 <h1> 주제가 일치하도록 핵심 메뉴명을 맞춰 주세요.',
    before: '<title>메인 | 사이트명</title>\n<h1>자격증 발급 신청</h1>',
    after: '<title>자격증 발급 신청 | 사이트명</title>\n<h1>자격증 발급 신청</h1>',
    note: '<title>의 앞부분 키워드가 본문 <h1>과 일치하면 일관된 탐색 경험을 제공합니다.',
  }),

  // === target-size ===
  'desktop-target-diagonal': (issue) => {
    const sel = safeSelector(issue.selector, '.target-btn');
    const w = issue.evidence?.width ?? '?';
    const h = issue.evidence?.height ?? '?';
    return {
      summary: `PC 조작 영역(${w}×${h}px)이 대각선 6mm(22.68px) 기준에 미달합니다. 최소 17×17px 이상(권장 24×24px)으로 넓히세요.`,
      before: `${sel} {\n  width: ${typeof w === 'number' ? `${w}px` : '14px'};\n  height: ${typeof h === 'number' ? `${h}px` : '14px'};\n  padding: 0;\n}`,
      after: `${sel} {\n  min-width: 24px;\n  min-height: 24px;\n  padding: 4px;\n  box-sizing: border-box;\n}`,
      note: '체크박스·라디오는 연결된 <label>의 클릭 영역을 넓혀도 기준을 충족할 수 있습니다.',
    };
  },
  'mobile-target-size': (issue) => {
    const sel = safeSelector(issue.selector, '.target-btn');
    const w = issue.evidence?.width ?? '?';
    const h = issue.evidence?.height ?? '?';
    return {
      summary: `모바일 조작 영역(${w}×${h}px)이 최소 24×24px(권장 44×44px) 미만입니다. 버튼 크기 또는 padding을 넓히세요.`,
      before: `${sel} {\n  width: ${typeof w === 'number' ? `${w}px` : '18px'};\n  height: ${typeof h === 'number' ? `${h}px` : '18px'};\n}`,
      after: `${sel} {\n  min-width: 24px;\n  min-height: 24px;\n  padding: 6px;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n}`,
      note: '인접한 버튼 간 간격도 함께 확보하면 모바일 오조작을 줄일 수 있습니다.',
    };
  },
  'wcag-target-size-aa': (issue) => {
    const sel = safeSelector(issue.selector, '.target-btn');
    const w = issue.evidence?.width ?? '?';
    const h = issue.evidence?.height ?? '?';
    const dist = issue.evidence?.nearestCenter;
    return {
      summary: `WCAG 2.5.8 최소 조작영역(24×24px) 및 인접 간격${dist ? `(${dist}px < 24px)` : ''} 기준을 충족하지 못했습니다(${w}×${h}px). 요소 크기를 24×24px 이상으로 키우거나 인접 요소와의 간격을 넓히세요.`,
      before: `${sel} {\n  width: ${typeof w === 'number' ? `${w}px` : '20px'};\n  height: ${typeof h === 'number' ? `${h}px` : '20px'};\n}`,
      after: `${sel} {\n  min-width: 24px;\n  min-height: 24px;\n  margin: 4px;\n}`,
      note: '24×24px 이상 크기를 확보하거나, 중심 기준 24px 원이 인접 컨트롤과 겹치지 않도록 간격을 띄우면 WCAG 2.5.8을 충족합니다.',
    };
  },
  'external-target-size': () => ({
    summary: '외부 위젯/임베드 영역의 조작 크기가 기준에 미달합니다. 위젯 설정 또는 래퍼 크기를 조정할 수 있는지 확인하세요.',
    before: '<!-- 외부 위젯 기본 소형 버튼 -->',
    after: '/* 위젯 옵션 또는 허용된 CSS 오버라이드로 최소 24×24px 확보 */\n.widget-btn { min-width: 24px; min-height: 24px; }',
    note: '외부 서비스 정책상 수정이 불가한 경우 심사 시 예외 사유로 문서화해 두세요.',
  }),
  'target-size-note': () => ({
    summary: '숨김 입력 요소의 커스텀 레이블/가상요소 크기를 실제 클릭 가능한 영역 기준으로 확인하세요.',
    before: 'input[type="checkbox"] { opacity: 0; width: 1px; height: 1px; }',
    after: 'label.custom-check {\n  display: inline-flex;\n  align-items: center;\n  min-height: 24px;\n  padding: 4px 6px;\n}',
    note: '실제 사용자가 클릭·터치하는 <label> 영역이 24×24px 이상이면 정상입니다.',
  }),

  // === kwcag-dom ===
  'table-missing-caption': () => ({
    summary: '데이터 표의 첫 번째 자식으로 표의 제목과 주요 열 구성을 설명하는 <caption>을 추가하세요.',
    before: '<table>\n  <thead><tr><th scope="col">구분</th><th scope="col">일정</th></tr></thead>\n</table>',
    after: '<table>\n  <caption class="visually-hidden">시험 일정표 - 구분, 일정 정보</caption>\n  <thead><tr><th scope="col">구분</th><th scope="col">일정</th></tr></thead>\n</table>',
    note: '표 제목을 화면에 노출하지 않을 때는 .visually-hidden 클래스를 사용해 보조기술에만 제공하세요.',
  }),
  'table-hidden-caption': () => ({
    summary: '<caption>에 display:none이나 visibility:hidden을 쓰면 스크린리더가 읽지 못합니다. .visually-hidden 기법으로 교체하세요.',
    before: 'table caption { display: none; }',
    after: VISUALLY_HIDDEN_SAMPLE.css,
    note: '<caption class="visually-hidden">표 제목</caption> 형태로 적용하면 시각적으로 숨기면서 보조기술에는 정상 노출됩니다. 프로젝트에 같은 역할의 클래스(.sr-only, .blind 등)가 이미 있다면 그것을 사용하세요.',
  }),
  'table-empty-caption': () => ({
    summary: '비어 있는 <caption> 안에 표의 제목과 구성 항목을 구체적으로 작성하세요.',
    before: '<caption></caption>',
    after: '<caption>응시자 정보 - 응시번호, 성명, 시험장</caption>',
    note: '단순히 "표"나 "목록" 대신 어떤 데이터를 담은 표인지 명확히 적어야 합니다.',
  }),
  'table-caption-generic': () => ({
    summary: '포괄적 문구("정보 제공" 등) 대신 표의 주제와 주요 열 항목이 드러나도록 <caption>을 구체화하세요.',
    before: '<caption>안내 정보 제공</caption>',
    after: '<caption>자격시험 접수 일정 - 시험명, 접수기간, 합격자 발표일</caption>',
    note: '스크린리더 사용자가 표 내용을 훑기 전에 구조를 파악할 수 있도록 핵심 열 이름을 함께 적으세요.',
  }),
  'table-th-no-scope': () => ({
    summary: '제목 셀(<th>)에 행/열 방향을 명시하는 scope="col" 또는 scope="row" 속성을 추가하세요.',
    before: '<tr>\n  <th>시험명</th>\n  <th>접수기간</th>\n</tr>',
    after: '<tr>\n  <th scope="col">시험명</th>\n  <th scope="col">접수기간</th>\n</tr>',
    note: '병합된 다단 표의 경우 headers/id 속성이나 scope="colgroup"/"rowgroup"을 사용하세요.',
  }),
  'table-layout-no-role': () => ({
    summary: '배치(레이아웃) 목적의 표라면 role="presentation"을 지정하고, 데이터 표라면 <caption>과 <th scope>를 추가하세요.',
    before: '<table>\n  <tr><td>좌측 배치</td><td>우측 배치</td></tr>\n</table>',
    after: '<table role="presentation">\n  <tr><td>좌측 배치</td><td>우측 배치</td></tr>\n</table>',
    note: '가급적 레이아웃 표는 CSS Flex/Grid로 대체하는 것이 가장 좋습니다.',
  }),
  'table-complex-headers': () => ({
    summary: '다단/병합 머리글이 있는 복잡한 표는 각 데이터 셀(<td>)이 어느 제목 셀(<th>)에 속하는지 id/headers 또는 colgroup으로 연결하세요.',
    before: '<thead>\n  <tr><th rowspan="2">구분</th><th colspan="2">일정</th></tr>\n  <tr><th>시작</th><th>종료</th></tr>\n</thead>',
    after: '<thead>\n  <tr><th id="h-cat" rowspan="2" scope="col">구분</th><th id="h-sched" colspan="2" scope="colgroup">일정</th></tr>\n  <tr><th id="h-start" scope="col">시작</th><th id="h-end" scope="col">종료</th></tr>\n</thead>\n<tbody>\n  <tr><td headers="h-cat">1차</td><td headers="h-sched h-start">03-01</td><td headers="h-sched h-end">03-10</td></tr>\n</tbody>',
    note: '단순한 2단 열 병합은 scope="colgroup"만으로도 대부분 명확히 전달됩니다.',
  }),
  'state-tab-missing': () => ({
    summary: '활성 탭에 aria-selected="true"(또는 선택 상태 텍스트)를 제공해 현재 선택된 탭을 보조기술에 알리세요.',
    before: '<button type="button" role="tab" class="active">공지사항</button>',
    after: '<button type="button" role="tab" class="active" aria-selected="true">공지사항</button>',
    note: '비활성 탭에는 aria-selected="false"를 지정하고, 탭 전환 시 함께 갱신하세요.',
  }),
  'state-active-missing': () => ({
    summary: '색상·클래스(.active/.on)로만 구분된 현재 단계/활성 항목에 aria-current 또는 상태 텍스트를 추가하세요.',
    before: '<li class="step active">1. 약관동의</li>',
    after: '<li class="step active" aria-current="step">1. 약관동의 <span class="visually-hidden">(현재 단계)</span></li>',
    note: '현재 페이지 링크에는 aria-current="page", 진행 단계에는 aria-current="step"을 사용합니다.',
  }),
  'slider-aria-live': () => ({
    summary: '자동 전환되지 않는 슬라이드라면 aria-live="polite"를 유지해도 됩니다. 자동 전환된다면 aria-live 속성을 제거하거나 aria-live="off"로 변경하세요.',
    before: '<div class="swiper-wrapper" aria-live="polite">...</div>',
    after: '<div class="swiper-wrapper" aria-live="off">...</div>',
    note: '자동 슬라이드에 aria-live가 켜져 있으면 사용자가 다른 영역을 읽는 도중 계속 방해를 받습니다.',
  }),
  'duplicate-ambiguous-link': (issue) => {
    const name = cleanStr(issue.evidence?.name, '더보기');
    return {
      summary: `"${name}" 링크가 서로 다른 대상에 반복 사용되었습니다. 같은 문단·목록 항목·표 머리글 등 주변 문맥으로 목적을 알 수 있는지 확인하고, 알 수 없다면 링크 자체에 대상을 구분할 수 있는 숨김 텍스트(.visually-hidden)나 aria-label을 추가하세요.`,
      before: `<a href="/a">${name}</a>\n<a href="/b">${name}</a>`,
      after: `<a href="/a"><span class="visually-hidden">[대상 A] </span>${name}</a>\n<a href="/b"><span class="visually-hidden">[대상 B] </span>${name}</a>`,
      note: 'title 속성은 모바일 및 일부 스크린리더에서 읽히지 않을 수 있으므로 .visually-hidden 또는 aria-label 사용을 권장합니다.',
    };
  },
  'missing-new-window-notice': () => ({
    summary: '새 창(target="_blank" 등)으로 열리는 링크에 "새 창 열림" 안내를 보조기술이 읽을 수 있게 제공하세요.',
    before: '<a href="https://example.org" target="_blank" rel="noopener noreferrer">관련 사이트</a>',
    after: '<a href="https://example.org" target="_blank" rel="noopener noreferrer" title="새 창 열림">\n  관련 사이트<span class="visually-hidden"> (새 창 열림)</span>\n</a>',
    note: '시각적 아이콘이 있다면 아이콘과 함께 .visually-hidden 텍스트를 넣으면 가장 확실합니다.',
  }),
  'new-window-notice-hidden-by-css': () => ({
    summary: '새 창 안내 텍스트가 display:none 등으로 숨겨져 보조기술에 전달되지 않습니다. .visually-hidden 스타일로 변경하세요.',
    before: '<a href="https://example.org" target="_blank">외부 안내 <span style="display:none">새 창</span></a>',
    after: '<a href="https://example.org" target="_blank" rel="noopener noreferrer">외부 안내 <span class="visually-hidden">(새 창 열림)</span></a>',
    note: 'display:none과 visibility:hidden은 스크린리더에서도 완전히 무시됩니다.',
  }),
  'close-btn-popup-prefix': () => ({
    summary: '닫기 버튼 이름의 중복/불필요한 접두어를 간결하게 정리하세요.',
    before: '<button type="button">팝업 닫기</button>',
    after: '<button type="button">[공지 안내] 닫기</button>',
    note: '대화상자(role="dialog") 내부라면 "닫기" 또는 "[모달 제목] 닫기" 형태가 자연스럽습니다.',
  }),
  'broken-label-for': () => ({
    summary: '<label for="...">가 가리키는 id가 DOM에 존재하지 않습니다. 대상 입력 요소의 id와 정확히 일치시키세요.',
    before: '<label for="user_name">성명</label>\n<input id="userName" type="text">',
    after: '<label for="userName">성명</label>\n<input id="userName" type="text">',
    note: 'for와 id가 일치해야 레이블 클릭 시 입력칸에 초점이 이동하고 스크린리더가 이름을 읽어줍니다.',
  }),
  'hidden-input-exposed-to-at': () => ({
    summary: '화면에 표시되지 않는(0×0) 입력 서식이 보조기술에 노출되어 있습니다. 미사용 요소라면 type="hidden" 또는 display:none을 적용하세요.',
    before: '<input type="text" style="width:0; height:0; border:0;">',
    after: '<input type="hidden" name="token" value="...">',
    note: '커스텀 체크박스/라디오라면 보이는 <label>과 연결하고 포커스 표시를 제공하세요.',
  }),
  'placeholder-only-label': () => ({
    summary: 'placeholder만 있고 레이블이 없습니다. <label for="id"> 또는 aria-label/title을 추가하세요.',
    before: '<input id="keyword" type="text" placeholder="검색어를 입력하세요">',
    after: '<label for="keyword" class="visually-hidden">검색어</label>\n<input id="keyword" type="text" placeholder="검색어를 입력하세요">',
    note: 'placeholder는 입력을 시작하면 사라지므로 레이블 대체 수단이 될 수 없습니다.',
  }),
  'label-in-name-mismatch': () => ({
    summary: '화면에 보이는 레이블 텍스트가 aria-label에 그대로 포함되도록 일치시키세요 (WCAG 2.5.3 / KWCAG 23-1).',
    before: '<label for="q">검색</label>\n<input id="q" aria-label="키워드 입력">',
    after: '<label for="q">검색</label>\n<input id="q" aria-label="검색 키워드 입력">',
    note: '음성 입력 사용자가 화면에 보이는 텍스트로 명령할 수 있도록 보이는 문구를 그대로 포함해야 합니다.',
  }),
  'readonly-date-input': () => ({
    summary: '달력을 키보드로 조작할 수 있는지 확인하고, 조작할 수 없다면 날짜 입력칸의 readonly를 제거해 키보드로 직접 입력할 수 있게 하고, 입력 형식(예: YYYY-MM-DD)을 안내하세요.',
    before: '<input id="birth" type="text" readonly class="hasDatepicker">',
    after: '<label for="birth">생년월일 (예: 1990-01-01)</label>\n<input id="birth" type="text" placeholder="YYYY-MM-DD">',
    note: '달력 팝업 버튼은 보조 수단으로 유지하되 직접 키보드 입력을 막지 않아야 합니다.',
  }),
  'select-onchange-jump': () => ({
    summary: '<select> 값 변경 즉시 이동·제출되지 않도록 하고 별도의 "이동/적용" 버튼을 두세요.',
    before: '<select onchange="location.href=this.value">...</select>',
    after: '<select id="site-select" title="관련 사이트 선택">...</select>\n<button type="button" onclick="goSelectedSite()">이동</button>',
    note: '키보드 방향키로 옵션을 탐색하다 의도치 않게 페이지가 이동하는 문제를 방지합니다.',
  }),
  'vague-split-input-label': () => ({
    summary: '분할 입력칸의 레이블에 "앞자리/뒷자리"만 쓰지 말고 항목명(예: 휴대전화 앞자리)을 함께 제공하세요.',
    before: '<input type="text" title="앞자리"> - <input type="text" title="뒷자리">',
    after: '<input type="text" title="휴대전화 국번"> - <input type="text" title="휴대전화 뒷자리">',
    note: '항목명이 포함되어야 스크린리더로 입력칸만 탐색할 때도 무슨 번호인지 알 수 있습니다.',
  }),
  'duplicate-row-input-label': () => ({
    summary: '같은 행 안의 여러 입력 서식이 동일한 이름을 공유합니다. 각 칸의 역할을 구분해 title/aria-label을 부여하세요.',
    before: '<input type="text" title="기간"> ~ <input type="text" title="기간">',
    after: '<input type="text" title="조회 시작일"> ~ <input type="text" title="조회 종료일">',
    note: '시작/종료, 최소/최대처럼 각 입력칸의 목적이 구별되어야 합니다.',
  }),
  'alt-meaningless': () => ({
    summary: '파일명이나 "이미지", "로고" 같은 종류 대신 이미지가 전달하는 내용을 alt에 작성하세요.',
    before: '<img src="/img/notice_01.jpg" alt="notice_01.jpg">',
    after: '<img src="/img/notice_01.jpg" alt="2026년도 시험 일정 안내">',
    note: '장식용 이미지는 alt=""로 비워 두는 것이 올바릅니다.',
  }),
  'alt-redundant-word': () => ({
    summary: '스크린리더가 이미지·버튼임을 이미 알려 주므로 alt 끝의 "이미지, 버튼, 로고, 아이콘, 섬네일" 등을 빼고 대상 이름만 남기세요.',
    before: '<img src="/img/logo.png" alt="한빛도서관 로고 이미지">',
    after: '<img src="/img/logo.png" alt="한빛도서관">',
    note: '이미지에 실제로 적힌 글자이거나 그 단어가 내용 자체라면 그대로 두세요. 일괄 치환하지 말고 이미지를 보면서 고치세요.',
  }),
  'alt-quality-suspect': () => ({
    summary: 'alt에 "사진, 그림, 배너" 같은 종류나 "아래 설명 참고" 같은 안내 문구가 꼭 필요한지 확인하고, 필요 없으면 빼세요.',
    before: '<img src="/img/director.jpg" alt="홍길동 관장 사진">',
    after: '<img src="/img/director.jpg" alt="홍길동 관장">',
    note: '장식용 이미지는 alt=""로 비워 두는 것이 올바릅니다.',
  }),
  'alt-duplicate-link-text': () => ({
    summary: '링크 안에 이미 동일한 텍스트가 있으므로 중복 낭독을 막기 위해 아이콘 이미지의 alt를 빈 값("")으로 설정하세요.',
    before: '<a href="/notice"><img src="/ic-notice.png" alt="공지사항"> 공지사항</a>',
    after: '<a href="/notice"><img src="/ic-notice.png" alt=""> 공지사항</a>',
    note: '텍스트와 이미지 alt가 같으면 스크린리더가 "공지사항 공지사항"으로 두 번 읽습니다.',
  }),
  'sensory-instruction': () => ({
    summary: '색상·위치("빨간색", "오른쪽 버튼" 등)에만 의존하는 안내 문구에 버튼 이름이나 기호 정보를 함께 명시하세요.',
    before: '<p>오른쪽 빨간색 버튼을 눌러 제출하세요.</p>',
    after: '<p>[제출] 버튼(오른쪽 빨간색)을 눌러 제출하세요.</p>',
    note: '색약·전맹 사용자도 위치나 색을 보지 않고 안내를 이해할 수 있어야 합니다.',
  }),

  // === keyboard-focus ===
  'anchor-without-href': () => ({
    summary: 'href 없는 <a>는 키보드 Tab 초점을 받지 못합니다. 이동 링크면 href를 넣고, 동작 버튼이면 <button type="button">으로 변경하세요.',
    before: '<a onclick="openModal()">상세 보기</a>',
    after: '<button type="button" onclick="openModal()">상세 보기</button>',
    note: '부득이 <a>를 유지해야 하면 href="#none" 또는 tabindex="0" role="button"과 Enter/Space 키 핸들러를 추가하세요.',
  }),
  'noninteractive-onclick': () => ({
    summary: '<div>/<span> 등에 onclick만 붙이면 키보드로 접근할 수 없습니다. 네이티브 <button type="button">으로 교체하세요.',
    before: '<div class="btn" onclick="submitForm()">확인</div>',
    after: '<button type="button" class="btn" onclick="submitForm()">확인</button>',
    note: '<button>을 쓰면 Tab 초점, Enter/Space 실행, 버튼 역할(role)이 자동으로 보장됩니다.',
  }),
  'hidden-focus-target': () => ({
    summary: '화면에 보이지 않는 요소로 키보드 초점이 이동했습니다. 숨김 영역은 display:none 또는 inert로 초점을 막고, 커스텀 라디오/체크박스라면 연결된 <label>에 포커스링을 표시하세요.',
    before: '.sr-radio { position: absolute; width: 1px; height: 1px; opacity: 0; }',
    after: '.sr-radio:focus-visible + label {\n  outline: 3px solid #172638;\n  outline-offset: 2px;\n  box-shadow: 0 0 0 3px #ffffff;\n}',
    note: '비표시 팝업·닫힌 드로어 내부 링크에 초점이 들어가면 display:none 또는 visibility:hidden을 적용하세요.',
  }),
  'missing-focus-ring': (issue) => {
    const sel = safeSelector(issue.selector, 'a, button');
    return {
      summary: '키보드 초점 시 시각적 표시가 사라져 있습니다. outline: none을 제거하고 뚜렷한 :focus-visible 스타일을 제공하세요.',
      before: `${sel}:focus { outline: none; box-shadow: none; }`,
      after: `${sel}:focus-visible {\n  outline: 3px solid #172638;\n  outline-offset: 2px;\n  box-shadow: 0 0 0 3px #ffffff;\n}`,
      note: ':focus-visible을 사용하면 마우스 클릭 시에는 거슬리지 않고 키보드 탐색 시에만 선명하게 표시됩니다.',
    };
  },
  'low-contrast-focus-ring': (issue) => {
    const sel = safeSelector(issue.selector, 'button');
    const ratio = issue.evidence?.outlineContrast;
    return {
      summary: `포커스링 명도 대비${ratio ? `(${ratio}:1)` : ''}가 3:1 미만입니다. 어두운 외곽선 + 흰색 box-shadow 이중 링으로 모든 배경에서 3:1 이상을 확보하세요.`,
      before: `${sel}:focus-visible { outline: 2px solid #999999; }`,
      after: `${sel}:focus-visible {\n  outline: 3px solid #172638;\n  outline-offset: 2px;\n  box-shadow: 0 0 0 3px #ffffff;\n}`,
      note: '이중 포커스링은 어두운 헤더에서는 흰색 링이, 밝은 본문에서는 짙은 outline이 높은 대비를 만들어 줍니다.',
    };
  },
  'focus-order-jump': () => ({
    summary: '시각적 배치와 DOM 순서가 어긋나 키보드 초점이 역행합니다. CSS order/flex-direction: reverse/absolute 배치 대신 DOM 순서를 화면 흐름과 일치시키세요.',
    before: '<div style="display:flex; flex-direction:column-reverse;">\n  <button>아래 버튼</button>\n  <button>위 버튼</button>\n</div>',
    after: '<div style="display:flex; flex-direction:column;">\n  <button>위 버튼</button>\n  <button>아래 버튼</button>\n</div>',
    note: '양수 tabindex(tabindex="1" 이상)를 쓰지 말고 자연스러운 HTML 마크업 순서를 유지하세요.',
  }),
  'skip-nav-invisible-on-focus': () => ({
    summary: '건너뛰기 링크에 키보드 초점이 들어왔을 때 화면 상단에 보이도록 :focus 스타일을 지정하세요.',
    before: '.skip-link { position: absolute; left: -9999px; }',
    after: '.skip-link { position: absolute; left: -9999px; top: 0; }\n.skip-link:focus {\n  left: 8px;\n  top: 8px;\n  padding: 10px 16px;\n  background: #0f172a;\n  color: #ffffff;\n  z-index: 9999;\n}',
    note: '초점 시 화면에 표시되어야 키보드 사용자가 건너뛰기 링크 존재를 인지할 수 있습니다.',
  }),
  'skip-nav-target-missing': (issue) => {
    const href = cleanStr(issue.evidence?.href, '#content');
    const id = href.replace(/^#/, '') || 'content';
    return {
      summary: `건너뛰기 링크가 가리키는 대상(${href})이 문서에 없습니다. 본문 영역에 id="${id}"를 추가하세요.`,
      before: `<a href="${href}">본문 바로가기</a>\n<main>...</main>`,
      after: `<a href="${href}">본문 바로가기</a>\n<main id="${id}" tabindex="-1">...</main>`,
      note: '대상 영역에 tabindex="-1"을 함께 넣으면 모든 브라우저에서 Enter 직후 초점이 즉시 이동합니다.',
    };
  },
  'skip-nav-target-hidden': (issue) => {
    const href = cleanStr(issue.evidence?.href, '#gnb');
    const w = issue.evidence?.width || 768;
    return {
      summary: `폭 ${w}px 이하에서 대상(${href})이 숨겨져 있어 건너뛰기 링크가 동작하지 않습니다. 해당 폭에서는 링크를 숨기거나 모바일 메뉴 버튼으로 연결하세요.`,
      before: `<a href="${href}">주메뉴 바로가기</a>\n<!-- ${w}px 이하에서 ${href}가 숨김 상태 -->`,
      after: `/* 방안 1: 모바일 폭에서 숨겨진 대상의 건너뛰기 링크 비노출 */\n@media (max-width: ${w}px) {\n  .skip-nav a[href="${href}"] { display: none; }\n}\n/* 방안 2: 클릭 시 모바일 메뉴 드로어를 열고 첫 메뉴로 초점 이동 */`,
      note: '모바일 폭에서도 "본문 바로가기(#content)"는 정상 동작하도록 유지하세요.',
    };
  },
  'skip-nav-focus-not-moved': (issue) => {
    const href = cleanStr(issue.evidence?.href, '#content');
    const id = href.replace(/^#/, '') || 'content';
    return {
      summary: `건너뛰기 링크(${href}) 실행 후 초점이 대상 영역으로 이동하지 않았습니다. 대상 요소에 tabindex="-1"을 부여하고 기본 링크 이동을 방해하는 preventDefault()가 없는지 확인하세요.`,
      before: `<main id="${id}">...</main>`,
      after: `<main id="${id}" tabindex="-1">...</main>`,
      note: 'tabindex="-1"을 부여하면 클릭/스크립트 focus()로 초점을 받을 수 있으면서 일반 Tab 순회에는 끼어들지 않습니다.',
    };
  },
  'select-arrow-focus-jump': () => ({
    summary: '<select>에서 방향키(ArrowDown)로 옵션을 고를 때 즉시 페이지 이동·제출이 발생합니다. 별도 이동 버튼을 사용하세요.',
    before: '<select onchange="this.form.submit()">...</select>',
    after: '<select name="sort" title="정렬 기준">...</select>\n<button type="submit">적용</button>',
    note: '사용자가 의도한 시점에 버튼을 눌러 변경을 확정해야 합니다.',
  }),
  'dialog-missing-role': () => ({
    summary: '모달 팝업 컨테이너에 role="dialog"와 aria-modal="true", 제목 연결(aria-labelledby)을 추가하세요.',
    before: '<div class="modal open">\n  <h2>안내</h2>\n</div>',
    after: '<div class="modal open" role="dialog" aria-modal="true" aria-labelledby="modal-title">\n  <h2 id="modal-title">안내</h2>\n</div>',
    note: '모달이 열릴 때 배경 영역에는 aria-hidden="true" 또는 inert 속성을 함께 부여하세요.',
  }),
  'dialog-focus-not-entered': () => ({
    summary: '모달이 열릴 때 키보드 초점을 모달 내부(모달 컨테이너 또는 첫 대화형 요소)로 즉시 이동시키세요.',
    before: 'openBtn.addEventListener("click", () => {\n  dialog.classList.add("open");\n});',
    after: 'openBtn.addEventListener("click", () => {\n  dialog.classList.add("open");\n  dialog.setAttribute("tabindex", "-1");\n  dialog.focus();\n});',
    note: '초점이 모달로 이동하지 않으면 키보드 사용자가 모달 뒤 배경을 계속 탐색하게 됩니다.',
  }),
  'dialog-focus-escaped': () => ({
    summary: '모달이 열려 있는 동안 Tab/Shift+Tab 초점이 모달 밖으로 빠져나가지 않도록 초점 트랩을 구현하세요.',
    before: '<!-- 모달 마지막 버튼에서 Tab 시 배경으로 이탈 -->',
    after: 'dialog.addEventListener("keydown", (e) => {\n  if (e.key !== "Tab") return;\n  const items = dialog.querySelectorAll("a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex=\\"-1\\"])");\n  const first = items[0], last = items[items.length - 1];\n  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }\n  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }\n});',
    note: '네이티브 <dialog>의 showModal()을 사용하면 초점 트랩과 Esc 닫기가 브라우저에서 기본 지원됩니다.',
  }),
  'dialog-esc-not-closed': () => ({
    summary: '키보드로 닫을 수 있는 닫기 버튼을 반드시 제공하고, Esc 키로도 닫히도록 keydown 핸들러를 추가하는 것을 권장합니다.',
    before: '<!-- 닫기 버튼 클릭으로만 닫힘 -->',
    after: 'dialog.addEventListener("keydown", (e) => {\n  if (e.key === "Escape") closeDialog();\n});',
    note: 'Esc로 닫힐 때도 모달을 열었던 트리거 버튼으로 초점을 복귀시켜야 합니다.',
  }),
  'dialog-focus-not-returned': () => ({
    summary: '모달이 닫힐 때 모달을 열었던 원래 버튼(트리거 요소)으로 초점을 되돌려 주세요.',
    before: 'function closeDialog() {\n  dialog.classList.remove("open");\n}',
    after: 'let opener = null;\nfunction openDialog(trigger) {\n  opener = trigger;\n  dialog.classList.add("open");\n  dialog.focus();\n}\nfunction closeDialog() {\n  dialog.classList.remove("open");\n  if (opener) opener.focus();\n}',
    note: '초점이 복귀되지 않으면 페이지 최상단부터 다시 Tab으로 탐색해야 합니다.',
  }),

  // === contrast ===
  'contrast-below': (issue) => {
    const sel = safeSelector(issue.selector, '.target-text');
    const fg = cleanStr(issue.evidence?.fg, '#888888');
    const bg = cleanStr(issue.evidence?.bg, '#ffffff');
    const req = issue.evidence?.required || 4.5;
    return {
      summary: `실측 명도 대비가 기준(${req}:1)에 미달합니다(${fg} / ${bg}). 전경색을 더 어둡게 하거나 배경에 불투명/반투명 레이어를 보강하세요.`,
      before: `${sel} {\n  color: ${fg};\n  background-color: ${bg};\n}`,
      after: `${sel} {\n  color: #1f2937; /* 또는 어두운 배경 위 #ffffff */\n  background-color: ${bg};\n}`,
      note: '일반 텍스트는 4.5:1 이상, 큰 텍스트(18pt 또는 14pt 굵게)는 3:1 이상이 기준입니다.',
    };
  },
  'contrast-focus-below': (issue) => {
    const sel = safeSelector(issue.selector, 'button');
    return {
      summary: ':focus 상태의 텍스트 명도 대비가 기준에 미달합니다. 포커스 시 배경색과 글자색 대비를 4.5:1 이상으로 조정하세요.',
      before: `${sel}:focus { color: #93c5fd; background: #ffffff; }`,
      after: `${sel}:focus {\n  color: #ffffff;\n  background: #1d4ed8;\n  outline: 3px solid #172638;\n  outline-offset: 2px;\n}`,
      note: '호버/포커스 상태에서 글자색과 배경색이 비슷해지지 않도록 함께 지정하세요.',
    };
  },
  'contrast-review': () => ({
    summary: '배경 이미지·그라디언트·합성 효과 등으로 자동 실측이 보류되었습니다. 실제 화면에서 텍스트와 가장 불리한 배경 픽셀 간 명도 대비를 육안·스포이드로 확인하세요.',
    before: '.hero-text { color: #ffffff; }',
    after: '.hero-banner::before {\n  content: "";\n  position: absolute;\n  inset: 0;\n  background: rgba(0, 0, 0, 0.45);\n}\n.hero-text { position: relative; color: #ffffff; }',
    note: '사진 위 흰색 텍스트는 어두운 반투명 오버레이를 깔면 어떤 사진이 와도 4.5:1 이상을 안정적으로 유지합니다.',
  }),
  'contrast-review-composited': () => ({
    summary: 'opacity·text-shadow 등 합성 효과가 적용된 요소입니다. 실제 렌더링된 픽셀 기준으로 4.5:1 이상인지 확인하세요.',
    before: '.label { color: #111111; opacity: 0.4; }',
    after: '.label { color: #595959; opacity: 1; }',
    note: 'opacity로 연하게 만드는 대신 대비 기준을 충족하는 명시적 색상 코드를 쓰는 것이 안전합니다.',
  }),
  'contrast-review-overlay': () => ({
    summary: '요소 위에 오버레이가 감지되어 자동 측정이 보류되었습니다. 실제 노출 상태에서 명도 대비를 확인하세요.',
    before: '<!-- 오버레이 아래 가려진 텍스트 -->',
    after: '/* 실제 사용자가 보는 상태에서 전경/배경 대비 4.5:1 이상 확보 */',
    note: '모달/로딩 오버레이가 닫힌 상태에서 다시 점검하면 정확히 실측할 수 있습니다.',
  }),

  // === axe top WCAG rules ===
  'image-alt': () => ({
    summary: '<img> 요소에 대체 텍스트(alt)를 제공하세요. 장식용 이미지는 alt=""로 지정합니다.',
    before: '<img src="/images/chart.png">',
    after: '<!-- 의미 있는 이미지 -->\n<img src="/images/chart.png" alt="2026년 합격률 추이 그래프">\n<!-- 장식용 이미지 -->\n<img src="/images/deco.png" alt="">',
    note: '복잡한 인포그래픽·표 이미지는 핵심 요약을 alt에 적고 상세 설명을 본문이나 숨김 텍스트로 보충하세요.',
  }),
  'button-name': () => ({
    summary: '아이콘만 있는 <button> 등 접근 가능한 이름이 없는 버튼에 텍스트 또는 aria-label을 제공하세요.',
    before: '<button type="button"><i class="ic-search"></i></button>',
    after: '<button type="button" aria-label="검색">\n  <i class="ic-search" aria-hidden="true"></i>\n</button>',
    note: '장식용 아이콘 폰트(<i>, <svg>)에는 aria-hidden="true"를 함께 넣어 불필요한 문자 낭독을 막으세요.',
  }),
  'link-name': () => ({
    summary: '링크에 접근 가능한 이름(텍스트, 이미지 alt, 또는 aria-label)을 제공하세요.',
    before: '<a href="/home"><i class="ic-home"></i></a>',
    after: '<a href="/home" aria-label="홈으로 이동">\n  <i class="ic-home" aria-hidden="true"></i>\n</a>',
    note: '배경 이미지 링크라면 내부에 <span class="visually-hidden">링크명</span>을 넣으세요.',
  }),
  label: () => ({
    summary: '입력 요소(<input>, <select>, <textarea>)에 연결된 <label for="id"> 또는 aria-label/title을 제공하세요.',
    before: '<input id="email" type="email">',
    after: '<label for="email">이메일</label>\n<input id="email" type="email">',
    note: '시각적 레이블을 표시할 수 없는 검색창 등은 <label class="visually-hidden"> 또는 title 속성을 사용하세요.',
  }),
  'frame-title': () => ({
    summary: '<iframe>에 내용을 설명하는 title 속성을 추가하세요.',
    before: '<iframe src="calculator.html"></iframe>',
    after: '<iframe src="calculator.html" title="공학용 계산기"></iframe>',
    note: '광고·트래킹 등 보이지 않는 기술용 iframe이라면 aria-hidden="true" tabindex="-1"을 적용하세요.',
  }),
  'color-contrast': (issue) => {
    const sel = safeSelector(issue.selector, '.target-text');
    return {
      summary: '텍스트와 배경 간 명도 대비가 기준(일반 4.5:1, 큰 글씨 3:1)을 충족하는지 확인하고 부족하면 색상을 보정하세요.',
      before: `${sel} { color: #8c8c8c; background-color: #ffffff; }`,
      after: `${sel} { color: #595959; background-color: #ffffff; }`,
      note: '배경 이미지·그라디언트 위 요소는 --with-contrast(정밀 프리셋)으로 픽셀 실측하거나 육안으로 확인하세요.',
    };
  },
  'html-has-lang': () => ({
    summary: '<html> 요소에 문서의 기본 언어를 나타내는 lang 속성을 지정하세요.',
    before: '<html>',
    after: '<html lang="ko">',
    note: 'lang 속성이 있어야 스크린리더가 한국어 발음 엔진으로 정확하게 읽어줍니다.',
  }),
  'document-title': () => ({
    summary: '<head> 안에 현재 문서를 대표하는 <title> 요소를 추가하세요.',
    before: '<head>\n  <meta charset="utf-8">\n</head>',
    after: '<head>\n  <meta charset="utf-8">\n  <title>[페이지명] | [사이트명]</title>\n</head>',
    note: '브라우저 탭 제목과 스크린리더 첫 안내에 사용됩니다.',
  }),
  'aria-required-attr': () => ({
    summary: '지정한 ARIA role에 필수 상태 속성이 누락되었습니다. 가능하면 키보드·상태가 기본 지원되는 네이티브 HTML 요소(<input type="checkbox"> 등)로 교체하세요.',
    before: '<div role="checkbox">약관 동의</div>',
    after: '<input type="checkbox" id="agree">\n<label for="agree">약관 동의</label>',
    note: '부득이 커스텀 role="checkbox"를 유지해야 한다면 aria-checked="false", tabindex="0"과 함께 click·Space 키 입력 시 aria-checked 값을 토글하는 JavaScript 핸들러를 반드시 구현하세요.',
  }),
  'aria-valid-attr-value': () => ({
    summary: 'ARIA 속성 값이 명세에 맞지 않거나(예: aria-expanded="yes") 참조 ID가 존재하지 않습니다.',
    before: '<button aria-expanded="yes" aria-controls="missing-id">열기</button>',
    after: '<button type="button" aria-expanded="true" aria-controls="panel-1">열기</button>\n<div id="panel-1">...</div>',
    note: '불리언 ARIA 속성은 반드시 문자열 "true" 또는 "false"를 사용해야 합니다.',
  }),
  'aria-allowed-attr': () => ({
    summary: '현재 요소의 역할(role)에서 허용되지 않는 ARIA 속성이 사용되었습니다. 불필요한 ARIA 속성을 제거하거나 올바른 role을 지정하세요.',
    before: '<div aria-selected="true">메뉴</div>',
    after: '<button type="button" role="tab" aria-selected="true">메뉴</button>',
    note: 'aria-selected는 tab/option/gridcell/row 등 특정 role에서만 허용됩니다.',
  }),
  'aria-prohibited-attr': () => ({
    summary: '해당 요소(예: 일반 <div>/<span>)에서는 aria-label/aria-labelledby가 금지됩니다. 의미 있는 role 또는 네이티브 요소를 사용하세요.',
    before: '<div aria-label="공지사항">...</div>',
    after: '<section aria-label="공지사항">...</section>',
    note: '영역 구획은 <section>, <nav>, <aside> 같은 랜드마크 요소에 aria-label을 부여하세요.',
  }),
  'aria-hidden-focus': () => ({
    summary: 'aria-hidden="true" 영역 내부에 키보드 초점을 받을 수 있는 요소가 있습니다. tabindex="-1" 또는 inert를 적용하거나 aria-hidden을 제거하세요.',
    before: '<div aria-hidden="true">\n  <a href="/detail">상세</a>\n</div>',
    after: '<div aria-hidden="true" inert>\n  <a href="/detail" tabindex="-1">상세</a>\n</div>',
    note: '보조기술에서 숨긴 요소에 키보드 초점이 들어가면 스크린리더가 아무것도 읽지 않는 유령 초점이 됩니다.',
  }),
  'nested-interactive': () => ({
    summary: '링크나 버튼 안에 또 다른 대화형 요소가 중첩되어 있습니다. 형제 요소로 분리하세요.',
    before: '<a href="/item/1">상품명 <button type="button">찜</button></a>',
    after: '<div class="item-card">\n  <a href="/item/1">상품명</a>\n  <button type="button">찜</button>\n</div>',
    note: '중첩 대화형 요소는 키보드와 스크린리더에서 내부 요소를 조작할 수 없게 만듭니다.',
  }),
  'duplicate-id': () => RULE_BUILDERS['markup-duplicate-id']({}),
  'duplicate-id-active': () => RULE_BUILDERS['markup-duplicate-id']({}),
  'duplicate-id-aria': () => RULE_BUILDERS['markup-duplicate-id']({}),
  list: () => ({
    summary: '<ul>/<ol>의 직접 자식은 <li>(및 script/template)만 허용됩니다. 다른 요소는 <li> 내부로 옮기세요.',
    before: '<ul>\n  <div>항목 1</div>\n</ul>',
    after: '<ul>\n  <li><div>항목 1</div></li>\n</ul>',
    note: '목록 구조가 올바라야 스크린리더가 "목록 3개 항목 중 1번째"처럼 정확히 안내합니다.',
  }),
  listitem: () => ({
    summary: '<li> 요소는 반드시 <ul> 또는 <ol> 내부에 위치해야 합니다.',
    before: '<div class="menu">\n  <li>메뉴 1</li>\n</div>',
    after: '<ul class="menu">\n  <li>메뉴 1</li>\n</ul>',
    note: '목록이 아니라면 <li> 대신 <div>나 <p>를 사용하세요.',
  }),
  'definition-list': () => ({
    summary: '<dl> 내부에는 <dt>와 <dd>(또는 이들을 감싼 <div>)만 직접 자식으로 두세요.',
    before: '<dl>\n  <p>항목명</p>\n  <dd>설명</dd>\n</dl>',
    after: '<dl>\n  <dt>항목명</dt>\n  <dd>설명</dd>\n</dl>',
    note: '<dt>/<dd> 쌍을 유지해야 정의 목록의 용어-설명 관계가 전달됩니다.',
  }),
  dlitem: () => ({
    summary: '<dt>/<dd> 요소는 반드시 <dl> 요소로 감싸야 합니다.',
    before: '<div>\n  <dt>문의</dt><dd>1544-0000</dd>\n</div>',
    after: '<dl>\n  <dt>문의</dt><dd>1544-0000</dd>\n</dl>',
    note: '단순 레이아웃이면 <dl> 대신 일반 <div>/<p> 구조를 사용하세요.',
  }),
  tabindex: () => ({
    summary: '양수 tabindex(1 이상)는 자연스러운 키보드 초점 순서를 망가뜨립니다. tabindex="0" 또는 속성 제거 후 DOM 순서를 조정하세요.',
    before: '<button tabindex="3">확인</button>',
    after: '<button type="button">확인</button>',
    note: 'tabindex는 0(자연 순서 포함) 또는 -1(스크립트 포커스 전용)만 사용하는 것이 표준입니다.',
  }),
  'meta-viewport': () => ({
    summary: '화면 확대를 막는 user-scalable=no 및 maximum-scale=1 제한을 제거하세요.',
    before: '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">',
    after: '<meta name="viewport" content="width=device-width, initial-scale=1">',
    note: '저시력 사용자가 모바일에서 핀치 줌으로 글자를 확대할 수 있어야 합니다.',
  }),
  'landmark-one-main': () => ({
    summary: '페이지의 핵심 본문 영역을 <main> 요소 1개로 감싸세요.',
    before: '<div id="content">...</div>',
    after: '<main id="content" tabindex="-1">...</main>',
    note: '보조기술 사용자가 랜드마크 단축키로 본문에 즉시 접근할 수 있습니다.',
  }),
  'scrollable-region-focusable': () => ({
    summary: '스크롤 가능한 영역(overflow: auto/scroll) 내부에 포커스 가능한 요소가 없다면 컨테이너에 tabindex="0"을 부여해 키보드로 스크롤할 수 있게 하세요.',
    before: '<div class="terms-box" style="height:200px; overflow:auto;">약관 본문...</div>',
    after: '<div class="terms-box" tabindex="0" role="region" aria-label="이용약관" style="height:200px; overflow:auto;">약관 본문...</div>',
    note: 'tabindex="0"을 주면 키보드 사용자가 해당 박스에 초점을 맞춘 뒤 방향키로 스크롤할 수 있습니다.',
  }),
};

function getRemediationGuide(issue) {
  if (!issue || typeof issue !== 'object') return null;

  const ruleId = String(issue.ruleId || '').trim();
  const builder = RULE_BUILDERS[ruleId];
  if (typeof builder === 'function') {
    const built = builder(issue);
    if (built && built.summary && built.after) {
      return {
        summary: built.summary,
        before: built.before || null,
        after: built.after,
        note: built.note || null,
      };
    }
  }

  const kwcagList = Array.isArray(issue.kwcag) ? issue.kwcag : [];
  for (const code of kwcagList) {
    const fb = KWCAG_FALLBACKS[code];
    if (fb) {
      return {
        summary: fb.summary,
        before: fb.before || null,
        after: fb.after,
        note: fb.note || null,
      };
    }
  }

  return null;
}

module.exports = {
  VISUALLY_HIDDEN_SAMPLE,
  getRemediationGuide,
  RULE_BUILDERS,
  KWCAG_FALLBACKS,
};
