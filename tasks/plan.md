# 구현 계획: 스플래시 얼라이언스 (Splash Alliance) — V1

기준 스펙: [SPEC.md](../SPEC.md)
기준 의도 문서: [docs/intent/splash-alliance.md](../docs/intent/splash-alliance.md)
구현 에이전트: `Claude Opus 5.5`
에셋 생성 모델: `나노바나나3(nb3)` & `GPT Image(gpt-image)`

## 개요

90년대 패키지 게임 **재기드 얼라이언스(Jagged Alliance)**를 워터파크 물총 용병 스커미시로 오마주한 1일 컷 웹 데모(공용 4인 용병 풀에서 아군 2 vs 라이벌 2 드래프트, 중복 출전 금지)를 구축한다. 수동 도트 리터칭 없는 자동 에셋 후처리 파이프라인(`scripts/process-assets.mjs`)과 개발자 전용 스프라이트/에셋 뷰어(`/viewer.html`)를 먼저 세워 나노바나나3와 GPT Image 결과물을 검수하고, `assets/selection.json`으로 선별한 최종 1벌만 프로덕션 빌드에 싣는다.

## 아키텍처 결정

- **순수 시뮬레이션과 Canvas/DOM 분리:** `src/game/{roster,iso,mapData,pathfinding,combat,ai,state}.ts`에는 DOM 및 Canvas API를 일절 임포트하지 않아 Vitest로 규칙을 결정론적으로 빠르게 검증한다.
- **단일 런타임 매니페스트 계약 (`public/assets/manifest.json`):** 게임(`index.html`)과 개발자 전용 뷰어(`viewer.html`)가 동일한 매니페스트와 `src/assets/spriteRenderer.ts`를 공유하므로, 뷰어에서 통과한 스프라이트가 전장에서도 동일하게 렌더링된다.
- **플레이스홀더 우선 1일차 플레이 가능 구조:** `scripts/generate-placeholders.mjs`가 용병 4명(`REX`, `VIX`, `KAI`, `BRUNO`), 초상화 4장, 타일 3종, 프롭 5종, `fx_splash` 플레이스홀더를 먼저 생성해 AI 원본 투입 전에도 전체 파이프라인·뷰어·2vs2 전투를 즉시 검증할 수 있다.
- **Node(`sharp`) 기반 제로-리터칭 자동 정규화:** 배경 제거(스마트 알파 / 경계 플러드필 + 마젠타 프린지 제거), 그리드 슬라이싱(5×4 통합 시트 및 동작별 스트립 모두 지원), 최근접 이웃 축소, 발 앵커(`anchorY`) 정렬, 2:1 아이소메트릭 마름모 마스크를 `scripts/process-assets.mjs`에 집중시킨다.
- **팀 무관 고유 용병 스프라이트 + 발밑 링 피아 식별:** 4명 중 누구든 아군·라이벌로 출전하므로 캐릭터 자체는 고유 의상·물총 실루엣을 유지하고, 전장에서는 시안/에메랄드(아군) vs 크림슨/오렌지(라이벌) 발밑 링과 미니 건조도 바로 팀을 구분한다.
- **프로덕션 빌드 격리:** `viewer.html`은 `npm run dev`에서만 서빙하고, `npm run build` 시 Rollup 진입점을 `index.html`로 제한하며 `dist/assets/candidates/`를 제거한다.
- **한글 문서·커밋 및 코드 주석 전면 금지:** `AGENTS.md` 규칙에 따라 모든 문서·커밋은 한글로 작성하며 코드·테스트·스크립트 파일에는 주석을 일절 작성하지 않는다.

## 의존성 그래프

```text
태스크 1: Vite + TypeScript + Vitest + ESLint 초기 구성
  │
  ├── 태스크 2: 매니페스트 계약 및 플레이스홀더 픽셀 생성기 (용병 4명·타일·프롭·FX)
  │     │
  │     ├── 태스크 3: 제로-리터칭 자동 후처리 파이프라인 (process-assets.mjs + 감사 리포트)
  │     │
  │     └── 태스크 4: 공용 픽셀 스프라이트 및 대각선 좌우반전 렌더러
  │           │
  │           ├── 태스크 5: 개발자 전용 뷰어 핵심 (용병 4명 애니메이션 + 5×5 타일 이음새)
  │           │     └── 태스크 6: 개발자 전용 뷰어 확장 (프롭 Y-정렬 + NB3 vs GPT 비교)
  │           │
  │           └── 태스크 10: Y-정렬 아이소메트릭 전투 렌더러 + FX + 2인 라이벌 AI
  │                 ▲
  └── 태스크 7: 4인 공용 용병 풀, 2vs2 중복 방지 드래프트 및 12×12 아이소메트릭 맵 수학
        │
        ├── 태스크 8: AP 길찾기, 방향성 엄폐, 사격 전투 및 2vs2 턴 상태 머신
        │     │
        │     ├── 태스크 9: 타이틀 화면 및 90년대 JA A.I.M. 4인 용병 고용 화면
        │     │
        │     └── 태스크 10: Y-정렬 아이소메트릭 전투 렌더러 + FX + 2인 라이벌 AI
        │           │
        │           └── 태스크 11: 90년대 JA 2인 초상화 HUD, 임무 결과 및 프로덕션 빌드 격리
```

## 태스크 목록 요약

각 태스크의 상세 수락 기준, 검증 명령어, 대상 파일은 [tasks/todo.md](./todo.md)에서 관리한다.

### Phase 1: 프로젝트 기반 및 제로-리터칭 에셋 파이프라인
- [x] 태스크 1: Vite + TypeScript + Vitest + ESLint 프로젝트 초기 구성
- [x] 태스크 2: 에셋 매니페스트 계약 및 플레이스홀더 픽셀 생성기 구현
- [x] 태스크 3: 제로-리터칭 자동 에셋 후처리 파이프라인(`process-assets.mjs`) 구현

### 체크포인트 1: 기반 및 파이프라인 검증
- [x] `npm run assets:placeholders && npm run assets:process` 정상 완료
- [x] `npm test`, `npm run typecheck`, `npm run lint` 통과 및 코드 주석 0건 확인

### Phase 2: 공용 스프라이트 렌더러 및 개발자 전용 에셋 뷰어
- [x] 태스크 4: 공용 픽셀 스프라이트 및 대각선 좌우반전 렌더러 구현
- [x] 태스크 5: 개발자 전용 뷰어 핵심 구현 (용병 4명 애니메이션 + 5×5 타일 이음새)
- [x] 태스크 6: 개발자 전용 뷰어 확장 (프롭 Y-정렬 + NB3 vs GPT Image 비교 패널)

### 체크포인트 2: 개발자 에셋 검수 게이트
- [x] `/viewer.html`에서 용병 4명(`SE`/`NE` + 반전 `SW`/`NW`, 5동작), 타일, 프롭, 비교 패널 정상 동작
- [x] 전체 테스트·타입체크·린트 통과

### Phase 3: 핵심 2vs2 전술 시뮬레이션 및 용병 고용 흐름
- [x] 태스크 7: 4인 공용 용병 풀, 2vs2 중복 방지 드래프트 및 12×12 아이소메트릭 맵 구현
- [x] 태스크 8: AP 길찾기, 방향성 엄폐, 물총 전투 및 2vs2 턴 상태 머신 구현
- [x] 태스크 9: 타이틀 화면 및 90년대 JA A.I.M. 4인 용병 고용 화면 구현

### 체크포인트 3: 핵심 시뮬레이션 및 드래프트 검증
- [x] 순수 게임 로직 테스트(`roster`, `iso`, `pathfinding`, `combat`) 100% 통과
- [x] 타이틀 → 4명 중 2명 고용(나머지 2명 라이벌, 중복 금지) → 전투 진입 흐름 정상 동작

### Phase 4: 아이소메트릭 전투, 라이벌 AI, 90년대 JA HUD 및 프로덕션 격리
- [x] 태스크 10: Y-정렬 아이소메트릭 전투 렌더러, 물줄기/물보라 FX 및 2인 라이벌 AI 구현
- [ ] 태스크 11: 90년대 JA 2인 초상화 하단 HUD, 임무 결과 화면 및 프로덕션 빌드 격리 검증

### 체크포인트 4: 최종 완료 (V1 출시 게이트)
- [ ] `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` 전체 통과
- [ ] `dist/`에 플레이 가능 데모와 `assets/active/`만 포함(`viewer.html`·`assets/candidates/` 제외)
- [ ] 브라우저에서 2vs2 전체 매치 플레이 완주 및 콘솔 오류 0건 확인

## 병렬화 기회

- **태스크 2 완료 후 병렬 가능:**
  - 스트림 A (에셋·검수): 태스크 3(`process-assets.mjs`) → 태스크 4 → 태스크 5 → 태스크 6
  - 스트림 B (전술 규칙): 태스크 7(`roster`·`iso`·`mapData`) → 태스크 8(`pathfinding`·`combat`·`state`) → 태스크 9(`hireScreen`)
- **순차 필수:** 태스크 10은 스트림 A(`spriteRenderer`)와 스트림 B(`state`·`combat`·`pathfinding`)를 통합하며, 이어서 태스크 11(HUD·결과 화면·프로덕션 격리)을 수행한다.
- **AI 에셋 병행 투입:** 체크포인트 2(개발자 뷰어) 통과 직후부터 `2 × nb3 + 2 × gpt-image` 캐릭터 및 타일·프롭 원본을 `assets/raw/`에 투입해 `npm run assets:process`와 `/viewer.html`로 병행 검수할 수 있다.

## 리스크 및 완화 전략

| 리스크 | 영향도 | 완화 전략 |
|---|---|---|
| AI 모델이 5×4 시트에서 프레임 중심이 어긋나거나 셀 경계선을 그려 넣음 | 높음 | `process-assets.mjs`에 셀 내측 여백 절단(inset), 동작별 스트립 폴백, `anchorY` 하단·가로 중심 자동 정렬을 내장하고 `/viewer.html` 어니언스킨으로 즉시 검증한다. |
| 크로마키/흰 배경 주변에 반투명 안티앨리어싱 테두리(halo)가 남음 | 높음 | 경계 시드 BFS 플러드필(허용 오차 조정 가능) + 1패스 마젠타 프린지 제거 + 알파 이진화를 자동 적용하고 프롭 알파 프린지 인스펙터로 검증한다. |
| 아이소메트릭 바닥 타일 타일링 시 모서리 이음새가 드러남 | 중간 | `process-assets.mjs`에서 정확한 2:1 픽셀 마름모(`64×32`) 마스크를 씌우고 `/viewer.html`의 `5×5` 카펫으로 검수한다. |
| 용병 4명 × 2방향 생성으로 1일 컷 에셋 작업량이 커짐 | 중간 | 4명을 양쪽 모델에 중복 생성하지 않고 **`2 × nb3 + 2 × gpt-image`**로 분담해 생성량을 절반으로 줄이면서 매 2vs2 매치에서 두 모델의 조화를 함께 검증한다. |
| 개발 전용 `viewer.html`이나 후보 에셋(`candidates/`)이 프로덕션에 유출됨 | 중간 | Vite 빌드 진입점에서 `viewer.html`을 제외하고 빌드 훅으로 `dist/assets/candidates/`를 제거하며 `tests/buildIsolation.test.ts`로 자동 검증한다. |

## 미결 질문

없음 — 모든 요구사항과 규칙이 [SPEC.md](../SPEC.md) 및 [AGENTS.md](../AGENTS.md)에 확정되어 있다.
