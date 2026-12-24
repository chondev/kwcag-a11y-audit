# Changelog

이 프로젝트의 주요 변경 사항은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 형식을 따르며, 버전은 [Semantic Versioning](https://semver.org/lang/ko/) 기준으로 관리합니다.

## [0.5.0] - 2026-12-24

### Added
- 리포트에 화면 이름(`urls[].name`)을 주소와 함께 표시. JSON 페이지 결과에도 선택 항목 `name` 추가
- axe가 판단하지 못한 글자의 픽셀 실측 결과(측정한 글자 수, 통과 여부)를 해당 `color-contrast` 이슈에 표시. JSON에는 `auditorMeta.contrast.axeTargets`로 추가하며, 이슈의 심각도는 `review`로 유지

### Changed
- HTML·Markdown 리포트에서 규칙·선택자·내용이 같은 이슈를 한 줄로 묶고 해당 화면 목록을 펼쳐 볼 수 있게 변경. JSON의 이슈 목록·건수와 기준선 비교는 그대로 유지

### Fixed
- 표시하지 않는 항목이 있을 때 리포트의 항목 번호가 건너뛰던 문제 수정
- 오류 문구에 Playwright의 터미널 색상 코드가 섞여 나오던 문제 수정
- 서버가 응답하지 않는 화면이 있으면 제한 시간이 지나도 점검이나 화면 탐색이 끝나지 않던 문제 수정
- macOS에서 점검할 때 `<select>` 방향키 조작으로 생기는 이동·제출(`select-arrow-focus-jump`)을 찾지 못하던 문제 수정
- 로컬 웹 UI의 긴 저장 경로와 리포트 목록 표가 모바일 화면 밖으로 넘치던 문제 수정

## [0.4.2] - 2026-12-23

### Changed
- Playwright를 1.66으로, `vnu-jar`를 26.12.22로 업데이트. 업데이트 후 브라우저가 없다는 안내가 나오면 `npx kwcag-audit install-browser`를 다시 실행
- 버전 태그를 푸시하면 테스트 후 npm에 자동으로 공개

## [0.4.1] - 2026-12-22

### Added
- `kwcag-audit install-browser`: 이 도구가 쓰는 Playwright 버전에 맞는 Chromium 설치. `npx`로 바로 실행할 때 다른 버전의 브라우저가 설치되는 문제 방지
- npm 설치·업데이트 안내와 패키지의 저장소·문의 주소

## [0.4.0] - 2026-12-22

### Added
- **다단계 시나리오 점검 (`--scenario`)**: 본인인증·신청서 작성처럼 주소만으로 열 수 없는 화면을 설정 파일의 `scenarios` 단계로 이동하며 내장 점검기로 점검
  - 로컬 또는 `allowedHosts`에 적은 호스트에서만 실행하고, 단계별 `allow`에 적은 쓰기 요청만 정해진 횟수까지 허용. 실패 시 재시도 없이 중단
  - `{ env: '이름' }`으로 받은 값과 주민등록번호 형식을 리포트·로그에서 가림
  - 도착 확인(`expect`)에 `selector`나 `text`를 요구해, 같은 주소의 에러 화면을 정상 화면으로 점검하지 않음
  - 실패 사유에서 외부 호스트로 가는 차단 요청(통계 수집 등)을 따로 구분해 표시
  - `--dry-run`으로 요청을 보내지 않고 단계와 허용한 쓰기 요청을 미리 확인
- **로컬 웹 UI에서 시나리오 실행 (`kwcag-audit ui --config <path>`)**: 실행할 단계와 쓰기 요청을 확인한 뒤 실행. 로컬 주소에서만 사용 가능
- 페이지 결과에 선택 항목 `scenario`(`id`, `step`, `name`) 추가
- HTML 리포트의 점검 페이지 목록에 오류 사유 표시

### Fixed
- 로컬 웹 UI가 점검을 다 마치지 못한 경우(`PARTIAL`/`FAILED`)에도 "점검 완료"로 표시하던 문제 수정
- 로컬 웹 UI의 체크박스를 모바일 최소 조작 크기(24×24px)로 확대

### Security
- 로컬 웹 UI가 다른 웹사이트에서 보낸 요청과 로컬이 아닌 `Host`의 요청을 거부하고, 다른 페이지 안에 삽입되지 않도록 변경

## [0.3.0] - 2026-12-22

### Fixed
- HTML 리포트의 접근성 결함 수정: 가로 스크롤 표·예시 코드의 키보드 스크롤 지원, 이슈 선택 체크박스와 URL 링크를 24×24px 이상으로 확대, AI 프롬프트 복사 버튼의 접근성 이름을 보이는 글자와 일치
- **검사하지 못한 항목을 정상으로 집계하던 문제 수정**:
  - 다른 점검기가 건너뛰어져 페이지가 `PARTIAL`이어도 페이지 간 `<title>` 중복 검사에 포함
  - `rules.ajaxContainers` 영역이 채워지지 않은 경우와 `--expand-tabs` 재점검이 실패한 경우를 `PARTIAL`(종료 코드 `1`)로 집계
  - 명도 대비를 측정하지 못한 요소와 사유를 `contrast-unmeasured`로, `vnu` 검사 중단을 `markup-check-truncated`(수동 확인)로 보고
  - 해시 라우트(`#/a` → `#/b`) 이동 시에도 서버 응답 원문으로 마크업을 검사하고 HTTP 상태를 유지
- **Read-Only Guard 적용 범위 확대**: 점검 대상 페이지가 연 새 창·새 탭의 쓰기 요청도 차단
- **로그인 전 화면 점검**: `pre-login` URL을 항상 먼저, `storageState` 없이 점검하고 로그아웃 감지에서 제외
- **KWCAG 매핑**: 기본 언어 표시(WCAG 3.1.1)를 `25-1`로 정정
- **Baseline**: 마크업 결함을 줄 번호 대신 코드 조각으로 비교해, 줄 이동만으로 신규 결함이 되지 않도록 수정
- **확정 결함(`defect`) 판정 기준 조정** (이전 리포트와 결함 건수가 달라질 수 있음):
  - 오탐 제거: 날짜와 무관한 `readonly` 칸(`id="width"` 등), `credit`·`editorial`이 포함된 URL의 수정 화면 오인, `::before`/`::after` 초점 표시, 라벨에 초점 표시가 있는 투명 파일 입력
  - 항상 수동 확인(`review`): `readonly-date-input`, `slider-aria-live`, `dialog-esc-not-closed`, `state-active-missing`, axe 모범 사례(`best-practice`) 규칙
  - 조건부 수동 확인: 모달이 아닌 팝업의 `dialog-focus-escaped`, 내부에 링크·버튼이 있는 `noninteractive-onclick`, `aria-label` 등으로 이름을 제공한 표의 `table-missing-caption`
  - `wcag21a`·`wcag22aa`에서는 `no-h1`, `multiple-h1`, `heading-level-skip`, `before-first-h1`과 단순 표의 `table-th-no-scope`를 `review`로 보고 (`kwcag22`·`strict`는 `defect` 유지)
- **반복 모호 링크(`duplicate-ambiguous-link`)**: 주변 문맥으로 목적을 알 수 있으면 허용되므로 확정 결함에서 수동 확인(`review`)으로 변경
- `--profile=thorough --checks=...` 사용 시 지정하지 않은 `contrast`가 추가되던 문제 수정
- 수동 확인용 미디어·첨부·이미지 목록을 JSON 리포트(`auditorMeta['kwcag-dom'].inventory`)에 포함

### Added
- **이미지 alt의 불필요한 단어 점검** (`img`, `input[type="image"]`). 이미지 속 글자는 판독하지 않으므로 결과는 이미지를 보면서 확인해야 함
  - `alt-meaningless`(결함): 파일명이나 `이미지`·`로고`처럼 종류만 적은 alt
  - `alt-redundant-word`(`kwcag22`·`strict`는 결함, `wcag21a`·`wcag22aa`는 수동 확인): `이미지`·`버튼`·`로고`·`아이콘`·`섬네일` 및 같은 뜻의 영문으로 끝나는 alt
  - `alt-quality-suspect`(수동 확인): `사진`·`그림`·`배너`·`CI`·`BI`로 끝나거나 안내 문구가 있는 alt. 단어가 중간에 있는 경우는 더 이상 보고하지 않음
- HTML 리포트의 이슈 상세 탐색에 `visually-hidden` 클래스 공통 예시(CSS·사용 예, 코드 복사)를 추가. 해당 클래스를 쓰는 해결 가이드가 있을 때만 접힌 상태로 한 번 표시

### Changed
- 해결 가이드 예시 코드와 HTML 리포트·웹 UI의 시각적 숨김 클래스명을 `sr-only`에서 `visually-hidden`으로 통일 (점검 대상 페이지의 `sr-only`·`blind` 인식은 유지)

### Removed
- 설정해도 동작에 영향이 없던 `options.concurrency`와 `rules.externalUrlPatterns` 옵션 제거 (기존 설정 파일에 남아 있어도 무시됨)

## [0.2.1] - 2026-12-18

### Fixed
- **일부 점검기 누락 및 0건 실행 집계 정합성 강화**:
  - `markup,axe` 실행 시 Java 미설치 등 preflight/의존성 사유로 일부 점검기가 건너뛴 경우 `COMPLETED` 대신 `PARTIAL`(CLI 종료 코드 `1`)로 정확히 집계
  - `--mobile --checks=markup`처럼 요청한 뷰포트에서 실행된 점검기가 0건인 경우 `FAILED / NO_RESULTS`(CLI 종료 코드 `1`)로 집계 (멀티 뷰포트에서 다른 점검기가 정상 실행되는 경우는 `COMPLETED` 유지)
- **`beforeAudit` 해시 변경 시 원본 HTML(`rawHtml`) 유지**: 메인 프레임의 실제 HTTP 문서 네비게이션 응답 여부를 기준으로 판단해, 훅 안에서 `#dialog` 등 해시만 변경해도 최초 서버 응답 원문을 `vnu`에 유지 전달하고 실제 문서 이동 시에는 새 문서 원문을 전달
- **WCAG 2.5.8 간격 예외 기하 판정 보완**: 중심 거리(`24px`)만 비교하던 근사식을 보완해, 소형 타겟 중심의 지름 `24px`(반지름 `12px`) 원이 인접 타겟의 실제 바운딩 박스와 교차하는 경우(`edgeDist < 12px`) 및 인접 소형 타겟 원과 교차하는 경우(`centerDist < 24px`)를 모두 정확히 판정

## [0.2.0] - 2026-12-18

### Added
- **로컬 웹 UI 모드 (`kwcag-audit ui`)**: 외부 npm 의존성 없이 Node.js 내장 `http` + SSE 기반으로 화면 탐색, URL 선택, 실시간 진행률, HTML/MD/JSON 리포트 열람 및 히스토리 조회 지원 (`127.0.0.1` 기본 바인딩, 단일 실행 락, 안전한 선언형 사전 동작 `click`/`wait` 포함)
- **SPA 2단계 화면 탐색 (`kwcag-audit discover`)**: `<a href>`·해시 라우트·`sitemap.xml`·Vue 2/3 Router 중첩 정적 라우트 자동 수집, 동적 파라미터(`:id`, `*`) 주석 분리, React CSR 수동 보완 안내 및 `urls.txt` 출력
- **사전/사후 페이지 훅 (`beforeAudit` / `afterAudit`)**: 전역 및 URL 항목별 사전 동작 후 DOM 점검 지원
- **검증 수준 및 점검 강도 프리셋**: 규격 수준(`--standard`: `kwcag22`, `wcag21a`, `wcag22aa`, `strict`)과 점검 강도(`--profile`: `quick`, `standard`, `thorough`)를 CLI·설정·리포트·로컬 웹 UI에 통합
- **HTML 리포트 해결 가이드 & 예시 코드**: AI 없이 60+ 내장/빈출 WCAG 규칙과 실제 `evidence`를 결합한 수정 전/후(Before/After) 예시 코드(기본 접힘 `<details>` + `file://` 호환 원클릭 복사 버튼)
- **HTML 리포트 AI 에이전트 프롬프트 복사**: 건바이건 복사, 체크박스 선택 복사, 필터 일괄 복사(동일 URL·규칙 자동 그룹핑 및 `maxGroups` 상한 적용)
- **고정 이슈 번호(`#1`~`#N`) & 리포트 UX 개선**: HTML·Markdown 간 동일한 이슈 번호, `#N` 정확 검색, 안전한 `http(s)` 클릭 링크, 심각도별 색상 카드·배지, 모바일 반응형 카드 레이아웃

### Fixed
- **실행 실패·누락 집계 및 종료 코드 정합성 강화**:
  - 알 수 없는 점검기 이름 오타 시 설정/실행 단계에서 오류(종료 코드 `2`)로 즉시 거부
  - HTTP 4xx/5xx 응답, auditor 런타임 예외, 요청한 점검기가 1건도 실행되지 못한 경우를 `PARTIAL`/`FAILED` 및 `NO_RESULTS`(종료 코드 `1`)로 정확히 집계
  - `collectDomIdsInPage`를 `Map` 기반으로 변경해 `id="constructor"` 등 프로토타입 키 충돌 방지
- **`beforeAudit` 사용 시 원본 HTML(`rawHtml`) 유지**: 훅이 동일 URL 내에 머무르는 경우 `vnu` 문법 검사에 브라우저 보정 DOM 대신 서버 응답 원문을 유지 전달
- **`target-size` 규격 태그 및 WCAG 2.5.8 간격 예외 정합**: 단독 20×20px 요소처럼 WCAG 2.5.8 간격 예외를 충족하는 항목에 `wcag: ['2.5.8']` 오기입 제거, `--standard=wcag22aa`/`strict`/`wcag21a`별 판정 일치
- **실사이트 검증 오탐 개선**:
  - 활성 모달 뒤 `aria-hidden="true"` 배경의 표(`table-hidden-caption`) 및 `<h1>`(`no-h1`) 오탐 제거
  - 커스텀 숨김 라디오/체크박스의 형제 `<label for>` 포커스링 인식(`hidden-focus-target` 오탐 제거)
  - 이중 포커스링 `box-shadow` halo 인식 및 `CSSTransition.finish()`로 전환 완료 후 포커스 대비 측정
  - 건너뛰기 링크(`#content`) `Enter` 후 다음 `Tab` 진입 검증 및 `body` 초점 초기화 보정
  - 2단 컬럼 레이아웃의 자연스러운 좌→우 초점 이동을 `focus-order-jump` 오탐에서 제외
- **한글화 보강**: `axe-core` 한국어 로케일, `vnu` 마크업/CSS 오류 메시지, 리포트 UI·상태·요약 전면 한글화
- **접근성 가이드 품질 개선**: `aria-required-attr` 복사 예시를 키보드(`Space`)로 즉시 동작하는 네이티브 `<input type="checkbox">` + `<label>` 패턴으로 교체

## [0.1.0] - 2026-12-17

### Added
- **CLI & Node.js 라이브러리 기반 구축**: 단발 URL·`--config` 실행, Playwright 공유 페이지 세션, 크래시 자동 복구
- **KWCAG 2.2 특화 7종 내장 Auditor**: `markup`, `axe`, `heading-title`, `target-size`, `kwcag-dom`, `contrast`, `keyboard-focus`
- **표준 결과 스키마(`1.0.0`) & 리포터 3종**: JSON, Markdown, 오프라인 단일 HTML 리포트
- **안전 및 CI 확장**: 인증(`none` / `storageState` / `custom`) 이후 활성화되는 Read-Only Guard, `--expand-tabs`, `--baseline` 신규 결함 CI 게이트, `sitemap.xml` 로더, 커스텀 `plugins`, MIT 라이선스 및 GitHub Actions CI(Node 20/22/24)

[0.4.2]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.4.2
[0.4.1]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.4.1
[0.4.0]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.4.0
[0.3.0]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.3.0
[0.2.1]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.2.1
[0.2.0]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.2.0
[0.1.0]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.1.0
