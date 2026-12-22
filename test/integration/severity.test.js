'use strict';

const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');

function html(body, { title = '제목', css = '', lead = '', tail = '' } = {}) {
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${title}</title><style>${css}</style></head><body>${lead}<main><h1>제목</h1>${body}</main>${tail}</body></html>`;
}

const ROW = '<tr><td>1</td><td>2</td></tr>';
const popup = (attrs) => `<button id="open" type="button" onclick="pop.hidden=false;inner.focus()">열기</button>
  <div id="pop" role="dialog" ${attrs} aria-label="안내" hidden style="width:200px;height:100px"><button id="inner" type="button">확인</button></div>
  <a href="/x">배경 링크</a>`;
const RING = 'content:"";position:absolute;inset:-4px;border:3px solid #000';
const BUTTON = 'position:relative;outline:0;border:0;width:80px;height:40px';
const FILE_LABEL = '<label style="position:relative;display:inline-block;padding:20px">파일 선택<input type="file" style="position:absolute;inset:0;opacity:0"></label>';

// [path, page, rule, expected severity (null = not reported)]
const CASES = [
  ['/readonly-width', html('<label for="width">폭</label><input id="width" readonly value="1">'), 'readonly-date-input', null],
  ['/readonly-vertical', html('<label for="v">위치</label><input id="v" readonly value="1"><button class="vertical">변경</button>'), 'readonly-date-input', null],
  ['/readonly-date', html('<label for="s">시작</label><input id="s" name="startDate" readonly>'), 'readonly-date-input', 'review'],
  ['/credit', html(''), 'title-missing-modify', null],
  ['/editorial', html(''), 'title-missing-modify', null],
  ['/boardEdit.do', html(''), 'title-missing-modify', 'defect'],
  ['/post/edit', html(''), 'title-missing-modify', 'defect'],
  ['/ring-after', html('<button>확인</button>', { css: `button{${BUTTON}}button:focus::after{${RING}}` }), 'missing-focus-ring', null],
  ['/ring-after-transition', html('<button>확인</button>', { css: `button{${BUTTON}}button::after{${RING};opacity:0;transition:opacity 5s}button:focus::after{opacity:1}` }), 'missing-focus-ring', null],
  ['/ring-none', html('<button>확인</button>', { css: `button{${BUTTON}}button::after{${RING}}` }), 'missing-focus-ring', 'defect'],
  ['/file-ring', html(FILE_LABEL, { css: 'label:focus-within{outline:3px solid #000}' }), 'hidden-focus-target', null],
  ['/file-no-ring', html(FILE_LABEL), 'hidden-focus-target', 'defect'],
  ['/card-link', html('<div onclick="void 0"><a href="/x">상세 안내</a></div>'), 'noninteractive-onclick', 'review'],
  ['/card-plain', html('<div onclick="void 0">상세 안내</div>'), 'noninteractive-onclick', 'defect'],
  ['/table-label', html(`<table aria-label="요금표"><tr><th scope="col">가</th><th scope="col">나</th></tr>${ROW}</table>`), 'table-missing-caption', 'review'],
  ['/table-unnamed', html(`<table aria-labelledby="none"><tr><th scope="col">가</th><th scope="col">나</th></tr>${ROW}</table>`), 'table-missing-caption', 'defect'],
  ['/carousel', html('<section class="carousel"><div aria-live="polite">소식</div></section>'), 'slider-aria-live', 'review'],
  ['/active-class', html('<ul class="filter"><li class="on">전체</li></ul>'), 'state-active-missing', 'review'],
  ['/active-tab', html('<div role="tablist"><button role="tab" class="on">전체</button></div>'), 'state-tab-missing', 'defect'],
  ['/popup-modal', html(popup('aria-modal="true"')), 'dialog-focus-escaped', 'defect'],
  ['/popup-plain', html(popup('')), 'dialog-focus-escaped', 'review'],
  ['/popup-plain', null, 'dialog-esc-not-closed', 'review'],
  ['/popup-native', html('<button id="open" type="button" onclick="pop.showModal()">열기</button><dialog id="pop" aria-label="안내" style="width:200px;height:100px"><button>확인</button></dialog><a href="/x">배경</a>'), 'dialog-focus-escaped', null],
];

const STANDARD_PAGES = {
  '/no-h1': [html('').replace('<h1>제목</h1>', '<p>본문</p>'), 'no-h1'],
  '/multi-h1': [html('<h1>둘째</h1>'), 'multiple-h1'],
  '/skip-level': [html('<h3>소제목</h3>'), 'heading-level-skip'],
  '/before-h1': [html('', { lead: '<h2>메뉴</h2>' }), 'before-first-h1'],
  '/simple-table': [html(`<table><caption>요금표</caption><tr><th>가</th><th>나</th></tr>${ROW}</table>`), 'table-th-no-scope'],
  '/complex-table': [html(`<table><caption>요금표</caption><tr><th colspan="2">가</th></tr>${ROW}</table>`), 'table-th-no-scope'],
};

describe('issue severity', { concurrency: 3 }, () => {
  let server;
  let baseUrl;
  const pages = new Map(CASES.filter(([, body]) => body).map(([url, body]) => [url, body]));
  for (const [url, [body]] of Object.entries(STANDARD_PAGES)) pages.set(url, body);
  pages.set('/outside-landmark', html('', { tail: '<p>영역 밖 글</p>' }));

  before(async () => {
    server = http.createServer((req, res) => {
      res.writeHead(pages.has(req.url) ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(pages.get(req.url) || '');
    });
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });

  const run = (urls, checks, extra = {}) => runSuite({
    baseUrl,
    urls,
    checks,
    viewports: { desktop: { width: 1280, height: 800 } },
    ...extra,
  });
  const severityOf = (page, ruleId) => page.issues.find((i) => i.ruleId === ruleId)?.severity ?? null;

  it('separates confirmed defects from items that need human judgement', async () => {
    const urls = [...new Set(CASES.map(([url]) => url))];
    const result = await run(urls, ['kwcag-dom', 'heading-title', 'keyboard-focus'], {
      rules: { popupTriggers: ['#open'], skipNavWidths: [] },
    });
    assert.equal(result.executionStatus, 'COMPLETED');
    const byPath = new Map(result.pages.map((p) => [new URL(p.url).pathname, p]));
    const actual = CASES.map(([url, , rule]) => `${url} ${rule}: ${severityOf(byPath.get(url), rule)}`);
    const expected = CASES.map(([url, , rule, severity]) => `${url} ${rule}: ${severity}`);
    assert.deepEqual(actual, expected);
  });

  for (const [standard, relaxed] of [['kwcag22', false], ['strict', false], ['wcag21a', true], ['wcag22aa', true]]) {
    it(`applies certification-only rules for ${standard}`, async () => {
      const urls = Object.keys(STANDARD_PAGES);
      const result = await run(urls, ['kwcag-dom', 'heading-title'], { standard });
      const actual = result.pages.map((p, i) => severityOf(p, STANDARD_PAGES[urls[i]][1]));
      const level = relaxed ? 'review' : 'defect';
      assert.deepEqual(actual, [level, level, level, level, level, 'defect']);
    });
  }

  it('reports axe best-practice rules as review under strict', async () => {
    const result = await run(['/outside-landmark'], ['axe'], { standard: 'strict' });
    assert.equal(severityOf(result.pages[0], 'region'), 'review');
    assert.equal(result.summary.defect, 0);
  });
});
