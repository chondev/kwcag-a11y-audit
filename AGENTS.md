# AGENTS.md

`kwcag-a11y-audit` 저장소에서 작업하는 AI 에이전트 및 기여자를 위한 공통 지침입니다. 기능 개요와 사용법은 `README.md`, 버전별 변경 이력은 `CHANGELOG.md`를 참고합니다.

## Project Structure

- `bin/kwcag-audit.js`: CLI 진입점 (`audit`, `discover`, `ui`)
- `src/config/`: 기본 프리셋(`STANDARDS`, `PROFILES`), 설정·URL 목록·`sitemap.xml` 로더
- `src/core/`: 브라우저 세션, 인증, Read-Only Guard, `page-runner`, `discover`, 표준 `schema`, `baseline` 비교
- `src/auditors/`: 내장 7종 점검기 (`markup`, `axe`, `heading-title`, `target-size`, `kwcag-dom`, `contrast`, `keyboard-focus`) 및 레지스트리
- `src/reporters/`: JSON·Markdown·단일 파일 오프라인 HTML 리포터, 해결 가이드(`remediation-guides.js`), AI 에이전트 프롬프트 빌더(`agent-prompt.js`)
- `src/ui/`: 무의존성 로컬 웹 UI (`server.js`, `job-manager.js`, `render-ui.js`)
- `test/`: `test/unit/*.test.js`, `test/integration/*.test.js` (`node:test` 기반)

## Design & Coding Invariants

- **런타임 및 스타일**: Node.js 20+ CommonJS, 2-space 들여쓰기, kebab-case 파일명.
- **의존성 최소화**: 웹 UI(`src/ui/`)와 리포터는 외부 런타임 프레임워크·CDN 없이 Node 내장 모듈과 바닐라 JS/CSS로 동작해야 합니다.
- **오프라인 HTML 리포트**: 생성된 HTML은 외부 요청 없이 `file://` 환경에서도 필터링·검색·예시 코드 복사·에이전트 프롬프트 복사가 동작해야 합니다.
- **안전 및 정합성**:
  - Read-Only Guard의 기본 차단 동작(인증 후 비허용 쓰기 요청·폼 제출 차단)과 웹 UI의 로컬 바인딩(`127.0.0.1`)·경로 이탈 방지를 약화하지 않습니다.
  - 요청한 점검기의 실행 오류·preflight 누락·0건 실행은 `COMPLETED / NO_ISSUES`로 숨기지 않고 `PARTIAL` / `FAILED`와 비정상 종료 코드(`1`)로 집계합니다.
  - `beforeAudit`가 같은 문서 내에 머무르면(해시 변경 포함) `vnu` 마크업 검사에 최초 서버 응답 원문(`rawHtml`)을 유지합니다.
  - 로컬 웹 UI(`src/ui/render-ui.js`) 변경 시 자체 KWCAG 2.2 접근성 점검 0결함을 유지합니다.

## Public Repository & Security Boundaries

- 이 저장소는 **공개(public) 오픈소스 프로젝트**입니다. 특정 기관명, 내부 도메인/IP, 자격 증명, 사설 테스트 결과(`a11y-results/`)를 코드·테스트·문서·커밋 메시지에 포함하지 않습니다.
- 실사이트 검증 결과물은 `.gitignore` 대상인 `a11y-results/` 아래에만 둡니다.
- 외부 저장소나 다른 워크스페이스 파일을 임의로 참조·수정하지 않습니다.

## Verification & Release

- 테스트 실행: `npm test` (단위만: `npm run test:unit`, 통합만: `npm run test:integration`). 통합 테스트에는 Playwright Chromium과 `markup` 검증용 Java 17+가 필요합니다.
- 버그·오탐 수정이나 새 기능 추가 시 해당 동작을 고정하는 단위 또는 통합 회귀 테스트를 함께 추가합니다.
- 커밋 메시지는 짧은 명령형 Conventional Commits(`feat:`, `fix:`, `docs:`, `chore:`)를 사용합니다.
- 버전 릴리스 시 `package.json`, `package-lock.json`, `CHANGELOG.md`를 함께 갱신하고 annotated tag(`vX.Y.Z`)를 사용합니다.
- `vX.Y.Z` 태그를 푸시하면 `.github/workflows/publish.yml`이 테스트 후 npm에 **자동 공개**합니다. 공개한 버전은 되돌리거나 같은 번호로 다시 올릴 수 없으므로, `main`의 CI 통과를 확인한 뒤 태그를 푸시합니다. npm 설정이 파일 이름을 참조하므로 워크플로 파일 이름을 바꾸지 않습니다.
