# 상세 스펙: 스플래시 얼라이언스 (Splash Alliance) — V1

- **기준 의도 문서:** [docs/intent/splash-alliance.md](./docs/intent/splash-alliance.md)
- **구현 에이전트:** Claude Opus 5.5
- **에셋 생성 모델:** 나노바나나3(`nb3`) & GPT Image(`gpt-image`)

---

## 확정 전제 (Assumptions)

1. **런타임 & 스택:** Vite + TypeScript + Vanilla HTML5 Canvas 2D를 사용한다. Phaser·PixiJS 같은 무거운 게임 엔진을 배제해 1일 컷 복잡도를 줄이고 최근접 이웃(nearest-neighbor) 픽셀 렌더링을 직접 제어한다.
2. **자동 후처리 런타임:** Node.js(v26) + `sharp` 기반 `scripts/process-assets.mjs`로 구현해 웹 앱과 이미지 파이프라인이 단일 `npm install`을 공유한다.
3. **에셋 유입 및 2+2 캐릭터 분담:** 외부에서 생성한 나노바나나3·GPT Image 원본 PNG를 `assets/raw/nb3/`, `assets/raw/gpt-image/`에 배치한다. 1일 컷을 지키기 위해 용병 4명은 양쪽 모델에 중복 생성하지 않고 **`2 × nb3 + 2 × gpt-image`**로 분담 생성하며, `assets/selection.json`으로 슬롯별 채택 모델(`nb3` / `gpt-image` / `placeholder`)을 지정한다.
4. **AI 에셋 투입 전 1일차 실행 보장:** `scripts/generate-placeholders.mjs`가 용병 4명·초상화 4장·타일 3종·프롭 5종·이펙트 시트의 구분 가능한 픽셀 플레이스홀더를 자동 생성해, 실제 AI 이미지가 들어오기 전에도 게임과 뷰어 전체를 즉시 실행·검증할 수 있다.
5. **개발자 전용 뷰어 완전 격리:** 스프라이트/에셋 뷰어는 `viewer.html`(`npm run dev` 시 `http://localhost:5173/viewer.html`)에서만 동작하며, 프로덕션 빌드(`npm run build`) 산출물(`dist/`)에서는 완전히 제외된다.
6. **대상 환경:** 데스크톱 최신 브라우저(Chrome/Safari/Firefox, 1280×720 이상)와 마우스 + 기본 단축키(`Tab` 아군 전환, `Space` 턴 종료, `C` 웅크리기, `L` 방향 전환 모드, `Q`/`E` 즉시 90° 회전, `Esc` 취소)를 지원한다.

---

## 목표 (Objective)

90년대 패키지 게임 **재기드 얼라이언스(Jagged Alliance)**를 워터파크 물총 용병 스커미시로 오마주한 1일 컷 HTML5/JS 플레이 가능 웹 데모 **「스플래시 얼라이언스」**와, **수동 도트 리터칭 없는 자동 에셋 후처리 파이프라인**, 그리고 **개발자 전용 스프라이트/에셋 뷰어**를 구축한다.

플레이어는 90년대 JA 스타일의 **용병 고용 화면**에서 **공용 4인 용병 풀**(각각 고유 픽셀아트·초상화·물총 역할군·가벼운 스탯 보유) 중 **2명을 고용**하고, 선택되지 않은 **나머지 2명이 자동으로 라이벌 스쿼드로 출전**하는 **2vs2 스커미시(중복 출전 금지)**를 플레이한다.

핵심 검증 목표는 비디자이너 1인 인디 개발자 관점에서 **나노바나나3**와 **GPT Image**로 픽셀아트 에셋을 생성한 뒤, 수동 도트 편집 없이 자동 후처리 스크립트와 검수 뷰어만으로 프레임·이음새·알파 일관성을 통과시키고 실제 90년대 패키지 게임 감성의 웹 데모로 완성하는 실전 워크플로우를 증명하는 것이다.

---

## 기술 스택

- **언어:** TypeScript 5.x (`strict: true`)
- **번들러 / 개발 서버:** Vite 6.x
- **렌더링:** HTML5 Canvas 2D (`imageSmoothingEnabled = false`, 정수 배율 스케일링)
- **에셋 파이프라인:** Node.js 26 + `sharp` (PNG 디코드/인코드, 최근접 이웃 축소, 원시 RGBA 버퍼 기반 경계 플러드필 알파 추출·발 앵커 정렬·아이소메트릭 마름모 마스크)
- **테스트:** Vitest 3.x (단위 테스트 및 에셋·빌드 계약 테스트)
- **린트 / 타입체크:** ESLint (flat config) + `tsc --noEmit`

---

## 실행 명령어

| 목적 | 명령어 |
|---|---|
| 의존성 설치 | `npm install` |
| 플레이스홀더 픽셀 에셋 생성 | `npm run assets:placeholders` |
| 자동 제로-리터칭 후처리 및 감사 리포트 생성 | `npm run assets:process` |
| 개발 서버 실행 (게임 `/`, 검수 뷰어 `/viewer.html`) | `npm run dev` |
| 타입체크 | `npm run typecheck` |
| 린트 검사 | `npm run lint` |
| 전체 테스트 실행 | `npm test` |
| 커버리지 포함 테스트 실행 | `npm test -- --coverage` |
| 프로덕션 빌드 (`index.html` + 최종 1벌 에셋만 포함) | `npm run build` |
| 프로덕션 빌드 미리보기 | `npm run preview` |

---

## 프로젝트 구조

```text
splash-alliance/
├── AGENTS.md                        ← 에이전트 공통 규칙 (한글 문서·커밋, 코드 주석 금지)
├── CLAUDE.md                        ← @AGENTS.md 참조
├── SPEC.md                          ← V1 상세 스펙 (단일 기준 문서)
├── docs/
│   └── intent/
│       └── splash-alliance.md       ← 확정된 의도 문서 (V1.1)
├── tasks/
│   ├── plan.md                      ← 구현 계획 및 의존성 그래프
│   └── todo.md                      ← 11개 수직 슬라이스 작업 체크리스트
├── assets/
│   ├── raw/
│   │   ├── nb3/                     ← 나노바나나3 생성 원본 PNG
│   │   └── gpt-image/               ← GPT Image 생성 원본 PNG
│   ├── pipeline.config.json         ← 슬롯별 슬라이싱·크로마키·앵커·리사이즈 규칙
│   └── selection.json               ← 슬롯별 채택 모델 ("nb3" | "gpt-image" | "placeholder")
├── scripts/
│   ├── generate-placeholders.mjs    ← 용병 4명·타일·프롭·FX 플레이스홀더 픽셀 생성기
│   └── process-assets.mjs           ← 자동 후처리 파이프라인 → public/assets/ & reports/asset-audit.json
├── reports/
│   └── asset-audit.json             ← 프레임 높이 편차·알파 커버리지·타일 이음새 지표
├── public/
│   └── assets/
│       ├── active/                  ← 프로덕션 빌드에 포함되는 최종 1벌 처리 PNG
│       ├── candidates/              ← 개발 전용 nb3/·gpt-image/ 처리본 (dist/에서 제외)
│       └── manifest.json            ← 게임과 뷰어가 공유하는 런타임 에셋 매니페스트
├── index.html                       ← 플레이 가능 웹 데모 진입점 (프로덕션 + 개발)
├── viewer.html                      ← 개발자 전용 스프라이트/에셋 뷰어 진입점 (개발 전용)
├── src/
│   ├── main.ts                      ← 게임 부트스트랩 및 화면 라우팅 (타이틀 → 고용 → 전투 → 결과)
│   ├── assets/
│   │   ├── manifest.ts              ← 매니페스트 타입 정의 및 이미지 로더
│   │   ├── pixelFont.ts             ← 전투 문구·전술 배지용 5×7 픽셀 글꼴
│   │   └── spriteRenderer.ts        ← 게임·뷰어 공용 픽셀 스프라이트 및 좌우반전 렌더러
│   ├── game/
│   │   ├── roster.ts                ← 공용 4인 용병 풀 정의 (스탯, 물총 역할, 소개)
│   │   ├── iso.ts                   ← 2:1 아이소메트릭 투영, 역변환 픽킹, 마름모 수학
│   │   ├── mapData.ts               ← 12×12 워터파크 전장, 2vs2 스폰 지점, 엄폐물 배치
│   │   ├── pathfinding.ts           ← 대각선 4방향 BFS/A* (얕은 물 타일 2 AP 반영)
│   │   ├── combat.ts                ← 시야선(LOS), 방향성 엄폐, 용병 무기 명중률·피해 계산
│   │   ├── ai.ts                    ← 가독성 높은 2인 라이벌 AI (엄폐 탐색, 이동, 사격)
│   │   ├── state.ts                 ← 2vs2 중복 방지 드래프트 및 턴·스쿼드 상태 머신
│   │   ├── renderer.ts              ← Canvas 2D Y-정렬 아이소메트릭 렌더러, 팀 링, 물줄기/물보라 FX
│   │   ├── battleController.ts      ← 전투 입력·카메라·연출 순서 및 라이벌 턴 진행 컨트롤러
│   │   ├── hireScreen.ts            ← 90년대 JA A.I.M. 감성 4인 용병 고용 화면
│   │   ├── tutorialFlow.ts          ← 부트 캠프 시나리오와 5단계 진행 상태 머신 (순수 로직)
│   │   ├── tutorialScreen.ts        ← 실전 훈련장 화면 및 4단계 전술 교범 모달
│   │   └── hud.ts                   ← 90년대 JA 하단 전술 HUD (아군 2인 초상화, AP, 행동 버튼)
│   └── viewer/
│       ├── viewerMain.ts            ← 개발자 전용 뷰어 부트스트랩
│       ├── animInspector.ts         ← 용병 4명 애니메이션·좌우반전·줌·십자선·어니언스킨 검수
│       ├── tileInspector.ts         ← 5×5 아이소메트릭 타일 이음새 및 물결 애니메이션 검수
│       ├── propInspector.ts         ← 프롭 알파 프린지 및 캐릭터 앞/뒤 Y-정렬 검수
│       └── compareInspector.ts      ← nb3 vs gpt-image 동일 슬롯 및 교차 라인업 비교 패널
├── tests/
│   ├── roster.test.ts               ← 4인 풀 2vs2 드래프트 및 중복 출전 금지 테스트
│   ├── iso.test.ts                  ← 아이소메트릭 투영·역변환 왕복 정확도 테스트
│   ├── pathfinding.test.ts          ← AP 이동 비용, 장애물 차단, 얕은 물 2 AP 테스트
│   ├── combat.test.ts               ← LOS, 엄폐 보정, 용병 무기 스탯, 웅크리기, 2vs2 승패 테스트
│   ├── interrupt.test.ts           ← 자동 경계, 이동 저지, 사격 대응 인터럽트 테스트
│   ├── ai.test.ts                   ← 라이벌 AI 행동 결정 테스트
│   ├── spriteRenderer.test.ts       ← 방향 매핑(SW/NW 반전) 및 앵커 계산 테스트
│   ├── pipeline.test.ts             ← 플러드필 알파, 발 앵커 정렬, 마름모 마스크 테스트
│   ├── tutorialFlow.test.ts         ← 부트 캠프 배치·5단계 진행·진행 불가 방지 테스트
│   ├── tutorialScreen.test.ts       ← 전술 교범 4단계 규칙·수치·단축키 테스트
│   ├── manifest.test.ts             ← 매니페스트 스키마 및 활성 PNG 무결성 테스트
│   └── buildIsolation.test.ts       ← dist/에서 viewer.html·candidates/ 제외 확인 테스트
└── vite.config.ts                   ← 개발/프로덕션 빌드 분리 설정
```

---

## 공용 4인 용병 풀 (JA 방식 — 2 vs 2)

4명의 용병은 고정 팀 소속이 없는 **단일 중립 풀**에 속한다. 어떤 용병이든 아군 또는 라이벌로 출전할 수 있으며 **중복 출전은 절대 금지**한다(`allyIds.length === 2`, `rivalIds = 전체.filter(미고용)`).

| 용병 ID | 콜사인 | 기본 생성 모델 | 역할 / 물총 타입 | 외형 실루엣 및 고유 팔레트 (프롬프트 가이드) | 최대 AP | 최대 건조도 | 사거리 | 기본 명중 | 사격 AP | 젖음 피해 |
|---|---|---|---|---|---:|---:|---:|---:|---:|---:|
| `merc_rex` | **REX** | `nb3` | 밸런스 / 슈퍼소커 라이플 | 산호-오렌지 래시가드, 파란 고글, 클래식 노랑/시안 슈퍼소커 라이플 | 10 | 100 | 5 | 85% | 4 | 38 |
| `merc_vix` | **VIX** | `gpt-image` | 저격형 / 고압 펌프 랜스 | 틸-그린 웻슈트 조끼, 선바이저, 길고 날씬한 화이트/코발트 고압 물총 랜스 | 9 | 80 | 7 | 92% | 5 | 46 |
| `merc_kai` | **KAI** | `nb3` | 기동형 / 쌍물총 | 밝은 노랑 탱크톱·헤드밴드, 슬림 시안 물팩, 네온 핑크 쌍물총 | 12 | 85 | 4 | 82% | 3 | 30 |
| `merc_bruno` | **BRUNO** | `gpt-image` | 탱커 / 대형 워터캐논 | 짙은 네이비/레드 구조대 조끼, 초대형 투명 백팩 탱크, 묵직한 스틸/오렌지 캐논 | 8 | 130 | 4 | 78% | 4 | 48 |

> 위 2+2 모델 배정은 `assets/selection.json` 기본값이며 코드 수정 없이 언제든 슬롯 단위로 교체할 수 있다.

### 전장 피아 식별 (팀 무관 중립 스프라이트)
- **아군 스쿼드 (Allies):** 발밑 **시안/에메랄드 아이소메트릭 마름모 링** + 머리 위 파랑/초록 미니 건조도 바. 현재 조작 중인 아군 타일에는 움직이는 **노랑/흰색 선택 브래킷**을 추가 표시한다.
- **라이벌 스쿼드 (Rivals):** 발밑 **크림슨/오렌지 아이소메트릭 마름모 링** + 머리 위 빨강/주황 미니 건조도 바.

---

## 에셋 규격 및 제로-리터칭 자동 후처리 파이프라인

### 1. 기준 픽셀 그리드 및 시점 (옵션 B)

- **투영:** 2:1 픽셀아트 아이소메트릭(`TILE_W = 64`, `TILE_H = 32`).
- **논리 해상도:** 내부 `640×360` 픽셀 캔버스에 렌더링하고 CSS 정수 배율(`image-rendering: pixelated`)로 확대해 90년대 패키지 게임의 선명한 도트 감성을 유지한다.
- **캐릭터 방향 (대각선 4방향 = 실질 2방향 생성 + 런타임 좌우반전):**
  - **`SE`**(앞대각 오른쪽 조준) 생성 → 런타임 좌우반전으로 **`SW`**(앞대각 왼쪽) 표현
  - **`NE`**(뒤대각 오른쪽 조준) 생성 → 런타임 좌우반전으로 **`NW`**(뒤대각 왼쪽) 표현

### 2. 필수 에셋 슬롯 (1일 컷 4인 용병 세트)

| 슬롯 ID | 분류 | 논리 크기 (px) | 레이아웃 / 프레임 | 앵커 `(x, y)` | 비고 |
|---|---|---|---|---|---|
| `merc_rex_se`, `merc_rex_ne` | 캐릭터 | `64×64` / 프레임 | 5행 × 4열 (`idle:2`, `walk:4`, `crouch:2`, `shoot:3`, `soaked:2`) | `(32, 56)` | 반전으로 `SW`/`NW` 표현 |
| `merc_vix_se`, `merc_vix_ne` | 캐릭터 | `64×64` / 프레임 | 동일 5동작 그리드 (`crouch:1..2`, `shoot:2..3`, `soaked:1..2` 유연 수용) | `(32, 56)` | 반전으로 `SW`/`NW` 표현 |
| `merc_kai_se`, `merc_kai_ne` | 캐릭터 | `64×64` / 프레임 | 동일 5동작 그리드 | `(32, 56)` | 반전으로 `SW`/`NW` 표현 |
| `merc_bruno_se`, `merc_bruno_ne` | 캐릭터 | `64×64` / 프레임 | 동일 5동작 그리드 | `(32, 56)` | 반전으로 `SW`/`NW` 표현 |
| `portrait_rex`, `portrait_vix`, `portrait_kai`, `portrait_bruno` | 초상화 | `64×64` | 1프레임 (선택적 2번째 프레임: 젖음 표정) | `(0, 0)` | 고용 화면 및 90년대 JA HUD |
| `tile_nonslip` | 바닥 타일 | `64×32` | 1프레임 (아이소메트릭 마름모) | `(32, 16)` | 수영장 논슬립 타일 |
| `tile_deck` | 바닥 타일 | `64×32` | 1프레임 (아이소메트릭 마름모) | `(32, 16)` | 나무 데크 |
| `tile_water` | 바닥 타일 | `64×32` / 프레임 | 가로 3프레임 스트립 | `(32, 16)` | 얕은 풀장 물결 (이동 2 AP) |
| `prop_sunbed` | 엄폐물 | `64×64` | 1프레임 | `(32, 54)` | `half` 엄폐 |
| `prop_flamingo` | 엄폐물 | `64×64` | 1프레임 | `(32, 54)` | `half` 엄폐 (플라밍고 튜브) |
| `prop_icebox` | 엄폐물 | `64×64` | 1프레임 | `(32, 54)` | `half` 엄폐 |
| `prop_umbrella` | 엄폐물 | `64×96` | 1프레임 | `(32, 86)` | `full` 엄폐 (비치파라솔) |
| `prop_lifeguard` | 엄폐물 | `64×96` | 1프레임 | `(32, 86)` | `full` 엄폐 (안전요원 의자) |
| `fx_splash` | 이펙트 | `48×48` / 프레임 | 가로 4프레임 스트립 | `(24, 24)` | 물보라 피격 이펙트 |

> **파이프라인 유연성:** `assets/pipeline.config.json`은 통합 5×4 시트(`merc_rex_se.png`)와 동작별 가로 스트립 파일(`merc_rex_se_idle.png`, `merc_rex_se_walk.png` 등)을 모두 지원해 자동으로 단일 처리 시트로 조립한다.

### 3. 자동 제로-리터칭 후처리 단계 (`scripts/process-assets.mjs`)

1. **스마트 배경 제거:**
   - 입력 PNG에 이미 투명 영역(`alpha < 10` 픽셀이 5% 초과)이 있으면 알파를 유지하고 반투명 테두리를 정리(`alpha < 128 → 0`, `>= 128 → 255`, 단 `fx_splash`는 2단계 반투명 허용)한다.
   - 불투명 배경이면 4개 테두리에서 시작하는 **경계 시드 BFS 플러드필**로 크로마키(`#FF00FF`) 또는 모서리 샘플 색상을 허용 오차(기본 유클리드 RGB `38`) 내에서 제거하고 1패스 마젠타 프린지 제거(despill)를 수행한다.
2. **그리드 슬라이싱 & 내측 여백 절단:**
   - `pipeline.config.json`에 따라 균일 셀로 분할하며, AI 모델이 그린 셀 경계선을 잘라낼 수 있도록 셀 내부 여백(inset) 옵션을 제공한다.
3. **최근접 이웃 픽셀 축소:**
   - 프레임별 불투명 바운딩 박스를 트림한 뒤 `sharp`의 `kernel: 'nearest'`로 균일 축소해 도트 선명도를 유지한다.
4. **발 앵커 자동 정규화 (프레임 흔들림 제거):**
   - 각 캐릭터·프롭 프레임의 **최하단 불투명 픽셀 행을 정확히 `anchorY`에 맞추고 가로 중심을 `anchorX`에 정렬**해 Aseprite 편집 없이도 걷기/사격 시 상하좌우 흔들림을 제거한다.
5. **아이소메트릭 마름모 타일 마스킹:**
   - 바닥 타일(`64×32`)에 정확한 2:1 픽셀 마름모 알파 마스크를 적용해 인접 타일 이음새의 잔여 픽셀을 없앤다.
6. **객관적 감사 지표 출력 (`reports/asset-audit.json`):**
   - 후보별 유효 프레임 수, 프레임 간 높이 편차(px), 불투명 픽셀 커버리지, 타일 경계 색상 연속성 점수를 자동 기록한다.
7. **최종 1벌 활성 팩 조립:**
   - `assets/selection.json`을 읽어 선택된 처리 PNG만 `public/assets/active/`에 복사하고 `public/assets/manifest.json`을 생성한다.

---

## 개발자 전용 스프라이트/에셋 뷰어 (`viewer.html`)

로컬 개발(`npm run dev` → `/viewer.html`)에서만 접근 가능하며 `dist/` 빌드에는 포함되지 않고 `index.html`에서도 링크하지 않는다.

1. **용병 애니메이션 인스펙터:**
   - 용병 4명(`REX`, `VIX`, `KAI`, `BRUNO`) 및 `fx_splash` 선택, 소스(`active`, `nb3`, `gpt-image`), 방향(`SE`, `NE`, 실시간 반전 `SW`, `NW`), 동작(`idle`, `walk`, `crouch`, `shoot`, `soaked`) 전환.
   - 재생/일시정지, 프레임 단위 이동, FPS(`2–12`), 정수 줌(`1×–8×`), 배경 전환(체커보드/수영장 타일/다크/마젠타).
   - 디버그 오버레이: **발 앵커 십자선**, **프레임 바운딩 박스**, **어니언스킨(이전 프레임 30% 잔상)**, **아군(시안)/라이벌(크림슨) 발밑 링 프리뷰 토글**.
2. **아이소메트릭 타일셋 이음새 인스펙터:**
   - 선택한 바닥 타일(`tile_nonslip`, `tile_deck`, 3프레임 `tile_water`)을 `5×5` 아이소메트릭 카펫으로 배치해 `1×–4×` 줌과 선택적 마름모 외곽선 토글로 이음새·물결 루프를 검수한다.
3. **프롭 알파 & Y-정렬 인스펙터:**
   - 엄폐물 5종에 대해 고대비 배경(블랙/마젠타)으로 알파 프린지를 점검하고, 용병 4명 중 한 명을 프롭 **뒤/앞**에 배치해 Y-정렬 가림과 엄폐 높이를 실시간 확인한다.
4. **NB3 vs GPT Image 비교 패널:**
   - 타일·프롭·FX의 **동일 슬롯 좌우 비교**와 용병 **`2 × nb3` vs `2 × gpt-image` 교차 라인업 동기화 비교**를 모두 지원하며 `reports/asset-audit.json` 지표를 함께 표시한다.

---

## 플레이 가능 웹 데모 게임플레이 및 90년대 JA HUD (`index.html`)

### 1. 게임 루프 및 화면 구성
- **타이틀 화면:** 90년대 패키지 게임 감성의 레트로 픽셀 오버레이("SPLASH ALLIANCE — WATERPARK MERCENARY SKIRMISH")와 `[ HIRE SQUAD ]`, `[ HOW TO PLAY ]` 버튼.
- **실전 훈련장 (`BOOT CAMP`):** 타이틀의 `[ HOW TO PLAY ]`에서 진입한다. REX·KAI 대 VIX·BRUNO 고정 배치의 실제 전투 엔진 위에서 이동 → 웅크리기 → 아군 전환 → 사격 → `WATCH`/`INTERRUPT!` 5단계를 교관 통신 배너와 전장 목표 표시로 안내한다. 진행 규칙은 `src/game/tutorialFlow.ts`의 순수 함수가 맡고, AP 고갈·순서 이탈·조기 승패에서도 진행이 막히지 않는다. 완료 후 `[ HIRE SQUAD ]`, `[ CONTINUE SKIRMISH ]`, `[ REPLAY ]`를 제공한다.
- **전술 교범 (`src/game/tutorialScreen.ts`):** 드래프트, AP·이동, 엄폐·명중률, 조작을 2×2 카드 한 화면에 정리한다. 전투 상단 바의 `[ ? HELP ]`와 실전 훈련장의 `[ ? MANUAL ]`에서 모달로 연다. 모달이 열린 동안 전투 단축키는 멈추고 `Esc`, `[ CLOSE ]`, 배경 클릭으로 닫는다. 진행 중인 라이벌 행동은 멈추지 않으며, 그 사이 승패가 나면 모달을 닫고 결과를 표시한다.
- **용병 고용 화면 (`src/game/hireScreen.ts` — 90년대 JA A.I.M. 스타일):**
  - 2×2 전술 터미널 그리드에 4명의 용병 프로필 카드(프레임된 `64×64` 초상화, 콜사인, 물총 타입, 한 줄 소개, 스탯 바 `AP`/`DRY`/`RNG`/`ACC`/`DMG`)를 표시한다.
  - 카드를 클릭해 최대 2명을 `HIRED (YOUR SQUAD)`로 선택(중복 불가)하면 나머지 2명에 자동으로 `RIVAL SQUAD` 배지가 붙는다.
  - 정확히 2명이 선택되면 `[ DEPLOY SQUAD (2/2) ]` 버튼이 활성화되어 전투로 진입한다.
- **전투 화면:** `12×12` 아이소메트릭 워터파크 전장 캔버스 + 하단 고정 90년대 JA 전술 커맨드 바.
- **임무 결과 오버레이:** `MISSION COMPLETE! (RIVAL SQUAD SOAKED)` 또는 `SQUAD SOAKED! (MISSION FAILED)`와 턴 수·명중률·MVP 용병 표시, `[ REMATCH ]` 및 `[ HIRE NEW SQUAD ]` 버튼 제공.

### 2. 핵심 전술 규칙 (2 vs 2 스커미시)
- **전장:** 논슬립 타일, 나무 데크, 중앙/측면 얕은 풀장(`tile_water`), 8~10개의 엄폐물 프롭, 대칭형 2vs2 스폰 구역(남서 데크 vs 북동 데크)을 갖춘 고정 `12×12` 맵.
- **플레이어 턴 (아군 2명 자유 전환):**
  - 턴 시작 시 생존한 아군 2명이 각자의 `최대 AP`를 회복한다.
  - 하단 HUD 초상화 클릭, 맵 위 아군 클릭, 또는 `Tab` 키로 아군 2명을 자유롭게 오가며 협동 기동·교차 사격 후 `[ END TURN ]`을 누른다.
- **행동 및 AP 비용:**
  - **이동:** 도달 가능한 하이라이트 타일 클릭 시 대각선 4방향 최단 경로로 이동하며 스텝마다 방향 스프라이트를 전환한다. 비용은 데크/논슬립 `1 AP`, `tile_water` `2 AP`. 이동 시 웅크리기 상태는 자동 해제된다.
  - **자세 전환 (`STAND` ↔ `CROUCH`):** `2 AP`. 웅크리면 본인 사격 명중 `+10%`, 피격 명중 `-15%` 보정을 받고 `crouch` 스프라이트로 전환된다.
  - **물총 사격:** 활성 용병의 `사격 AP`(`3–5 AP`) 소모. 사격 모드에서 라이벌에 마우스를 올리면 실시간 **명중률(%)**, **엄폐 상태(`NONE`/`HALF`/`FULL`)**, **사거리 여부**, **예상 젖음 피해**를 표시한다.
    - 기본 명중률 = `공격자 기본 명중 - max(0, 거리 - 최적 사거리) * 10` (`최대 사거리` 초과 시 사격 불가)
    - 공격선 기준 인접 방향성 엄폐: `half` `-25%`, `full` `-45%`
    - 공격자 웅크림 `+10%`, 대상 웅크림 `-15%`
    - 최종 명중률은 `[15%, 95%]`로 클램프
    - `shoot` 애니메이션 → 픽셀 물줄기 발사 → `fx_splash` 물보라 + 플로팅 텍스트(`SPLASH -38`, `MISS!`, `SOAKED!`) 재생
    - 건조도 `0` 도달 시 `soaked` 주저앉기 애니메이션을 재생하고 전투 불능 처리한다.
  - **자동 인터럽트 (`WATCH` → `INTERRUPT!`, 양 팀 공통):**
    - 대기 팀의 생존 유닛은 남은 AP가 `사격 AP` 이상이면 자동으로 `WATCH` 상태가 된다. 우선권은 `남은 AP + 웅크리기 2`이다.
    - 전방 180° 시야각: `WATCH`는 경계자가 바라보는 방향의 정면과 양 측면(내적 `0` 이상)에서만 발동한다. 등 뒤는 사각이므로 우회 이동과 후방 사격으로 인터럽트를 피할 수 있다. 자기 턴의 일반 사격은 360° 자유 조준이며 표적 쪽으로 자동 회전한다.
    - 이동 저지: 이동 중 경계자의 전방 시야각·시야·사거리에 든 첫 타일에서 가장 우선권이 높은 1명(동률이면 명중률, 로스터 순)이 사격한다. 이동은 명중 여부와 무관하게 그 타일에서 멈추고 걸은 만큼만 AP를 쓴다.
    - 사격 대응: 공격자를 전방 시야각에 두고 우선권이 **엄격히 높은** 경계자가 먼저 쏜다. 공격자가 젖으면 원래 사격은 AP 소모 없이 취소되고, 버티면 이어서 발사된다.
    - 전장에는 대기 팀 건조도 바 위에 바라보는 방향 화살표가 붙은 `WATCH` 태그를, 아군 HUD 카드에는 사격 AP가 남아 있을 때 `WATCH` LED를 표시한다. `WATCH` 라이벌에 마우스를 올리거나 상단 칩으로 살피면 그 라이벌의 경계 구역을 붉게 표시한다.
  - **제자리 방향 전환 (`1 AP`):** 활성 유닛이 자세를 유지한 채 `SE`/`SW`/`NW`/`NE` 중 한 방향으로 돌아선다. 이미 바라보는 방향이면 AP를 쓰지 않는다.
    - `L` 또는 `[ TURN (1 AP) ]`: 방향 전환 모드. 가리킨 타일 쪽 경계 구역(시안)과 방향 화살표를 미리 보여 주고, 클릭하면 확정한 뒤 이동 모드로 돌아간다. 자기 타일을 클릭하면 시계 방향으로 돈다. `L`·`Esc`·우클릭으로 취소한다.
    - `Q` / `E`: 반시계 / 시계 방향 즉시 90° 회전.
    - 라이벌 AI: 아군 경계 구역의 사각을 이동 경로 판단에 반영하고, 행동을 마친 뒤 가장 가까운 아군이 등 뒤에 있으며 `사격 AP + 1` 이상이 남았으면 그쪽으로 돌아서서 경계한다.
  - **승패 조건:** 라이벌 2명 전원 `soaked` 시 승리, 아군 2명 전원 `soaked` 시 패배.
- **라이벌 턴 AI (2인):**
  - 생존한 라이벌 2명이 300~450ms 시각적 호흡을 두고 순차 행동한다(사거리 내 엄폐 타일 탐색 → 이동 → 여유 AP로 웅크리기 → 기대 피해가 가장 높은 아군 사격).

### 3. 90년대 JA 하단 전술 HUD
- 베벨 처리된 슬레이트/메탈 프레임, 픽셀 타이포그래피, 앰버/시안 LED 표시등 스타일:
  - **좌측 (아군 2인 로스터):** 고용한 아군 2명의 초상화 카드(건조도·AP 미니 바, 젖음 배지, 활성 아군 앰버 하이라이트, 클릭 전환).
  - **중앙 (활성 용병 상태):** 무기명, 세그먼트 AP 게이지, 턴 배너(`PLAYER TURN` / `RIVAL TURN`), 1줄 전술 로그 티커.
  - **우측 (전술 명령 버튼):** `[ MOVE ]`, `[ SHOOT (X AP) ]`, `[ CROUCH / STAND (2 AP) ]`, `[ END TURN ]`.

---

## 코드 스타일

- TypeScript `strict: true`, `any` 금지, 명시적 인터페이스 사용.
- **코드 주석 전면 금지:** 모든 `.ts`, `.js`, `.mjs`, `.html`, `.css` 파일에서 `//`, `/* */`, JSDoc, `<!-- -->` 주석을 일절 작성하지 않는다.
- 순수 시뮬레이션 로직(`src/game/{roster,iso,mapData,pathfinding,combat,ai,state}.ts`)은 DOM/Canvas 의존성 없이 분리한다.
- 네이밍: 함수·변수 `camelCase`, 타입·인터페이스 `PascalCase`, 상수 `UPPER_SNAKE_CASE`, 에셋 파일 `kebab-case`.

```ts
export type MercId = 'merc_rex' | 'merc_vix' | 'merc_kai' | 'merc_bruno';

export interface SquadDraft {
  allyIds: [MercId, MercId];
  rivalIds: [MercId, MercId];
}

export function buildSquadDraft(
  selectedIds: readonly MercId[],
  rosterIds: readonly MercId[],
): SquadDraft {
  const uniqueAllies = Array.from(new Set(selectedIds));
  if (uniqueAllies.length !== 2) {
    throw new Error('Exactly 2 distinct mercenaries must be hired.');
  }

  const rivalIds = rosterIds.filter((id) => !uniqueAllies.includes(id));
  if (rivalIds.length !== 2) {
    throw new Error('Invalid mercenary pool state.');
  }

  return {
    allyIds: [uniqueAllies[0], uniqueAllies[1]],
    rivalIds: [rivalIds[0], rivalIds[1]],
  };
}
```

---

## 테스트 전략

- **프레임워크:** Vitest (`npm test`)
- **단위 및 계약 테스트 (`tests/`):**
  - `roster.test.ts`: 4인 용병 스탯 유효성, 정확히 2명 고용 → 남은 2명 라이벌 자동 편성, **중복 출전 금지** 검증.
  - `iso.test.ts`: `12×12` 전체 타일 투영·역변환 왕복 정확도 및 Y-정렬 깊이 순서 검증.
  - `pathfinding.test.ts`: 대각선 4방향 이동, 엄폐물·유닛 차단, `tile_water` `2 AP` 비용, AP 한도 컷오프 검증.
  - `combat.test.ts`: 방향성 엄폐(`none`/`half`/`full`), 용병별 사거리·명중·피해·사격 AP, 웅크리기 보정, `[15%, 95%]` 클램프, 아군 2인 전환, 2vs2 승패 판정 검증.
  - `interrupt.test.ts`: 경계 조건, 전방 180° 시야각과 사각, 제자리 방향 전환, 우선권, 이동 저지, 사격 대응·취소, 양 팀 대칭 검증.
  - `ai.test.ts`: 라이벌 AI 엄폐 선택·이동·사격 의사결정 검증.
  - `spriteRenderer.test.ts`: `SW`/`NW` 좌우반전 매핑 및 앵커 좌표 계산 검증.
  - `pipeline.test.ts`: 경계 플러드필 투명화, 최근접 이웃 축소, `anchorY` 하단 정렬, 2:1 마름모 마스크 대칭성 검증.
  - `manifest.test.ts`: `public/assets/manifest.json`의 4인 용병(`SE`/`NE`)·초상화 4장·타일·프롭·FX 무결성 검증.
  - `buildIsolation.test.ts`: `npm run build` 결과 `dist/`에 `index.html`과 `assets/active/`만 포함되고 `viewer.html`·`assets/candidates/`가 제외됨을 검증.
- **수동 브라우저 검수:** `/`에서 4명 중 2명 고용 → 2vs2 전투 완주(아군 전환·이동·웅크리기·사격·승패·재경기·새 스쿼드 고용) 및 `/viewer.html` 전 슬롯 검수, 콘솔 오류 0건 확인.

---

## 경계 규칙 (Boundaries)

- **항상 수행 (Always):**
  - 모든 문서와 커밋 메시지는 한글로 작성하고, 코드에는 주석을 일절 넣지 않는다.
  - 캔버스는 `ctx.imageSmoothingEnabled = false`와 정수 좌표(`Math.round`/`Math.floor`)를 유지한다.
  - 순수 시뮬레이션 로직은 DOM/Canvas와 분리해 Vitest 테스트로 검증한다.
  - 아군·라이벌 간 용병 중복 출전을 금지한다.
  - 모든 에셋 정렬·알파 정리·리사이즈는 수동 도트 편집 대신 `scripts/process-assets.mjs`와 `assets/pipeline.config.json`에서 자동 처리한다.
  - `viewer.html`과 `public/assets/candidates/`는 개발 전용으로 유지하고 `dist/`에서 제외한다.
- **먼저 질문 (Ask First):**
  - Phaser, PixiJS, React, Tailwind 등 무거운 외부 라이브러리나 백엔드 추가.
  - AI 에셋 생성 이후 타일 크기(`64×32`) 또는 캐릭터 프레임 크기(`64×64`) 변경.
  - V1 범위를 넘는 용병 풀 확장(5명 이상) 또는 다중 맵 추가.
- **절대 금지 (Never):**
  - 소스 코드·테스트·스크립트에 주석 작성, 영문 문서 또는 영문 커밋 메시지 작성.
  - 프로덕션 빌드에 개발자 전용 뷰어나 실시간 모델 A/B 스왑 UI 노출.
  - 전장 내 동일 용병 중복 출전 허용.
  - API 키·비밀값 커밋, 실패하는 테스트 삭제/스킵, 사용자에게 수동 도트 리터칭(Aseprite/Photoshop 등) 요구.

---

## 성공 기준 (Success Criteria)

1. **제로-리터칭 파이프라인 종단 동작:** `assets/raw/{nb3,gpt-image}/`에 원본 PNG를 넣고 `npm run assets:process`를 실행하면 수동 픽셀 편집 없이 배경 제거·프레임 슬라이싱·발 앵커 정렬·마름모 타일 마스킹·`public/assets/manifest.json` 갱신·`reports/asset-audit.json` 생성까지 완료된다.
2. **개발자 뷰어 4인 용병·타일·프롭 검수:** `npm run dev`의 `/viewer.html`에서 용병 4명(`SE`/`NE` + 반전 `SW`/`NW`, 5동작)의 어니언스킨·앵커 십자선·피아 링 프리뷰, `5×5` 타일 이음새·물결, 프롭 알파/Y-정렬, `nb3` vs `gpt-image` 비교가 정상 동작한다.
3. **90년대 JA 2vs2 웹 데모 플레이 완주:** `/`에서 타이틀 → 4인 용병 고용(2명 선택, 남은 2명 라이벌, 중복 금지) → 2vs2 아이소메트릭 1-맵 전투(아군 2인 전환, 용병별 스탯·무기, AP 이동, 자세 전환, 방향성 엄폐 명중률, 물줄기/물보라, 젖음 다운, 라이벌 AI, 2인 초상화 HUD) → 결과/재경기/새 스쿼드 고용까지 콘솔 오류 없이 플레이된다.
4. **프로덕션 빌드 격리:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`가 모두 통과하고, `dist/`에는 플레이 가능 데모와 최종 1벌 에셋(`assets/active/`)만 포함된다.

---

## 제외 범위 (V2 백로그)

- **용병 고용 예산 제한 및 계약금 경제:** V1은 1일 컷 조합 실험에 집중해 무료 2명 드래프트로 유지.
- **적군 랜덤 편성 및 6인 이상 확장 용병 풀:** 용병 풀이 4명을 넘길 때 미고용 용병 중 랜덤 편성으로 확장.
- **미러전(중복 용병 출전):** V1에서 명시적 금지(JA 고유 용병 정체성 유지).
- **게임 내 실시간 모델 A/B 스왑 UI:** 모델 비교는 제작 중 개발자 뷰어에서만 수행하고 배포본은 1벌로 고정.
- **8방향 캐릭터 스프라이트:** 1일 컷 AI 일관성을 위해 옵션 B 대각선 4방향(2방향 + 반전) 채택.
- **다중 맵·캠페인, 무기 교체·장전·인벤토리, 전장의 안개, 사운드/BGM, 모바일 터치 UI:** V1 범위 외.

---

## 미결 질문 (Open Questions)

없음 — 4인 용병 아키타입(`REX`/`VIX`/`KAI`/`BRUNO`), `2 × nb3 + 2 × gpt-image` 분담, 제로-리터칭 제약, 한글 문서·커밋 및 코드 주석 금지 규칙이 모두 확정되었다.
