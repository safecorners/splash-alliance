# 작업 체크리스트: 스플래시 얼라이언스 (Splash Alliance) — V1

기준 계획: [tasks/plan.md](./plan.md)
기준 스펙: [SPEC.md](../SPEC.md)
구현 에이전트: `Claude Opus 5.5`
공통 필수 규칙: [AGENTS.md](../AGENTS.md) (한글 문서·커밋, 코드 주석 전면 금지)

---

## Phase 1: 프로젝트 기반 및 제로-리터칭 에셋 파이프라인

## 태스크 1: Vite + TypeScript + Vitest + ESLint 프로젝트 초기 구성

**설명:** 엄격 모드 TypeScript, Vitest, ESLint flat config, `sharp` 의존성을 갖춘 Vite 프로젝트를 초기화하고, `vite.config.ts`에서 프로덕션 빌드 시 `index.html`만 번들하며 `assets/candidates/`를 `dist/`에서 제외하도록 구성한다.

**수락 기준:**
- [x] `package.json`에 `SPEC.md`의 모든 실행 명령어(`dev`, `build`, `preview`, `test`, `typecheck`, `lint`, `assets:placeholders`, `assets:process`)가 정의된다.
- [x] `tsconfig.json`에 `"strict": true`가 설정되고 `npm run typecheck`가 통과한다.
- [x] `vite.config.ts`가 `npm run build` 시 `index.html`만 출력하고 `dist/assets/candidates/`를 제거한다.

**검증:**
- [x] 테스트 통과: `npm test -- --passWithNoTests`
- [x] 빌드 성공: `npm run typecheck && npm run lint && npm run build`
- [x] 수동 확인: `npm run dev` 실행 후 `http://localhost:5173/`에서 초기 `index.html` 정상 로드 및 모든 코드 파일에 주석 0건 확인.

**의존성:** 없음

**수정 예상 파일:**
- `package.json`
- `tsconfig.json`
- `vite.config.ts`
- `eslint.config.js`
- `index.html`

**예상 규모:** Medium (5개 파일)

---

## 태스크 2: 에셋 매니페스트 계약 및 플레이스홀더 픽셀 생성기 구현

**설명:** 파이프라인 설정(`assets/pipeline.config.json`), 기본 2+2 모델 선택 파일(`assets/selection.json`), 타입 안전 런타임 매니페스트 로더(`src/assets/manifest.ts`), 그리고 용병 4명(`merc_rex`, `merc_vix`, `merc_kai`, `merc_bruno`의 `SE`/`NE` 5동작 시트 + 초상화 4장), 바닥 타일 3종, 엄폐물 프롭 5종, `fx_splash` 플레이스홀더 PNG를 생성하는 `scripts/generate-placeholders.mjs`를 구현한다.

**수락 기준:**
- [x] `npm run assets:placeholders`가 `SPEC.md`의 모든 슬롯 PNG를 정확한 프레임 크기(`64×64` 용병/초상화/하프 프롭, `64×96` 풀 프롭, `64×32` 타일, `48×48` FX)로 생성하고 `public/assets/manifest.json`을 출력한다.
- [x] 플레이스홀더 용병 4명은 각자의 고유 컬러·물총 실루엣과 5개 동작(`idle`/`walk`/`crouch`/`shoot`/`soaked`) 프레임 변화를 시각적으로 구분할 수 있게 그려진다.
- [x] `tests/manifest.test.ts`가 매니페스트 스키마와 참조 PNG 파일 존재 여부를 검증한다.

**검증:**
- [x] 테스트 통과: `npm test -- tests/manifest.test.ts`
- [x] 빌드 성공: `npm run assets:placeholders && npm run typecheck`
- [x] 수동 확인: `public/assets/manifest.json`에 용병 4명·초상화 4장·타일 3종·프롭 5종·`fx_splash` 항목이 모두 포함되어 있는지 확인.

**의존성:** 태스크 1

**수정 예상 파일:**
- `assets/pipeline.config.json`
- `assets/selection.json`
- `scripts/generate-placeholders.mjs`
- `src/assets/manifest.ts`
- `tests/manifest.test.ts`

**예상 규모:** Medium (5개 파일)

---

## 태스크 3: 제로-리터칭 자동 에셋 후처리 파이프라인(`process-assets.mjs`) 구현

**설명:** `sharp`와 원시 RGBA 버퍼 연산으로 `assets/raw/nb3/` 및 `assets/raw/gpt-image/` 원본 PNG를 수동 도트 편집 없이 정규화하는 `scripts/process-assets.mjs`를 구현한다. 스마트 알파/경계 플러드필 배경 제거 및 마젠타 프린지 제거, 그리드 슬라이싱(5×4 통합 시트 및 동작별 스트립 지원), 최근접 이웃 축소, 발 앵커(`anchorY`) 정렬, 2:1 마름모 타일 마스킹, `reports/asset-audit.json` 지표 출력, `assets/selection.json` 기반 활성 팩 조립을 포함한다.

**수락 기준:**
- [x] 경계 시드 BFS 플러드필이 크로마키(`#FF00FF` 또는 모서리 샘플 색) 배경을 깔끔히 제거하면서 내부 불투명 픽셀과 기존 알파 PNG를 보존한다.
- [x] 발 앵커 정규화가 모든 캐릭터·프롭 프레임의 최하단 불투명 픽셀을 `anchorY`에, 가로 중심을 `anchorX`에 정렬하고 바닥 타일은 정확한 2:1 마름모(`64×32`)로 마스킹한다.
- [x] `npm run assets:process`가 `public/assets/active/`, `public/assets/candidates/{nb3,gpt-image}/`, `public/assets/manifest.json`, `reports/asset-audit.json`을 생성한다(원본 미투입 슬롯은 플레이스홀더로 안전 폴백).

**검증:**
- [x] 테스트 통과: `npm test -- tests/pipeline.test.ts`
- [x] 빌드 성공: `npm run assets:process && npm run typecheck`
- [x] 수동 확인: `reports/asset-audit.json`에 프레임 수, 높이 편차, 알파 커버리지, 타일 이음새 지표가 기록되는지 확인.

**의존성:** 태스크 2

**수정 예상 파일:**
- `scripts/process-assets.mjs`
- `tests/pipeline.test.ts`
- `assets/raw/nb3/.gitkeep`
- `assets/raw/gpt-image/.gitkeep`

**예상 규모:** Medium (4개 파일)

---

## 체크포인트 1: 태스크 1–3 완료 후 (기반 및 파이프라인)
- [x] `npm run assets:placeholders && npm run assets:process` 정상 종료
- [x] `npm test`, `npm run typecheck`, `npm run lint` 전체 통과 및 코드 주석 0건 확인
- [x] 게임과 뷰어가 공유할 활성 매니페스트 및 플레이스홀더 PNG 준비 완료

---

## Phase 2: 공용 스프라이트 렌더러 및 개발자 전용 에셋 뷰어

## 태스크 4: 공용 픽셀 스프라이트 및 대각선 좌우반전 렌더러 구현

**설명:** 게임과 개발자 전용 뷰어가 함께 사용하는 `src/assets/spriteRenderer.ts`를 구현해 `imageSmoothingEnabled = false`, 정수 좌표, 발 앵커 기준 정렬, 그리고 `SE → SW` / `NE → NW` 런타임 좌우반전을 일관되게 처리한다.

**수락 기준:**
- [x] `resolveDirectionRender('SW')`는 `{ sourceDir: 'SE', flipX: true }`, `'NW'`는 `{ sourceDir: 'NE', flipX: true }`를 반환한다(옵션 B 2방향 + 반전 불변식).
- [x] 일반 렌더링과 좌우반전 렌더링 모두 프레임의 `(anchorX, anchorY)`가 목표 월드 픽셀 좌표에 정확히 일치한다.
- [x] 단위 테스트가 방향 매핑, 프레임 인덱스 루프/클램프, 반전 앵커 좌표 계산을 검증한다.

**검증:**
- [x] 테스트 통과: `npm test -- tests/spriteRenderer.test.ts`
- [x] 빌드 성공: `npm run typecheck && npm run lint`
- [x] 수동 확인: 반전/비반전 앵커 정렬 수식 일치 여부 검토.

**의존성:** 태스크 2

**수정 예상 파일:**
- `src/assets/spriteRenderer.ts`
- `tests/spriteRenderer.test.ts`

**예상 규모:** Small (2개 파일)

---

## 태스크 5: 개발자 전용 뷰어 핵심 구현 (용병 4명 애니메이션 + 5×5 타일 이음새)

**설명:** 개발 전용 `viewer.html` 진입점과 핵심 검수 모듈을 구현해 용병 4명(`REX`, `VIX`, `KAI`, `BRUNO`) 및 `fx_splash`의 4방향(`SE`/`NE` + 실시간 반전 `SW`/`NW`)·5동작 재생(재생/일시정지/스텝, FPS, 줌 `1×–8×`, 앵커 십자선, 바운딩 박스, 30% 어니언스킨, 아군/라이벌 발밑 링 프리뷰)과 `5×5` 아이소메트릭 바닥 타일 이음새·3프레임 물결 검수 기능을 제공한다.

**수락 기준:**
- [x] `http://localhost:5173/viewer.html`이 `public/assets/manifest.json`을 로드해 용병 4명, 4방향, 5동작, 줌, 디버그 오버레이(십자선·바운딩 박스·어니언스킨·피아 링)를 전환할 수 있다.
- [x] 타일 이음새 인스펙터가 `5×5` 아이소메트릭 카펫과 3프레임 `tile_water` 물결 애니메이션, 선택적 마름모 외곽선을 렌더링한다.
- [x] 에셋·방향·동작 전환 시 브라우저 콘솔 오류가 0건이다.

**검증:**
- [x] 테스트 통과: `npm test`
- [x] 빌드 성공: `npm run typecheck && npm run lint`
- [x] 수동 확인: `npm run dev` 상태에서 `/viewer.html`을 열어 용병 4명, 어니언스킨, 피아 링 토글, `5×5` 물 타일 애니메이션을 직접 확인.

**의존성:** 태스크 3, 태스크 4

**수정 예상 파일:**
- `viewer.html`
- `src/viewer/viewerMain.ts`
- `src/viewer/animInspector.ts`
- `src/viewer/tileInspector.ts`

**예상 규모:** Medium (4개 파일)

---

## 태스크 6: 개발자 전용 뷰어 확장 (프롭 Y-정렬 + NB3 vs GPT Image 비교 패널)

**설명:** `/viewer.html`에 엄폐물 프롭 5종의 알파 프린지·캐릭터 앞/뒤 Y-정렬 인스펙터와, 타일·프롭·FX 동일 슬롯 비교 및 용병 `2 × nb3` vs `2 × gpt-image` 교차 라인업 동기화 비교(감사 지표 포함)를 지원하는 비교 패널을 추가한다.

**수락 기준:**
- [x] 프롭 인스펙터가 엄폐물 5종(`sunbed`, `flamingo`, `icebox`, `umbrella`, `lifeguard`)의 배경 전환(체커보드/블랙/마젠타/풀 타일)과 용병 앞/뒤 배치 Y-정렬 토글을 제공한다.
- [x] 비교 패널이 동일 슬롯 `nb3` vs `gpt-image` 후보 비교와 교차 용병(`nb3` 용병 vs `gpt-image` 용병) 스케일·팔레트 조화 동기화 재생 및 `reports/asset-audit.json` 지표를 표시한다.
- [x] `viewer.html`은 `index.html` 어디에서도 링크되지 않는다.

**검증:**
- [x] 테스트 통과: `npm test`
- [x] 빌드 성공: `npm run typecheck && npm run lint`
- [x] 수동 확인: `/viewer.html`에서 프롭 앞/뒤 가림 상태와 NB3 vs GPT Image 비교 탭 동작 확인.

**의존성:** 태스크 5

**수정 예상 파일:**
- `src/viewer/propInspector.ts`
- `src/viewer/compareInspector.ts`
- `src/viewer/viewerMain.ts`

**예상 규모:** Medium (3개 파일)

---

## 체크포인트 2: 태스크 4–6 완료 후 (개발자 에셋 검수 게이트)
- [x] 전체 테스트·타입체크·린트 통과 및 코드 주석 0건 확인
- [x] `/viewer.html`로 실제 나노바나나3·GPT Image 에셋을 즉시 투입·검수할 수 있는 상태 도달
- [x] (병행 마일스톤) 첫 AI 원본 에셋을 `assets/raw/{nb3,gpt-image}/`에 투입 후 `npm run assets:process` 실행 및 `/viewer.html` 검수

---

## Phase 3: 핵심 2vs2 전술 시뮬레이션 및 용병 고용 흐름

## 태스크 7: 4인 공용 용병 풀, 2vs2 중복 방지 드래프트 및 12×12 아이소메트릭 맵 구현

**설명:** DOM/Canvas 의존성 없는 순수 시뮬레이션 모듈로 공용 4인 용병 풀(`REX`, `VIX`, `KAI`, `BRUNO`), 정확히 2명 고용 → 남은 2명 라이벌 자동 편성(중복 출전 금지) 검증, 2:1 아이소메트릭 투영·역변환 픽킹, 그리고 엄폐물 8~10개와 2vs2 스폰 지점을 갖춘 `12×12` 워터파크 맵 데이터를 구현한다.

**수락 기준:**
- [x] `buildSquadDraft()`는 서로 다른 2명의 `MercId`만 허용해 `[ally1, ally2]`와 나머지 `[rival1, rival2]`를 반환하고 중복·잘못된 인원 입력 시 예외를 발생시킨다.
- [x] `gridToScreen()`과 `screenToGrid()`가 `12×12` 전체 144개 타일(`TILE_W = 64`, `TILE_H = 32`)에서 정확히 왕복 일치한다.
- [x] `createWaterparkMap()`이 논슬립 타일, 나무 데크, 얕은 풀장(`tile_water`), `half`/`full` 엄폐물 8~10개, 막히지 않은 2vs2 스폰 좌표를 생성한다.

**검증:**
- [x] 테스트 통과: `npm test -- tests/roster.test.ts tests/iso.test.ts`
- [x] 빌드 성공: `npm run typecheck && npm run lint`
- [x] 수동 확인: 중앙 풀장과 엄폐물 주위로 우회(플랭킹) 동선이 확보되어 있는지 맵 레이아웃 검토.

**의존성:** 태스크 1

**수정 예상 파일:**
- `src/game/roster.ts`
- `src/game/iso.ts`
- `src/game/mapData.ts`
- `tests/roster.test.ts`
- `tests/iso.test.ts`

**예상 규모:** Medium (5개 파일)

---

## 태스크 8: AP 길찾기, 방향성 엄폐, 물총 전투 및 2vs2 턴 상태 머신 구현

**설명:** 순수 전술 로직(`src/game/pathfinding.ts`, `src/game/combat.ts`, `src/game/state.ts`)으로 대각선 4방향 BFS 길찾기(`tile_water` `2 AP`, 장애물·유닛 차단), 시야선(LOS) 및 방향성 `half`/`full` 엄폐 판정, 용병별 무기 사거리·명중·피해·사격 AP 계산, 자세 전환(`2 AP`, 이동 시 자동 기립), 플레이어 턴 중 아군 2명 자유 전환, 젖음 다운(`0` 건조도) 및 2vs2 승패 전이를 구현한다.

**수락 기준:**
- [x] 길찾기가 AP 한도, 엄폐물·생존 유닛 차단, `tile_water` `2 AP`(데크/논슬립 `1 AP`) 비용을 정확히 계산한다.
- [x] `calculateShotPreview()`가 용병별 `baseAcc`·`maxRange`, 방향성 엄폐(`half -25%`, `full -45%`), 웅크리기 보정(`+10%`/`-15%`)을 적용하고 `[15%, 95%]`로 클램프한다.
- [x] 상태 머신이 플레이어 턴 중 생존 아군 2명 전환을 지원하고, 건조도 `0` 시 `soaked` 처리 및 2vs2 승리/패배를 정확히 판정한다.

**검증:**
- [x] 테스트 통과: `npm test -- tests/pathfinding.test.ts tests/combat.test.ts`
- [x] 빌드 성공: `npm run typecheck && npm run lint`
- [x] 수동 확인: 웅크린 상태 이동 자동 기립, 젖은 아군 선택 불가, 사거리 초과 사격 차단 등 엣지 케이스 테스트 커버리지 확인.

**의존성:** 태스크 7

**수정 예상 파일:**
- `src/game/pathfinding.ts`
- `src/game/combat.ts`
- `src/game/state.ts`
- `tests/pathfinding.test.ts`
- `tests/combat.test.ts`

**예상 규모:** Medium (5개 파일)

---

## 태스크 9: 타이틀 화면 및 90년대 JA A.I.M. 4인 용병 고용 화면 구현

**설명:** 90년대 패키지 게임 감성의 레트로 CSS 스타일, 타이틀 오버레이, 그리고 용병 4명 프로필 카드(매니페스트 `64×64` 초상화, 콜사인, 물총 타입, 한 줄 소개, 스탯 바) 중 2명을 고용하면 나머지 2명이 자동 라이벌로 배정되는 고용 화면(`src/game/hireScreen.ts`)과 화면 라우터(`src/main.ts`)를 구현한다.

**수락 기준:**
- [x] 타이틀 화면에서 `[ HIRE SQUAD ]` 클릭 시 4인 용병 고용 화면으로 매끄럽게 전환된다.
- [x] 고용 화면이 4명의 초상화와 스탯을 표시하며, 2명 선택 시 `[ DEPLOY SQUAD (2/2) ]`가 활성화되고 미선택 2명에 `RIVAL SQUAD` 배지가 자동 표시된다(중복 선택 불가).
- [x] 배치 버튼 클릭 시 `buildSquadDraft()`로 검증된 2vs2 전투 상태를 생성하고 전투 화면으로 전환한다.

**검증:**
- [x] 테스트 통과: `npm test`
- [x] 빌드 성공: `npm run typecheck && npm run lint`
- [x] 수동 확인: 브라우저에서 `/` 접속 후 타이틀 → 고용 토글(0/2, 1/2, 2/2, 해제·교체) → 배치 흐름 확인.

**의존성:** 태스크 2, 태스크 8

**수정 예상 파일:**
- `src/game/hireScreen.ts`
- `src/main.ts`
- `src/styles.css`
- `index.html`

**예상 규모:** Medium (4개 파일)

---

## 체크포인트 3: 태스크 7–9 완료 후 (핵심 시뮬레이션 및 드래프트)
- [x] 순수 게임 로직 테스트(`roster`, `iso`, `pathfinding`, `combat`) 100% 통과
- [x] 타이틀 → 4인 용병 고용(2명 선택, 중복 금지) → 전투 화면 진입까지 콘솔 오류 0건
- [ ] 90년대 JA 고용 카드 가독성 확인

---

## Phase 4: 아이소메트릭 전투, 라이벌 AI, 90년대 JA HUD 및 프로덕션 격리

## 태스크 10: Y-정렬 아이소메트릭 전투 렌더러, 물줄기/물보라 FX 및 2인 라이벌 AI 구현

**설명:** HTML5 Canvas 2D Y-정렬 아이소메트릭 렌더러(`src/game/renderer.ts`)로 3프레임 물결, 엄폐물, 4인 용병(시안/크림슨 발밑 링·미니 건조도 바·활성 아군 브래킷), 이동 가능 타일 하이라이트, 사격 호버 명중률/엄폐 배지, 스텝별 걷기 애니메이션, 픽셀 물줄기 + `fx_splash` 물보라 + 플로팅 전투 텍스트를 구현하고, 300~450ms 호흡으로 순차 행동하는 2인 라이벌 AI(`src/game/ai.ts`)와 단위 테스트를 작성한다.

**수락 기준:**
- [x] 프롭과 용병 4명이 `x + y` 깊이 기준 Y-정렬과 `imageSmoothingEnabled = false`로 렌더링되며 아군/라이벌 발밑 링과 미니 건조도 바가 명확히 구분된다.
- [x] 이동 가능 타일 클릭 시 대각선 방향 전환 + `walk` 애니메이션으로 이동하고, 사격 모드 호버 시 명중률/엄폐 배지가 뜨며, 사격 시 `shoot` → 물줄기 → `fx_splash` → `soaked` 다운이 순서대로 재생된다.
- [x] 라이벌 AI가 생존한 라이벌 2명을 엄폐·사거리 기준으로 순차 이동·사격시킨 뒤 플레이어 턴으로 복귀하며 `tests/ai.test.ts`를 통과한다.

**검증:**
- [x] 테스트 통과: `npm test -- tests/ai.test.ts`
- [x] 빌드 성공: `npm run typecheck && npm run lint`
- [x] 수동 확인: `/`에서 수 턴 플레이하며 비치파라솔·안전요원 의자 뒤 가림(Y-정렬), 물결 애니메이션, 물보라 이펙트, 라이벌 2인 턴 연출을 확인.

**의존성:** 태스크 4, 태스크 8, 태스크 9

**수정 예상 파일:**
- `src/game/renderer.ts`
- `src/game/ai.ts`
- `src/game/battleController.ts`
- `src/assets/pixelFont.ts`
- `src/main.ts`
- `src/styles.css`
- `tests/ai.test.ts`
- `tests/renderer.test.ts`

**예상 규모:** Large (8개 파일)

---

## 태스크 11: 90년대 JA 2인 초상화 하단 HUD, 임무 결과 화면 및 프로덕션 빌드 격리 검증

**설명:** 고용한 아군 2명의 클릭 전환 초상화 슬롯(`Tab` 단축키 포함), 활성 용병 AP 게이지·무기명·전술 로그 티커·행동 버튼(`[ MOVE ]`/`[ SHOOT ]`/`[ CROUCH/STAND ]`/`[ END TURN ]`)을 갖춘 90년대 JA 하단 HUD(`src/game/hud.ts`)와, 임무 결과 오버레이(`[ REMATCH ]`/`[ HIRE NEW SQUAD ]`), 그리고 `dist/` 프로덕션 격리를 검증하는 `tests/buildIsolation.test.ts`를 구현한다.

**수락 기준:**
- [x] 하단 JA HUD가 아군 2명 초상화·건조도/AP 바·활성 하이라이트·전술 버튼과 단축키(`Tab`/`C`/`Space`/`Esc`)를 정상 지원한다.
- [x] 2vs2 승리/패배 시 임무 결과 오버레이에 매치 통계가 표시되고 `[ REMATCH ]`(동일 편성 재경기) 및 `[ HIRE NEW SQUAD ]`(고용 화면 복귀)가 정상 동작한다.
- [x] `npm run build` 성공 후 `tests/buildIsolation.test.ts`가 `dist/`에 `index.html`과 `assets/active/`만 존재하고 `viewer.html`·`assets/candidates/`가 없음을 확인한다.

**검증:**
- [x] 테스트 통과: `npm test`
- [x] 빌드 성공: `npm run typecheck && npm run lint && npm run build`
- [x] 수동 확인: `npm run preview`로 프로덕션 빌드에서 고용 → 2vs2 완주 → 재경기 → 새 스쿼드 고용을 테스트하고 `/viewer.html`이 노출되지 않음을 확인.

**의존성:** 태스크 10

**수정 예상 파일:**
- `src/game/hud.ts`
- `src/main.ts`
- `src/styles.css`
- `tests/hud.test.ts`
- `tests/buildIsolation.test.ts`

**예상 규모:** Medium (5개 파일)

---

## 태스크 12: 전술 교범 화면 및 전투 중 도움말 모달 구현

**설명:** 드래프트, AP·이동, 엄폐·명중률, 조작을 2×2 카드로 정리한 전술 교범(`src/game/tutorialScreen.ts`)을 타이틀의 독립 화면과 전투 중 모달로 제공한다.

**수락 기준:**
- [x] 타이틀 `[ HOW TO PLAY ]` → 교범 → `[ BACK ]` / `[ HIRE SQUAD ]` 이동이 동작한다.
- [x] 전투 `[ ? HELP ]` 모달이 열린 동안 전투 단축키가 멈추고, `Esc`·`[ CLOSE ]`·배경 클릭으로 닫으면 전투 상태가 그대로 이어진다.
- [x] 교범 화면과 모달이 `1280×720`, `1280×800`에서 넘침 없이 표시된다.

**검증:**
- [x] 테스트 통과: `npm test`
- [x] 빌드 성공: `npm run typecheck && npm run lint && npm run build`
- [x] 브라우저 확인: 프로덕션 빌드에서 화면 이동, 모달 여닫기, 단축키 차단, 콘솔 오류 0건 확인.

**의존성:** 태스크 11

---

## 태스크 13: 실전 훈련장(BOOT CAMP) 인터랙티브 튜토리얼

**설명:** 타이틀 `[ HOW TO PLAY ]`를 실제 전투 엔진으로 조작을 익히는 5단계 훈련으로 바꾸고, 전술 교범 모달은 참고 자료로 유지한다.

**수락 기준:**
- [x] 이동 → 웅크리기 → 전환 → 사격 → `INTERRUPT!` 5단계를 실제 전투에서 순서대로 완료할 수 있다.
- [x] AP 고갈, 순서 이탈, 조기 승패에서도 진행이 막히지 않는다.
- [x] `[ ? MANUAL ]`과 전투 `[ ? HELP ]`가 4단계 교범을 그대로 연다.
- [x] 훈련장이 `1280×720`, `1280×800`에서 넘침 없이 표시된다.

**검증:**
- [x] 테스트 통과: `npm test`
- [x] 빌드 성공: `npm run typecheck && npm run lint && npm run build`
- [x] 브라우저 확인: 5단계 완주, 이어하기·재시작·고용 이동, 콘솔 오류 0건 확인.

**의존성:** 태스크 12

---

## 태스크 14: 전방 180° 경계 시야각과 제자리 방향 전환

**설명:** `WATCH` 인터럽트를 바라보는 전방 180°로 제한해 우회 전술을 만들고, `1 AP` 제자리 방향 전환과 경계 구역 시각화를 추가한다.

**수락 기준:**
- [x] 이동 저지와 사격 대응 모두 전방 180° 안에서만 발동하고, 일반 사격은 360°를 유지한다.
- [x] `L`·`[ TURN (1 AP) ]`·`Q`/`E`로 방향을 바꾸고, 전환 전 경계 구역을 미리 볼 수 있다.
- [x] 라이벌 AI가 사각을 인지하고 90개 편성 모두 제한 턴 안에 결판난다.
- [x] 훈련장의 `INTERRUPT!` 시연이 방향 규칙에서도 항상 발동한다.
- [x] 전투·훈련장·교범이 `960×700`, `1280×720`, `1280×800`에서 넘침 없이 표시된다.

**검증:**
- [x] 테스트 통과: `npm test`
- [x] 빌드 성공: `npm run typecheck && npm run lint && npm run build`
- [x] 브라우저 확인: 방향 전환 모드, 경계 구역 표시, 훈련 5단계 완주, 콘솔 오류 0건 확인.

**의존성:** 태스크 13

---

## 체크포인트 4: 최종 완료 (V1 출시 게이트)
- [x] `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` 모두 오류·경고 없이 통과
- [x] 모든 코드·테스트·스크립트 파일에 주석 0건 확인
- [x] `dist/`에서 `viewer.html` 및 `assets/candidates/` 완전 제외 확인
- [ ] 실제 `2 × nb3 + 2 × gpt-image` 용병 및 타일·프롭 원본을 `assets/raw/`에 투입 → `npm run assets:process` → `/viewer.html` 검수 → `assets/selection.json` 확정
- [ ] 브라우저에서 2vs2 플레이 가능 웹 데모 종단 플레이테스트 완료
