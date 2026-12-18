# Changelog

이 프로젝트의 주요 변경 사항은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 형식을 따르며, 버전은 [Semantic Versioning](https://semver.org/lang/ko/) 기준으로 관리합니다.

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

[0.2.1]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.2.1
[0.2.0]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.2.0
[0.1.0]: https://github.com/chondev/kwcag-a11y-audit/releases/tag/v0.1.0
