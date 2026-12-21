import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MercId } from '../src/assets/manifest';
import { chooseNextRivalAction } from '../src/game/ai';
import { calculateShotPreview, canHoldInterrupt, getDirectionalCover, isInForwardArc, type Rng } from '../src/game/combat';
import { createWaterparkMap, isTileBlocked } from '../src/game/mapData';
import {
  endTurn,
  fireWaterGun,
  getLivingUnits,
  getReachableTiles,
  getUnit,
  moveUnit,
  selectAlly,
  selectUnit,
  toggleUnitStance,
  turnUnit,
  type BattleState,
  type BattleUnit,
} from '../src/game/state';
import {
  advanceTutorialProgress,
  createTutorialBattleState,
  createTutorialProgress,
  describeTutorialTip,
  getTutorialObjective,
  getTutorialStep,
  TUTORIAL_STEPS,
  type TutorialProgress,
  type TutorialStepId,
} from '../src/game/tutorialFlow';

const ALWAYS_HIT: Rng = () => 0;
const ALWAYS_MISS: Rng = () => 0.999;
const RNG_CASES = [
  ['명중', ALWAYS_HIT],
  ['빗나감', ALWAYS_MISS],
] as const;

interface RivalTurn {
  states: BattleState[];
  watcherIds: MercId[];
}

function requireOk(result: { ok: boolean; state: BattleState }): BattleState {
  expect(result.ok).toBe(true);
  return result.state;
}

function readUnit(state: BattleState, id: MercId): Readonly<BattleUnit> {
  const unit = getUnit(state, id);
  if (!unit) {
    throw new Error(`Missing unit ${id}.`);
  }
  return unit;
}

function patchUnits(state: BattleState, patches: Partial<Record<MercId, Partial<BattleUnit>>>): BattleState {
  return { ...state, units: state.units.map((unit) => ({ ...unit, ...patches[unit.id] })) };
}

function progressAt(stepId: TutorialStepId): TutorialProgress {
  return { stepIndex: TUTORIAL_STEPS.findIndex(({ id }) => id === stepId), completed: false };
}

function moveRexToGoal(state: BattleState): BattleState {
  const goal = TUTORIAL_STEPS[0]?.targetTile;
  if (!goal) {
    throw new Error('The move step needs a target tile.');
  }
  const result = moveUnit(state, 'merc_rex', goal);
  expect(result.ok && result.interrupt).toBeNull();
  return requireOk(result);
}

function prepareWatch(): BattleState {
  const crouched = requireOk(toggleUnitStance(moveRexToGoal(createTutorialBattleState())));
  return requireOk(selectAlly(crouched, 'merc_kai'));
}

function playRivalTurn(start: BattleState, rng: Rng): RivalTurn {
  let state = requireOk(endTurn(start));
  const turn: RivalTurn = { states: [state], watcherIds: [] };
  const commit = (next: BattleState): void => {
    state = next;
    turn.states.push(next);
  };
  for (const { id } of getLivingUnits(state, 'rival')) {
    for (let action = chooseNextRivalAction(state, id); action; action = chooseNextRivalAction(state, id)) {
      if (action.type === 'move' || action.type === 'shoot') {
        const result =
          action.type === 'move'
            ? moveUnit(state, id, action.destination, rng)
            : fireWaterGun(state, id, action.targetId, rng);
        if (result.ok && result.interrupt) {
          turn.watcherIds.push(result.interrupt.watcherId);
          commit(result.interrupt.stateBeforeInterrupt);
          commit(result.interrupt.stateAfterInterrupt);
        }
        commit(requireOk(result));
      } else if (action.type === 'turn') {
        commit(requireOk(turnUnit(state, id, action.direction)));
      } else {
        commit(requireOk(action.type === 'select' ? selectUnit(state, id) : toggleUnitStance(state, id)));
      }
      if (state.outcome !== 'ongoing') {
        return turn;
      }
    }
  }
  commit(requireOk(endTurn(state)));
  return turn;
}

function followStates(progress: TutorialProgress, states: readonly BattleState[]): TutorialProgress {
  return states
    .slice(1)
    .reduce((current, next, index) => advanceTutorialProgress(current, states[index] ?? next, next), progress);
}

describe('부트 캠프 시나리오', () => {
  it('REX·KAI와 VIX·BRUNO를 서로 다른 빈 타일에 배치한다', () => {
    const map = createWaterparkMap();
    const { units, activeUnitId } = createTutorialBattleState();
    expect(units.map(({ id, team }) => [id, team])).toEqual([
      ['merc_rex', 'ally'],
      ['merc_kai', 'ally'],
      ['merc_vix', 'rival'],
      ['merc_bruno', 'rival'],
    ]);
    expect(activeUnitId).toBe('merc_rex');
    expect(new Set(units.map(({ x, y }) => `${x},${y}`)).size).toBe(4);
    expect(units.filter(({ x, y }) => isTileBlocked(map, x, y))).toEqual([]);
  });

  it('흐름 모듈과 의존 모듈 목록에 DOM·캔버스 접근이 없다', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../src/game/tutorialFlow.ts'), 'utf8');
    expect(source).not.toMatch(/document|window|HTMLElement|from '\.\/(renderer|battleController|domKit)'/);
  });

  it('다섯 단계를 순서대로 안내한다', () => {
    expect(TUTORIAL_STEPS.map(({ id }) => id)).toEqual(['move', 'crouch', 'switch', 'shoot', 'interrupt']);
    const copy = TUTORIAL_STEPS.map(({ instruction, tip }) => `${instruction} ${tip}`).join('\n');
    for (const phrase of ['1 AP', '2 AP', 'CROUCH (2 AP)', '+10%', '-15%', '+2', 'Tab', '우클릭', 'WATCH', 'Space', 'INTERRUPT!', '전방 180°', 'Q·E']) {
      expect(copy).toContain(phrase);
    }
  });
});

describe('부트 캠프 정석 진행', () => {
  it('1–2 AP 거리의 엄폐 타일로 이동해 웅크려도 REX가 WATCH를 유지한다', () => {
    const start = createTutorialBattleState();
    const goal = TUTORIAL_STEPS[0]?.targetTile;
    const reachable = getReachableTiles(start).find(({ x, y }) => x === goal?.x && y === goal?.y);
    expect(reachable?.apCost).toBeLessThanOrEqual(2);
    const moved = moveRexToGoal(start);
    const afterMove = advanceTutorialProgress(createTutorialProgress(), start, moved);
    expect(getTutorialStep(afterMove)?.id).toBe('crouch');
    expect(getDirectionalCover(moved.map, readUnit(moved, 'merc_bruno'), readUnit(moved, 'merc_rex'))).not.toBe('none');
    const crouched = requireOk(toggleUnitStance(moved));
    expect(getTutorialStep(advanceTutorialProgress(afterMove, moved, crouched))?.id).toBe('switch');
    expect(canHoldInterrupt(readUnit(crouched, 'merc_rex'))).toBe(true);
  });

  it('목표 타일에 도착한 REX는 NE를 바라보며 BRUNO를 전방 180°에 둔다', () => {
    const moved = moveRexToGoal(createTutorialBattleState());
    const rex = readUnit(moved, 'merc_rex');
    expect(rex.facing).toBe('NE');
    expect(isInForwardArc(rex, readUnit(moved, 'merc_bruno'))).toBe(true);
    expect(isInForwardArc({ ...rex, facing: 'SW' }, readUnit(moved, 'merc_bruno'))).toBe(false);
  });

  it('KAI로 전환하면 곧바로 BRUNO를 쏠 수 있다', () => {
    const ready = prepareWatch();
    const crouched = { ...ready, activeUnitId: 'merc_rex' as const };
    expect(getTutorialStep(advanceTutorialProgress(progressAt('switch'), crouched, ready))?.id).toBe('shoot');
    const preview = calculateShotPreview(ready.map, readUnit(ready, 'merc_kai'), readUnit(ready, 'merc_bruno'));
    expect(preview).toMatchObject({ canShoot: true, cover: 'none' });
    expect(preview.distance).toBeLessThanOrEqual(4);
    const bruno = readUnit(ready, 'merc_bruno');
    expect(getTutorialObjective(progressAt('shoot'), ready)).toEqual({ x: bruno.x, y: bruno.y, label: 'SHOOT' });
  });

  const branches = [1, 2, 3].flatMap((shots) =>
    RNG_CASES.flatMap(([kaiLabel, kaiRng]) =>
      RNG_CASES.map(([rivalLabel, rivalRng]) => ({ shots, kaiLabel, kaiRng, rivalLabel, rivalRng })),
    ),
  );

  it.each(branches)(
    'KAI가 $shots발 $kaiLabel, 라이벌 턴 $rivalLabel이어도 REX의 INTERRUPT!로 훈련이 끝난다',
    ({ shots, kaiRng, rivalRng }) => {
      let state = prepareWatch();
      let progress = progressAt('shoot');
      for (let shot = 0; shot < shots; shot += 1) {
        const fired = requireOk(fireWaterGun(state, 'merc_kai', 'merc_bruno', kaiRng));
        progress = advanceTutorialProgress(progress, state, fired);
        state = fired;
      }
      expect(getTutorialStep(progress)?.id).toBe('interrupt');
      const { states, watcherIds } = playRivalTurn(state, rivalRng);
      expect(watcherIds[0]).toBe('merc_rex');
      expect(followStates(progress, [state, ...states]).completed).toBe(true);
      expect(readUnit(states.at(-1) ?? state, 'merc_kai').soaked).toBe(false);
    },
  );
});

describe('진행 불가 방지', () => {
  it.each(RNG_CASES)('사격 없이 턴을 넘겨도 라이벌 턴의 인터럽트 사격(%s)으로 남은 단계를 마친다', (_label, rng) => {
    const ready = prepareWatch();
    const { states, watcherIds } = playRivalTurn(ready, rng);
    expect(watcherIds[0]).toBe('merc_kai');
    expect(followStates(progressAt('shoot'), [ready, ...states]).completed).toBe(true);
  });

  it('KAI가 먼저 이동해도 1단계가 끝나고, 라이벌 이동은 세지 않는다', () => {
    const start = createTutorialBattleState();
    const kaiMoved = patchUnits(start, { merc_kai: { x: 10, y: 2 } });
    const rivalMoved = patchUnits(start, { merc_vix: { x: 2, y: 11 } });
    expect(advanceTutorialProgress(createTutorialProgress(), start, kaiMoved).stepIndex).toBe(1);
    expect(advanceTutorialProgress(createTutorialProgress(), start, rivalMoved).stepIndex).toBe(0);
  });

  it('이미 웅크린 아군이 있으면 자세 단계를 즉시 통과한다', () => {
    const start = patchUnits(createTutorialBattleState(), { merc_kai: { stance: 'crouch' } });
    const progress = advanceTutorialProgress(createTutorialProgress(), start, moveRexToGoal(start));
    expect(getTutorialStep(progress)?.id).toBe('switch');
  });

  it('REX로 되돌아가는 전환도 인정하지만 라이벌 턴의 활성 유닛 변경은 세지 않는다', () => {
    const kaiActive = requireOk(selectAlly(createTutorialBattleState(), 'merc_kai'));
    const rexActive = requireOk(selectAlly(kaiActive, 'merc_rex'));
    expect(advanceTutorialProgress(progressAt('switch'), kaiActive, rexActive).stepIndex).toBe(3);
    const rivalPhase = requireOk(endTurn(kaiActive));
    expect(advanceTutorialProgress(progressAt('switch'), kaiActive, rivalPhase).stepIndex).toBe(2);
    expect(advanceTutorialProgress(progressAt('switch'), rivalPhase, requireOk(endTurn(rivalPhase))).stepIndex).toBe(2);
  });

  it('아군이 한 명만 남으면 전환 단계를 건너뛴다', () => {
    const start = patchUnits(createTutorialBattleState(), { merc_kai: { soaked: true, dryness: 0 } });
    expect(getTutorialStep(advanceTutorialProgress(progressAt('switch'), start, start))?.id).toBe('shoot');
  });

  it('AP를 모두 써서 인터럽트가 없어도 다음 플레이어 턴에 완료된다', () => {
    const exhausted = patchUnits(prepareWatch(), { merc_rex: { ap: 0 }, merc_kai: { ap: 0 } });
    expect(describeTutorialTip(progressAt('interrupt'), exhausted)).toContain('훈련은 완료됩니다');
    const { states, watcherIds } = playRivalTurn(exhausted, ALWAYS_MISS);
    expect(watcherIds).toEqual([]);
    expect(followStates(progressAt('interrupt'), [exhausted, ...states]).completed).toBe(true);
  });

  it.each(['move', 'crouch', 'shoot'] as const)('%s 단계에서 AP가 바닥나면 턴 종료를 안내하고 회복 후 목표를 다시 표시한다', (stepId) => {
    const exhausted = patchUnits(createTutorialBattleState(), { merc_rex: { ap: 0 }, merc_kai: { ap: 0 } });
    expect(getTutorialObjective(progressAt(stepId), exhausted)).toBeNull();
    expect(describeTutorialTip(progressAt(stepId), exhausted)).toContain('Space');
    const recovered = requireOk(endTurn(requireOk(endTurn(exhausted))));
    expect(followStates(progressAt(stepId), [exhausted, requireOk(endTurn(exhausted)), recovered]).stepIndex).toBe(
      progressAt(stepId).stepIndex,
    );
    expect(getTutorialObjective(progressAt(stepId), recovered)).not.toBeNull();
  });

  it('사거리 안에 라이벌이 없으면 접근을 안내한다', () => {
    const far = patchUnits(prepareWatch(), { merc_bruno: { x: 0, y: 10 } });
    expect(getTutorialObjective(progressAt('shoot'), far)).toBeNull();
    expect(describeTutorialTip(progressAt('shoot'), far)).toContain('가까이 이동');
  });

  it.each(['ally_victory', 'rival_victory'] as const)('어느 단계에서든 %s로 끝나면 즉시 완료된다', (outcome) => {
    const start = createTutorialBattleState();
    for (const { id } of TUTORIAL_STEPS) {
      const progress = advanceTutorialProgress(progressAt(id), start, { ...start, outcome });
      expect(progress.completed).toBe(true);
      expect(getTutorialStep(progress)).toBeNull();
      expect(getTutorialObjective(progress, start)).toBeNull();
    }
  });

  it('완료 이후에는 어떤 상태 변화에도 진행도가 바뀌지 않는다', () => {
    const start = createTutorialBattleState();
    const done: TutorialProgress = { stepIndex: TUTORIAL_STEPS.length, completed: true };
    expect(advanceTutorialProgress(done, start, moveRexToGoal(start))).toBe(done);
  });
});
