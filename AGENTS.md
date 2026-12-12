# AGENTS.md — 스플래시 얼라이언스 (Splash Alliance)

## 프로젝트 개요

재기드 얼라이언스(Jagged Alliance)를 오마주한 90년대 패키지 게임 감성의 1일 컷 HTML5/JS 워터파크 물총 턴제 전술 웹 데모와, 수동 도트 리터칭 없는 자동 에셋 후처리 파이프라인 및 개발자 전용 스프라이트/에셋 뷰어를 구축한다.

- **핵심 규칙:** 공용 4인 용병 풀(`REX`, `VIX`, `KAI`, `BRUNO`)에서 플레이어가 2명을 고용하면 나머지 2명이 자동으로 라이벌 편성되는 **2vs2 스커미시** (중복 출전 금지)
- **에셋 분담:** 캐릭터 4종은 `2 × 나노바나나3(nb3) + 2 × GPT Image(gpt-image)`로 분담 생성하고, `assets/selection.json`으로 최종 1벌을 조립한다.
- **시점/방향:** 옵션 B — 아이소메트릭(`64×32`) + 대각선 4방향(`SE`/`NE` 생성 + 런타임 좌우반전으로 `SW`/`NW` 표현)

## 기준 문서 (작업 전 관련 섹션만 로드)

- 의도 문서: `docs/intent/splash-alliance.md`
- V1 상세 스펙: `SPEC.md`
- 구현 계획: `tasks/plan.md`
- 작업 체크리스트: `tasks/todo.md`

## 필수 언어·주석 규칙 (예외 없음)

1. **모든 문서는 한글로 작성한다.** (마크다운 문서, 설계 기록, 체크리스트, 리포트 설명 등)
2. **모든 커밋 메시지는 한글로 작성한다.**
   - 형식: `<타입>: <한글 요약>` (타입은 `feat`, `fix`, `refactor`, `test`, `docs`, `chore` 사용)
   - 예시: `feat: 4인 공용 용병 풀과 2vs2 중복 방지 드래프트 로직 추가`
3. **코드에서 주석은 전면 금지한다.**
   - `.ts`, `.js`, `.mjs`, `.html`, `.css`, `.json` 등 모든 코드·테스트·스크립트 파일에서 `//`, `/* */`, JSDoc, `<!-- -->` 주석을 일절 작성하지 않는다.
   - 의도는 주석 대신 명확한 함수명, 변수명, 타입명, 작은 순수 함수 분리로 드러낸다.

## 기술 스택

- **웹 앱:** Vite 6 + TypeScript 5 (`strict: true`) + Vanilla HTML5 Canvas 2D (`imageSmoothingEnabled = false`)
- **에셋 파이프라인:** Node.js 26 + `sharp` (`scripts/process-assets.mjs`, `scripts/generate-placeholders.mjs`)
- **테스트·품질:** Vitest 3, ESLint (flat config), `tsc --noEmit`

## 실행 명령어

```bash
npm install
npm run assets:placeholders
npm run assets:process
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run preview
```

## 코드 컨벤션 & 아키텍처

- **순수 시뮬레이션 분리:** `src/game/{roster,iso,mapData,pathfinding,combat,ai,state}.ts`에는 DOM 및 Canvas 의존성을 두지 않는다.
- **단일 에셋 계약:** 게임(`index.html`)과 개발자 전용 뷰어(`viewer.html`)는 동일한 `public/assets/manifest.json` 및 `src/assets/spriteRenderer.ts`를 공유한다.
- **픽셀 선명도 유지:** 모든 캔버스 렌더링은 `imageSmoothingEnabled = false`와 정수 좌표(`Math.round` / `Math.floor`)를 사용한다.
- **네이밍:** 함수·변수 `camelCase`, 타입·인터페이스 `PascalCase`, 상수 `UPPER_SNAKE_CASE`, 에셋 파일명 `kebab-case`, `any` 금지.

### 스타일 예시 (주석 금지 준수)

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

## 경계 규칙 (Boundaries)

### 항상 수행 (Always)
- `tasks/todo.md`의 의존성 순서대로 한 번에 하나의 태스크만 구현·검증·커밋한다.
- 커밋 전 `npm test`, `npm run typecheck`, `npm run lint` 통과와 주석 부재를 확인한다.
- 에셋 정렬·알파 정리·리사이즈 문제는 수동 도트 편집 대신 `scripts/process-assets.mjs`와 `assets/pipeline.config.json`에서 자동화한다.
- 아군·라이벌 스쿼드 간 용병 중복 출전을 금지하고, 피아 식별은 전장 발밑 링·미니 건조도 바 색상으로 처리한다.

### 먼저 질문 (Ask First)
- Phaser, PixiJS, React, Tailwind 등 무거운 외부 라이브러리나 백엔드 추가
- AI 에셋 생성 이후 타일 크기(`64×32`) 또는 캐릭터 프레임 규격(`64×64`) 변경
- V1 범위를 넘는 기능 확장(예산제, 적군 랜덤 편성, 5인 이상 풀, 다중 맵, 사운드, 모바일 대응)

### 절대 금지 (Never)
- 소스 코드·테스트·스크립트에 주석 작성
- 영어 문서 또는 영어 커밋 메시지 작성
- 프로덕션 빌드(`dist/`)에 `viewer.html`, `assets/candidates/`, 실시간 모델 A/B 스왑 UI 노출
- 실패하는 테스트를 삭제하거나 건너뛰어 빌드 통과 처리
- API 키·비밀값 커밋 또는 사용자에게 수동 도트 리터칭(Aseprite/Photoshop 등) 요구

## 세션 작업 흐름

1. 세션 시작 시 `AGENTS.md`, 현재 태스크에 해당하는 `SPEC.md` 섹션, `tasks/todo.md`, `git status`를 확인한다.
2. 테스트를 먼저 작성하거나 보강한 뒤 구현하고, 해당 태스크의 검증 명령을 실행한다.
3. 체크포인트마다 전체 테스트·타입체크·린트·빌드(필요 시 브라우저 검수)를 확인하고 `tasks/todo.md` 체크박스를 갱신한다.
4. 완료된 논리 단위는 한글 커밋 메시지로 원자적 커밋한다.
