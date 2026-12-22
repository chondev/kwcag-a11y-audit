# kwcag-a11y-audit

[![Test](https://github.com/chondev/kwcag-a11y-audit/actions/workflows/test.yml/badge.svg)](https://github.com/chondev/kwcag-a11y-audit/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

KWCAG 2.2 및 WCAG 2.1/2.2 AA 기반 웹 접근성 자동·반자동 점검 도구 (CLI + 로컬 웹 UI + Node.js 라이브러리).

Playwright(Chromium) 위에서 페이지를 1회 로드한 뒤 여러 접근성 auditor를 공유 실행하며, 모든 점검 결과를 표준 `Issue` 스키마로 통합해 JSON·Markdown·단일 파일 HTML 리포트(고정 이슈 번호 `#1`~`#N`, 모바일 반응형)로 출력합니다.

## 기존 도구(`axe-core` / `Lighthouse`)와 무엇이 다른가?

일반 WCAG 자동 점검 도구는 정적 DOM 규칙 중심으로 동작해 국내 **KWCAG 2.2 품질인증 심사**에서 실제로 문제가 되는 동적·시각·교차 페이지 항목을 놓치거나 `incomplete`로 보류하는 경우가 많습니다. `kwcag-a11y-audit`은 그 빈틈을 자동화합니다.

| 점검 영역 | 일반 `axe-core` / `Lighthouse` | `kwcag-a11y-audit` |
|---|---|---|
| 배경 이미지·그라디언트·`:focus` 명도 대비 | `incomplete`(수동 확인 보류) | 3-스크린샷 픽셀 차분 실측 (`contrast`) |
| 실제 키보드 초점 이동·포커스링·트랩 | 정적 속성 위주 | 실제 `Tab`/`Enter`/`ArrowDown`/`Esc` 입력 검증 (`keyboard-focus`) |
| 조작영역 크기 (KWCAG 12-1) | 미지원 또는 단순 박스 | PC 대각선 6mm(22.68px) + 모바일 24×24px, 숨김 input의 `<label>`/`::before` 측정 (`target-size`) |
| 국내 심사 특화 DOM·표·상태·새 창 | 미지원 | 숨김 `<caption>`, 활성 탭/STEP 상태, CSS로 증발한 새 창 안내, `readonly` 달력 (`kwcag-dom`) |
| 페이지 간 `<title>` 고유성 | 단일 페이지 단위 | 스위트 전체 URL 교차 비교 (`heading-title` `postSuite`) |
| HTML 문법 오류 (KWCAG 4.1.1) | 미지원 | `vnu-jar` 4대 오류 분류 + 비인쇄 제어문자 + 런타임 중복 ID (`markup`) |
| 레거시·운영 사이트 CI 적용 | 상태 변경 위험 / 기존 결함 노이즈 | 인증 후 **Read-Only Guard** + 신규 결함만 차단하는 **Baseline CI Gate** |

## 주요 특징

- **CLI + 로컬 웹 UI (`kwcag-audit ui`) + Node.js API**: 추가 외부 의존성 없이 브라우저에서 URL 탐색·실시간 진행률(SSE)·리포트 히스토리 조회 가능
- **검증 수준 & 점검 강도 프리셋**: 규격 수준(`kwcag22` / `wcag21a` / `wcag22aa` / `strict`)과 점검 강도(`quick` / `standard` / `thorough`)를 CLI·설정·웹 UI에서 선택 가능
- **SPA(Vue / React) 지원**: `discover` 2단계 화면 탐색(Vue 2/3 Router 중첩 정적 라우트·해시 라우트·링크 수집 → `urls.txt` 검토) 및 모달/상태 전환용 `beforeAudit` / `afterAudit` 훅 지원
- **KWCAG 2.2 특화 7종 내장 Auditor**: `markup`, `axe`, `heading-title`, `target-size`, `kwcag-dom`, `contrast`, `keyboard-focus`
- **표준 결과 스키마**: 모든 auditor가 동일한 `Issue` 구조 반환 (`defect` / `review` / `info`)
- **Read-Only Guard**: 인증(`auth.login`) 이후 점검 단계에서 비허용 `POST/PUT/DELETE/PATCH` 요청과 동적 점검 중 폼 제출을 기본 차단
- **리포트 3종**: 기계 판독용 JSON, PR/리뷰용 Markdown, 오프라인 필터링·`#N` 번호 검색·**해결 가이드(수정 전/후 예시 코드 + 복사)**·**AI 에이전트 프롬프트 복사(건바이건 / 체크박스 선택 / 필터 일괄 그룹핑)**·모바일 반응형 지원 단일 HTML
- **CI 친화 기능**: `--baseline` 이전 JSON 대비 신규 결함(`newDefects`)만 CI 실패 처리, `sitemap.xml` 자동 수집, 설정 기반 커스텀 `plugins` 등록

## 요구 환경

- **Node.js 20+**
- **Playwright Chromium** (`npx kwcag-a11y-audit install-browser`로 설치)
- *(선택)* **Java 17+** (`markup` auditor의 `vnu-jar` 실행 시 필요 — 미설치 환경에서는 `markup`만 자동으로 `skipped` 처리되고 나머지 점검은 정상 실행됩니다)

## 설치

프로젝트에 설치해 쓰는 방법을 권장합니다.

```bash
npm install -D kwcag-a11y-audit
npx kwcag-audit install-browser   # 처음 한 번, 그리고 업데이트 후 브라우저가 없다는 안내가 나올 때
npx kwcag-audit https://example.com
```

설치하지 않고 바로 실행할 수도 있습니다. 이때는 명령 이름으로 패키지 이름인 `kwcag-a11y-audit`을 사용합니다.

```bash
npx kwcag-a11y-audit@latest install-browser
npx kwcag-a11y-audit@latest https://example.com
```

- **업데이트**: `npm install -D kwcag-a11y-audit@latest`. 변경 내용은 [CHANGELOG.md](./CHANGELOG.md)에서 확인하세요.
- **`0.x` 버전**: 아직 설정 형식과 판정 기준이 바뀔 수 있습니다. CI에서는 `@latest` 대신 버전을 고정하고, 브라우저는 `npx playwright install --with-deps chromium`으로 설치하면 Linux 시스템 라이브러리까지 함께 준비됩니다.
- **`vnu-jar` 설치 스크립트 경고**: 최신 npm에서 나올 수 있으며, Java 17+가 설치되어 있으면 무시해도 됩니다.

저장소를 받아 개발할 때는 `npm install` 후 `node bin/kwcag-audit.js install-browser`를 실행합니다.

## 빠른 시작

### 1. 설정 없이 단발 URL 점검

```bash
# 기본(desktop 1400x900)
npx kwcag-a11y-audit https://example.com

# 모바일(기본 iPhone 12) + HTML 리포트 포함
npx kwcag-audit https://example.com --mobile --format=json,markdown,html

# 데스크톱 + 모바일 모두 점검 + 심사 대비 정밀 프리셋 + WCAG 2.2 AA 확장
npx kwcag-audit https://example.com --all-viewports --standard=wcag22aa --profile=thorough --format=json,markdown,html

# 빠른 핵심 점검만 실행
npx kwcag-audit https://example.com --profile=quick
```

### 2. 설정 파일 · Sitemap · Baseline CI 게이트

`examples/a11y.config.example.js`를 복사해 `a11y.config.js`로 저장한 뒤 실행합니다.

```bash
# 설정 파일 실행
npx kwcag-audit --config ./a11y.config.js --out ./a11y-results

# sitemap.xml에서 URL 자동 수집 (최대 30개)
npx kwcag-audit --sitemap https://example.com/sitemap.xml --max-urls 30 --format=json,markdown,html

# 이전 결과 대비 신규 결함(newDefects)이 생겼을 때만 CI 실패(종료코드 1)
npx kwcag-audit --config ./a11y.config.js --baseline ./baseline-report.json --fail-on=defect
```

### 2-1. SPA(Vue / React) 2단계 화면 탐색(`discover`) & 사전 훅(`beforeAudit`)

SPA는 진입 URL 하나만 넘기면 첫 화면만 점검됩니다. 먼저 `discover`로 후보 화면 목록을 추출해 사람이 확인·편집한 뒤 점검하는 2단계 방식을 권장합니다.

```bash
# 1단계: 링크(<a href>, 해시 라우트) 및 Vue Router 정적 라우트 탐색 → urls.txt 저장
npx kwcag-audit discover https://example.com/app/index.html -o ./urls.txt

# 2단계: 생성된 urls.txt를 열어 불필요한 URL 제외·동적 경로(:id) 보완 후 점검 실행
npx kwcag-audit ./urls.txt --format=json,markdown,html
```

- **Vue(Vue Router)**: 정적 라우트를 자동 수집하고 동적 경로(`:id`, `*`)는 주석으로 분리해 안내합니다.
- **React(CSR)**: `<Link>`/`<a href>`는 자동 수집되며, 버튼 클릭(`navigate`)으로만 이동하는 화면은 `urls.txt`에 수동으로 보완할 수 있도록 안내합니다.
- **모달 닫기·상태 전환 화면**: `a11y.config.js`의 공통 `beforeAudit(page, ctx)` 또는 URL 항목별 `beforeAudit` / `afterAudit` 훅으로 사전 동작 후 DOM을 점검할 수 있습니다.

### 2-2. 로컬 웹 UI 모드 (`kwcag-audit ui`)

터미널 명령줄 없이 브라우저에서 화면 탐색 → URL 선택 → 실시간 진행률 확인 → HTML/MD/JSON 리포트 열람·히스토리 조회까지 한 번에 수행할 수 있습니다. (추가 npm 의존성 없이 Node 내장 `http` + SSE로 동작합니다.)

```bash
# 로컬 웹 UI 실행 (기본 http://127.0.0.1:3100)
npx kwcag-audit ui

# 포트·출력 경로 지정 및 브라우저 자동 열기
npx kwcag-audit ui --port 3100 --out ./a11y-results --open

# 설정 파일의 다단계 시나리오(2-3)를 화면에서 선택해 실행
npx kwcag-audit ui --config a11y.config.js
```

- 기본 호스트는 `127.0.0.1`(로컬 전용)이며, 동시 1건 실행 제한·선언형 사전 동작(`click`/`wait`)·출력 폴더 경로 이탈 차단으로 안전하게 동작합니다. 다른 웹사이트가 이 서버로 보낸 요청은 거부합니다.
- `--config`를 지정하면 시나리오 목록이 나타납니다. 대상, 단계, 보낼 쓰기 요청, 환경 변수 설정 여부를 확인하고 확인란을 선택해야 실행됩니다. 확인한 뒤 설정이 바뀌면 다시 확인해야 합니다.
  - 단계와 값은 UI에서 입력하거나 수정할 수 없습니다. 환경 변수는 UI를 시작하기 **전에** 설정하세요.
  - 규격·점검 항목·로그인은 설정 파일의 값을 쓰고, 리포트는 UI의 `--out` 폴더에 저장합니다.
  - 쓰기 요청을 보내는 기능이므로 로컬 주소가 아닌 `--host`와 함께 쓸 수 없습니다.

### 2-3. 다단계 시나리오 점검 (`--scenario`)

본인인증·신청서 작성처럼 **주소만으로 열 수 없는 화면**은 설정 파일에 단계를 적어 점검합니다. 모든 단계가 한 세션에서 이어지고, `audit` 단계마다 내장 점검기가 실행됩니다.

```js
// a11y.config.js
module.exports = {
  baseUrl: 'http://localhost:8080',
  scenarios: [{
    id: 'apply',
    name: '신청서 작성',
    allowedHosts: [],       // 로컬이 아니면 정확한 호스트명을 적어야 실행 (예: ['dev.example.com'])
    viewports: ['desktop'], // 기본값. 화면 크기마다 처음부터 다시 실행
    steps: [
      { request: { method: 'POST', url: '/verify', data: { name: { env: 'A11Y_USER_NAME' } } } },
      { goto: '/apply' },
      { audit: 'select', name: '1단계 선택', expect: { selector: '#apply-list' } },
      { check: '#agree' },
      { click: '#next', allow: [{ method: 'POST', path: '/apply/form' }] },
      { audit: 'form', name: '2단계 작성', expect: { selector: '#apply-form' } },
    ],
  }],
};
```

```bash
# 실행 전 확인: 단계, 허용한 쓰기 요청, 필요한 환경 변수 이름만 출력 (요청을 보내지 않음)
npx kwcag-audit --config a11y.config.js --scenario apply --dry-run

A11Y_USER_NAME='테스트계정' npx kwcag-audit --config a11y.config.js --scenario apply
```

| 단계 | 설명 |
|---|---|
| `goto` | 주소로 이동 |
| `request` | 화면 이동 없이 요청 전송(세션 준비용). `method`, `url`, `data`(폼) 또는 `json`, `headers`, `expectText`. 2xx가 아니면 실패 |
| `post` | `{ url, data }`를 폼으로 전송해 화면 이동. 먼저 대상 사이트 화면이 열려 있어야 함 |
| `fill` / `select` | `{ '선택자': 값 }` 입력 / 선택 |
| `check` / `click` | 선택자를 체크 / 클릭 |
| `audit` | 현재 화면 점검. 도착을 확인할 `expect` 필수: `selector`나 `text` 중 하나 이상(`path`는 추가 조건). 에러 화면이 같은 주소에서 200으로 열릴 수 있으므로 **그 화면에만 있는** 요소나 문구를 적으세요. 마지막 단계는 `audit`이어야 함 |

**안전장치**

- `--scenario`로 지정할 때만 실행하며, 이때 `urls`·`sitemap`은 점검하지 않습니다. 로컬 또는 `allowedHosts`에 적은 호스트가 아니면 시작하지 않습니다.
- 쓰기 요청은 모두 차단하고, 해당 단계의 `allow`에 적은 메서드·정확한 경로만 `max`회(기본 1)까지 보냅니다. `request`·`post`는 자기 요청 1회만 보냅니다. `options.allowPostUrlPatterns`는 적용하지 않습니다.
- 307/308 리다이렉트로 쓰기 요청이 반복되거나 다른 호스트로 이동하면 중단합니다. 확인창은 `dialog: 'accept'`를 적은 단계에서만 승인합니다.
- 실패하면 재시도 없이 중단하고, 남은 화면은 오류로 기록합니다(종료 코드 1).
- 개인정보는 `{ env: '이름' }`으로만 넣으세요. 이 값과 주민등록번호 형식은 리포트와 로그에서 `***`로 가립니다.

> **주의:** GET 요청만으로 데이터를 바꾸는 사이트, 허용한 요청이 서버에서 일으키는 변경, WebSocket 전송은 막지 못합니다. **최종 제출·결제 경로는 `allow`에 넣지 마세요.** 서버가 화면에 보여 주는 다른 개인정보(주소 등)는 리포트에 남을 수 있으므로 **테스트 계정**을 쓰고 `a11y-results/`를 공개하지 마세요. 실제 사이트용 설정은 Git에서 제외되는 `a11y.config.local.js` 이름을 권장합니다.
>
> 공통 `beforeAudit`/`afterAudit` 훅과 `expandTabs`는 시나리오에 적용하지 않으며, 클릭으로 열린 새 창은 점검하지 않습니다. 로컬 웹 UI에서 실행하는 방법은 2-2를 참고하세요.

### 2-4. 검증 수준(`--standard`) 및 점검 강도 프리셋(`--profile`)

CLI 옵션, `a11y.config.js`, 로컬 웹 UI 모두 동일한 규격 수준과 강도 프리셋을 지원하며, 선택한 기준은 JSON·Markdown·HTML 리포트 상단에 함께 기록됩니다.

#### 규격 수준 (`--standard` / `config.standard`)

| 값 | 설명 | 적용 `axe` 태그 |
|---|---|---|
| `kwcag22` *(기본)* | **KWCAG 2.2 표준 (WCAG 2.1 AA)** | `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` |
| `wcag21a` | 최소 기준 (WCAG 2.1 A) | `wcag2a`, `wcag21a` |
| `wcag22aa` | WCAG 2.2 AA 확장 | `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` |
| `strict` | 엄격 (WCAG 2.2 AA + Best Practice) | `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`, `best-practice` |

> `wcag21a`·`wcag22aa`에서는 국내 품질인증 관점의 헤딩 구조(`no-h1`, `multiple-h1`, `heading-level-skip`, `before-first-h1`)와 단순 표의 `scope` 누락(`table-th-no-scope`), alt 끝의 불필요한 단어(`alt-redundant-word`)를 결함이 아닌 수동 확인(`review`)으로 보고합니다. `strict`의 axe Best Practice 규칙도 `review`입니다.

#### 점검 강도 프리셋 (`--profile` / `config.profile`)

| 값 | 설명 | 활성 Auditor 및 옵션 |
|---|---|---|
| `quick` | 빠른 점검 (핵심 3종) | `axe`, `heading-title`, `kwcag-dom` |
| `standard` *(기본)* | **표준 (KWCAG 2.2 기본 6종)** | `markup`, `axe`, `heading-title`, `target-size`, `kwcag-dom`, `keyboard-focus` |
| `thorough` | 심사 대비 정밀 | 위 6종 + `contrast` 픽셀 실측 + `includeStates` (`:focus` 명도) + `expandTabs` (비활성 탭 확장) |

> 프리셋을 지정한 뒤에도 `--checks`나 개별 옵션(`--with-contrast`, `--expand-tabs` 등)으로 세부 항목을 덮어쓸 수 있습니다.

### 3. Node.js API / Playwright CI 연동

```js
const { runSuite, discoverUrls, startUiServer, reporters, schema } = require('kwcag-a11y-audit');

async function main() {
  const result = await runSuite({
    baseUrl: 'http://localhost:3000',
    urls: ['/', '/about', '/contact'],
    standard: 'kwcag22', // 'kwcag22' | 'wcag21a' | 'wcag22aa' | 'strict'
    profile: 'thorough', // 'quick' | 'standard' | 'thorough'
    viewports: {
      desktop: { width: 1400, height: 900 },
      mobile: { device: 'iPhone 12' },
    },
    async beforeAudit(page) {
      const closeBtn = page.locator('.intro-modal-close');
      if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
    },
    options: {
      failOn: 'defect',
    },
  });

  reporters.writeReports(result, {
    outputDir: './a11y-results',
    formats: ['json', 'markdown', 'html'],
  });

  if (schema.shouldFail(result, 'defect')) {
    process.exitCode = 1;
  }
}

main();
```

## 내장 Auditor 목록

실행기는 `order` 및 `dependsOn`에 따라 읽기 전용 점검 → 픽셀 측정 → 동적 조작 순으로 자동 정렬해 실행합니다.

| ID | 실행 순서 | 기본 활성 | 지원 뷰포트 | KWCAG 2.2 / WCAG | 주요 점검 내용 |
|---|---:|:---:|---|---|---|
| `markup` | 10 | 예 | `desktop` | 32-1 (4.1.1) | Nu HTML Checker(`vnu-jar`) 문법 오류(미닫힘·중첩·중복속성·중복ID), 비인쇄 제어문자, 런타임 중복 ID |
| `axe` | 20 | 예 | `desktop`, `mobile` | 다수 (WCAG 2.1 AA) | axe-core 자동 위반(`defect`) 및 수동 확인(`review`) 수집 |
| `heading-title` | 30 | 예 | `desktop`, `mobile` | 18-1, 18-2 | h1~h6 계층·건너뜀·빈 헤딩 + 페이지별 `<title>` 검증 + `postSuite` 교차 페이지 `<title>` 중복 검출 |
| `target-size` | 40 | 예 | `desktop`, `mobile` | 12-1 (2.5.8) | PC 대각선(22.68px) / 모바일(24×24px) 조작영역, 숨김 checkbox/radio `<label>`·`::before`/`::after` 측정 |
| `kwcag-dom` | 50 | 예 | `desktop`, `mobile` | 1-1, 1-6, 3-1·2, 5-1, 6-1·2, 10-1, 19-1, 23-1, 26-1·3, 29-1 | 표 caption/scope, 활성 탭·STEP 상태, 반복 모호 링크, CSS 숨김 새 창 안내, readonly 달력, 감각 지시어, 미디어·첨부 인벤토리 |
| `contrast` | 70 | 옵션 (`--with-contrast`) | `desktop`, `mobile` | 8-1 (1.4.3) | `axe` `color-contrast` incomplete 대상 3-스크린샷 픽셀 실측(배경 이미지·그라디언트·폼 컨트롤·`:focus` 상태) |
| `keyboard-focus` | 90 | 예 | `desktop` | 4-1, 10-1, 11-1·2·3, 17-2, 26-3 | 비초점 클릭 요소, Tab 순회 포커스링/명도/숨김 초점/역행, 반응형 폭 건너뛰기, `select` ArrowDown, 팝업 초점 트랩·복귀 |

## 설정 파일 (`a11y.config.js`)

전체 예시는 [examples/a11y.config.example.js](./examples/a11y.config.example.js)를 참고하세요.

### 인증 전략 (`auth`)

- `type: 'none'`: 비로그인 점검 (기본값)
- `type: 'storageState'`: Playwright `storageStatePath` JSON 주입 (`.auth/` 등 `.gitignore` 경로 권장). `phase: 'pre-login'` URL은 항상 먼저, 로그인 정보 없이 점검
- `type: 'custom'`: `async login(page, context)` 콜백 실행 (인증 완료 후 Read-Only Guard 활성화). `isLoggedOut(url, html)`로 세션 만료 리다이렉트 감지 가능

### Read-Only Guard (`options.readOnlyGuard`)

- `'strict'` (기본값): 인증 완료 후 비허용 `POST`/`PUT`/`DELETE`/`PATCH` 요청 차단(페이지가 연 새 창·새 탭 포함) + 동적 점검(`keyboard-focus`, `expandTabs`) 중 폼 제출 차단 (`options.allowPostUrlPatterns`로 조회용 POST 예외 허용 가능)
- `'navigation-only'`: 네비게이션 요청의 상태 변경 메서드만 차단
- `'off'`: 네트워크/폼 차단 비활성화

## CLI 옵션

```text
Usage:
  kwcag-audit <url|urls.txt> [options]
  kwcag-audit --config <path> [options]
  kwcag-audit discover <url> [discover-options]
  kwcag-audit ui [ui-options]
  kwcag-audit install-browser

Options:
  -c, --config <path>          설정 파일 경로 (.js | .json)
  --scenario <id>              설정 파일의 다단계 시나리오만 실행 (여러 번 지정 가능)
  --dry-run                    --scenario와 함께: 실행하지 않고 단계와 허용한 쓰기 요청만 출력
  --sitemap <url-or-path>      sitemap.xml URL 또는 로컬 XML 경로에서 대상 URL 로드
  --max-urls <n>               sitemap에서 수집할 최대 URL 수
  --baseline <path>            이전 JSON 리포트 경로 (신규 결함 기준 CI 게이트 및 diff)
  --base-url <url>             상대 경로 결합용 기본 URL
  -o, --out <dir>              리포트 출력 디렉터리 (기본: ./a11y-results)
  --desktop                    desktop 뷰포트 실행
  --mobile                     mobile 뷰포트 실행
  --all-viewports              설정된 모든 뷰포트 실행
  --device <name>              Playwright 모바일 디바이스명 (기본: iPhone 12)
  --standard <level>           규격 수준: kwcag22 | wcag21a | wcag22aa | strict (기본: kwcag22)
  --profile <name>             점검 강도 프리셋: quick | standard | thorough (기본: standard)
  --checks <list>              실행할 auditor 목록 (쉼표 구분)
  --format <list>              리포트 포맷: json,markdown,html (기본: json,markdown)
  --fail-on <level>            실패 종료코드(1) 기준: defect | review | none
  --timeout <ms>               페이지 탐색 타임아웃 (기본: 30000)
  --expand-tabs                비활성 탭 클릭 후 숨김 DOM 추가 점검
  --with-contrast              contrast 픽셀 명도 대비 auditor 활성화
  --include-states             contrast 점검 시 :focus 상태 포함
  --read-only-guard <mode>     strict | navigation-only | off
  --quiet                      진행 로그 생략
  -v, --version                버전 출력
  -h, --help                   도움말 출력

Discover Options (kwcag-audit discover <url>):
  -o, --out <file>             발견된 URL 목록을 urls.txt 파일로 저장
  --depth <n>                  동일 출처 링크 탐색 깊이 (기본: 1)
  --max-urls <n>               최대 수집 URL 수 (기본: 50)
  --sitemap <url-or-path>      sitemap.xml URL 추가 병합
  --timeout <ms>               페이지 탐색 타임아웃 (기본: 30000)
  --read-only-guard <mode>     strict | navigation-only | off
  --json                       탐색 결과를 JSON으로 출력
  --quiet                      진행 로그 생략

Web UI Options (kwcag-audit ui):
  -c, --config <path>          설정 파일의 시나리오를 UI에서 실행 (로컬 호스트 전용)
  -p, --port <n>               서버 포트 (기본: 3100)
  --host <addr>                바인딩 호스트 (기본: 127.0.0.1)
  -o, --out <dir>              리포트 저장/히스토리 폴더 (기본: ./a11y-results)
  --open                       기본 브라우저 자동 열기
```

### 종료 코드

- `0`: 점검 완료 및 `failOn` 임계치 미초과
- `1`: `failOn` 임계치 초과 또는 전체 페이지 실행 실패(`FAILED`)
- `2`: CLI 인자 또는 설정 오류

## 표준 Issue 스키마

```json
{
  "auditor": "target-size",
  "ruleId": "mobile-target-size",
  "kwcag": ["12-1"],
  "wcag": ["2.5.8"],
  "severity": "defect",
  "viewport": "mobile",
  "url": "https://example.com/form",
  "selector": "input#score",
  "message": "모바일 조작영역 크기가 최소 기준(24×24px) 미만입니다 (20×20px, 대각선 28.3px).",
  "evidence": {
    "width": 20,
    "height": 20,
    "diagonal": 28.3,
    "minPx": 24,
    "viaLabel": false
  }
}
```

## 커스텀 Auditor 플러그인

`a11y.config.js`의 `plugins` 배열에 파일 경로 또는 auditor 객체를 등록하거나, Node API에서 `auditors.registerAuditor()`로 등록할 수 있습니다.

```js
// a11y.config.js
module.exports = {
  baseUrl: 'http://localhost:3000',
  sitemap: {
    url: 'http://localhost:3000/sitemap.xml',
    include: [/\/docs\//],
    exclude: [/\/admin\//],
    maxUrls: 50,
  },
  plugins: ['./plugins/custom-lang-auditor.js'],
  options: {
    baseline: './a11y-baseline.json',
    failOn: 'defect',
  },
};
```

```js
// plugins/custom-lang-auditor.js
module.exports = {
  id: 'custom-meta-check',
  order: 60,
  supportedViewports: ['desktop', 'mobile'],
  mutatesPage: false,
  async auditPage({ page, url, viewport }) {
    const lang = await page.evaluate(() => document.documentElement.lang);
    return {
      issues: lang
        ? []
        : [{
          ruleId: 'missing-html-lang',
          kwcag: ['25-1'],
          wcag: ['3.1.1'],
          severity: 'defect',
          viewport,
          url,
          selector: 'html',
          message: '<html lang> 속성이 누락되었습니다.',
        }],
    };
  },
};
```

## 테스트 실행

Node.js 내장 테스트 러너(`node --test`)와 로컬 HTML 픽스처 서버로 단위·통합 테스트를 실행합니다.

```bash
npm run test:unit
npm run test:integration
npm test
```

## 변경 이력

버전별 주요 변경 사항은 [CHANGELOG.md](./CHANGELOG.md)를 참고하세요.

## 라이선스

MIT
