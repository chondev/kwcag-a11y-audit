'use strict';

const http = require('node:http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src');

const SRC = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const img = (alt) => `<img src="${SRC}" width="60" height="60" alt="${alt}">`;
const MEANINGLESS = 'alt-meaningless defect';
const REDUNDANT = 'alt-redundant-word defect';
const SUSPECT = 'alt-quality-suspect review';

// [markup or alt text, expected result (null = not reported)]
const CASES = [
  ['notice_01.jpg', MEANINGLESS],
  ['이미지', MEANINGLESS],
  ['(사진 1)', MEANINGLESS],
  ['logo image', MEANINGLESS],
  ['한빛도서관 로고', REDUNDANT],
  ['한빛도서관로고(새 창 열림)', REDUNDANT],
  ['Hanbit logo image', REDUNDANT],
  ['행사장 전경 이미지 입니다.', REDUNDANT],
  ['행사장 전경 이미지 2', REDUNDANT],
  ['전화 아이콘', REDUNDANT],
  ['행사 섬네일', REDUNDANT],
  ['행사 썸네일', REDUNDANT],
  [`<input type="image" src="${SRC}" width="60" height="60" alt="검색 버튼">`, REDUNDANT],
  ['홍길동 관장 사진', SUSPECT],
  ['여름 행사 배너', SUSPECT],
  ['한빛도서관 BI', SUSPECT],
  ['조직도, 자세한 내용은 하단 참고', SUSPECT],
  [`<a href="/photos">${img('사진')}</a>`, SUSPECT],
  // The word is content, or its meaning cannot be decided automatically.
  ['', null],
  ['한빛도서관', null],
  ['사진 규격 안내', null],
  ['Image Processing 학회지', null],
  ['응시표 예시', null],
  ['출제관리 흐름도', null],
  ['월별 이용 표', null],
  ['브랜드 이미지', null],
  ['라디오 버튼', null],
  ['도시 재생 청사진', null],
  ['Casbi', null],
  ['pilogo', null],
  [`<section><h2>CI·BI 소개</h2>${img('한빛도서관 로고')}</section>`, null],
  [`<figure>${img('편집 아이콘')}<figcaption>화면에 쓰이는 아이콘</figcaption></figure>`, null],
];

const page = (body, title = '안내') => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${title}</title></head><body><main><h1>안내</h1>${body}</main></body></html>`;

describe('image alt wording', () => {
  let server;
  let baseUrl;

  before(async () => {
    const list = CASES.map(([item], i) => `<div id="c${i}">${item.startsWith('<') ? item : img(item)}</div>`).join('');
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(req.url === '/subject' ? page(img('한빛도서관 로고'), '로고 내려받기') : page(list));
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => { server.close(resolve); });
  });

  const run = async (standard, url = '/') => {
    const result = await runSuite({
      baseUrl,
      urls: [url],
      checks: ['kwcag-dom'],
      viewports: { desktop: { width: 1280, height: 800 } },
      standard,
    });
    assert.equal(result.executionStatus, 'COMPLETED');
    return result.pages[0].issues.filter((i) => /^alt-(meaningless|redundant|quality)/.test(i.ruleId));
  };

  it('reports type words only where they are clearly redundant', async () => {
    const issues = await run('kwcag22');
    const describeCase = (i) => {
      const found = issues.filter((x) => new RegExp(`#c${i}(?!\\d)`).test(x.selector));
      return found.map((x) => `${x.ruleId} ${x.severity}`).join(', ') || null;
    };
    assert.deepEqual(
      CASES.map(([item], i) => `${item} => ${describeCase(i)}`),
      CASES.map(([item, expected]) => `${item} => ${expected}`)
    );
  });

  it('keeps the word when the page itself is about it', async () => {
    assert.deepEqual(await run('kwcag22', '/subject'), []);
  });

  it('treats redundant words as review items for WCAG standards', async () => {
    const issues = await run('wcag22aa');
    const severities = (rule) => [...new Set(issues.filter((i) => i.ruleId === rule).map((i) => i.severity))];
    assert.deepEqual(severities('alt-redundant-word'), ['review']);
    assert.deepEqual(severities('alt-meaningless'), ['defect']);
  });
});
