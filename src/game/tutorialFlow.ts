import type { MercId } from '../assets/manifest';
import { calculateShotPreview, canHoldInterrupt, CROUCH_ATTACK_BONUS, CROUCH_DEFENSE_PENALTY, CROUCH_INTERRUPT_BONUS } from './combat';
import type { GridPoint } from './iso';
import { createWaterparkMap, TILE_MOVE_COSTS, type SpawnPoint, type TacticalMap } from './mapData';
import { getMercProfile } from './roster';
import {
  createBattleState,
  getActiveUnit,
  getLivingUnits,
  getReachableTiles,
  getUnit,
  getUnitStats,
  STANCE_AP_COST,
  type BattleState,
} from './state';

export type TutorialStepId = 'move' | 'crouch' | 'switch' | 'shoot' | 'interrupt';

export interface TutorialStep {
  id: TutorialStepId;
  title: string;
  instruction: string;
  tip: string;
  instructorId: MercId;
  targetTile?: GridPoint;
  highlightUnitId?: MercId;
}

export interface TutorialProgress {
  readonly stepIndex: number;
  readonly completed: boolean;
}

export interface TutorialObjective extends GridPoint {
  label?: string;
}

const TUTORIAL_SPAWNS = {
  merc_rex: { x: 9, y: 7, facing: 'NE' },
  merc_kai: { x: 10, y: 3, facing: 'NW' },
  merc_vix: { x: 2, y: 10, facing: 'NE' },
  merc_bruno: { x: 7, y: 3, facing: 'SE' },
} as const satisfies Partial<Record<MercId, SpawnPoint>>;

const REX_SHOOT_AP = getMercProfile('merc_rex').shootAp;

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'move',
    title: '이동',
    instruction: '전장에서 GOAL 표시가 뜬 엄폐 타일을 클릭해 REX를 이동하세요.',
    tip: `데크·논슬립은 한 칸 ${TILE_MOVE_COSTS.tile_deck} AP, 얕은 풀장은 ${TILE_MOVE_COSTS.tile_water} AP. 물길은 느립니다.`,
    instructorId: 'merc_rex',
    targetTile: { x: 9, y: 6 },
  },
  {
    id: 'crouch',
    title: '자세 전환',
    instruction: `C 키 또는 [ CROUCH (${STANCE_AP_COST} AP) ] 버튼으로 웅크리세요.`,
    tip: `사격 +${CROUCH_ATTACK_BONUS}%, 피격 -${CROUCH_DEFENSE_PENALTY}%, 인터럽트 우선권 +${CROUCH_INTERRUPT_BONUS}. 이동하면 자동으로 일어섭니다.`,
    instructorId: 'merc_rex',
    highlightUnitId: 'merc_rex',
  },
  {
    id: 'switch',
    title: '아군 전환',
    instruction: 'Tab 키, 하단 KAI 초상화, 또는 전장 위 KAI를 클릭해 아군을 전환하세요.',
    tip: `REX의 남은 AP는 그대로 유지됩니다. ${REX_SHOOT_AP} AP 이상이면 WATCH로 대기합니다.`,
    instructorId: 'merc_kai',
    highlightUnitId: 'merc_kai',
  },
  {
    id: 'shoot',
    title: '조준 & 사격',
    instruction: '우클릭으로 조준 커서를 켜고, 라이벌 BRUNO를 클릭해 물총을 발사하세요.',
    tip: '라이벌에 마우스를 올리면 명중률·엄폐·사거리가 표시됩니다. 빗나가도 훈련은 진행됩니다.',
    instructorId: 'merc_kai',
    highlightUnitId: 'merc_bruno',
  },
  {
    id: 'interrupt',
    title: '자동 경계 WATCH & 턴 종료',
    instruction: 'WATCH LED가 켜진 아군을 확인하고 Space 또는 [ END TURN ]으로 턴을 넘기세요.',
    tip: '바라보는 전방 180° 시야·사거리에 라이벌이 들어오거나 쏘려 하면 INTERRUPT! 등 뒤는 사각이며 L·Q·E로 방향을 바꿉니다.',
    instructorId: 'merc_rex',
  },
];

export function createTutorialBattleState(map: TacticalMap = createWaterparkMap()): BattleState {
  return createBattleState(
    { allyIds: ['merc_rex', 'merc_kai'], rivalIds: ['merc_vix', 'merc_bruno'] },
    {
      ...map,
      allySpawns: [TUTORIAL_SPAWNS.merc_rex, TUTORIAL_SPAWNS.merc_kai],
      rivalSpawns: [TUTORIAL_SPAWNS.merc_vix, TUTORIAL_SPAWNS.merc_bruno],
    },
  );
}

export function createTutorialProgress(): TutorialProgress {
  return { stepIndex: 0, completed: false };
}

export function getTutorialStep({ stepIndex, completed }: TutorialProgress): TutorialStep | null {
  return completed ? null : (TUTORIAL_STEPS[stepIndex] ?? null);
}

function countAllyShots(state: BattleState): number {
  return state.units
    .filter((unit) => unit.team === 'ally')
    .reduce((total, unit) => total + getUnitStats(state, unit.id).shotsFired, 0);
}

function hasAllyMoved(previous: BattleState, next: BattleState): boolean {
  return next.units.some((unit) => {
    const before = getUnit(previous, unit.id);
    return unit.team === 'ally' && before !== null && (before.x !== unit.x || before.y !== unit.y);
  });
}

function hasSwitchedAlly(previous: BattleState, next: BattleState): boolean {
  return (
    previous.phase === 'player' &&
    next.phase === 'player' &&
    previous.activeUnitId !== next.activeUnitId &&
    getActiveUnit(next).team === 'ally'
  );
}

function isStepSatisfied(stepId: TutorialStepId, previous: BattleState, next: BattleState): boolean {
  const allyFired = countAllyShots(next) > countAllyShots(previous);
  switch (stepId) {
    case 'move':
      return hasAllyMoved(previous, next);
    case 'crouch':
      return getLivingUnits(next, 'ally').some((unit) => unit.stance === 'crouch');
    case 'switch':
      return hasSwitchedAlly(previous, next) || getLivingUnits(next, 'ally').length < 2;
    case 'shoot':
      return allyFired;
    case 'interrupt':
      return (previous.phase === 'rival' && allyFired) || next.turn > previous.turn;
  }
}

export function advanceTutorialProgress(
  progress: TutorialProgress,
  previous: BattleState,
  next: BattleState,
): TutorialProgress {
  if (progress.completed) {
    return progress;
  }
  if (next.outcome !== 'ongoing') {
    return { stepIndex: TUTORIAL_STEPS.length, completed: true };
  }
  let stepIndex = progress.stepIndex;
  let step = TUTORIAL_STEPS[stepIndex];
  while (step && isStepSatisfied(step.id, previous, next)) {
    stepIndex += 1;
    step = TUTORIAL_STEPS[stepIndex];
  }
  return stepIndex === progress.stepIndex ? progress : { stepIndex, completed: stepIndex === TUTORIAL_STEPS.length };
}

function findShootObjective(state: BattleState, preferredId: MercId | undefined): TutorialObjective | null {
  const active = getActiveUnit(state);
  const rivals = getLivingUnits(state, 'rival');
  const canHit = (shooter: typeof active, rival: typeof active): boolean =>
    calculateShotPreview(state.map, shooter, rival).canShoot;
  const targets = rivals.filter((rival) => canHit(active, rival));
  const target = targets.find((rival) => rival.id === preferredId) ?? targets[0];
  if (target) {
    return { x: target.x, y: target.y, label: 'SHOOT' };
  }
  const shooter = getLivingUnits(state, 'ally').find((ally) => rivals.some((rival) => canHit(ally, rival)));
  return shooter ? { x: shooter.x, y: shooter.y, label: 'CLICK' } : null;
}

export function getTutorialObjective(progress: TutorialProgress, state: BattleState): TutorialObjective | null {
  const step = getTutorialStep(progress);
  if (!step || state.phase !== 'player' || state.outcome !== 'ongoing') {
    return null;
  }
  const active = getActiveUnit(state);
  switch (step.id) {
    case 'move': {
      const goal = step.targetTile;
      const reachable = goal && getReachableTiles(state).some(({ x, y }) => x === goal.x && y === goal.y);
      return reachable ? { ...goal, label: 'GOAL' } : null;
    }
    case 'crouch':
      return active.ap >= STANCE_AP_COST ? { x: active.x, y: active.y, label: 'PRESS C' } : null;
    case 'switch': {
      const teammate = getLivingUnits(state, 'ally').find((unit) => unit.id !== active.id);
      return teammate ? { x: teammate.x, y: teammate.y, label: 'CLICK' } : null;
    }
    case 'shoot':
      return findShootObjective(state, step.highlightUnitId);
    case 'interrupt':
      return null;
  }
}

export function describeTutorialTip(progress: TutorialProgress, state: BattleState): string {
  const step = getTutorialStep(progress);
  if (!step) {
    return '';
  }
  if (state.phase !== 'player' || state.outcome !== 'ongoing') {
    return step.tip;
  }
  const active = getActiveUnit(state);
  const { callsign, shootAp } = getMercProfile(active.id);
  if (step.id === 'move' && getReachableTiles(state).length === 0) {
    return `${callsign}의 AP가 부족합니다. Tab으로 아군을 바꾸거나 Space로 턴을 넘기면 회복됩니다.`;
  }
  if (step.id === 'crouch' && active.ap < STANCE_AP_COST) {
    return `자세 전환에는 ${STANCE_AP_COST} AP가 필요합니다. Tab으로 아군을 바꾸거나 Space로 턴을 넘기세요.`;
  }
  if (step.id === 'shoot' && !findShootObjective(state, step.highlightUnitId)) {
    return active.ap < shootAp
      ? `${callsign}의 사격에는 ${shootAp} AP가 필요합니다. Space로 턴을 넘기면 AP가 회복됩니다.`
      : '사거리·시야 안에 라이벌이 없습니다. 가까이 이동하거나 Space로 턴을 넘기세요.';
  }
  if (step.id === 'interrupt' && !getLivingUnits(state, 'ally').some(canHoldInterrupt)) {
    return '남은 AP가 적어 WATCH가 꺼졌습니다. 이대로 턴을 넘겨도 훈련은 완료됩니다.';
  }
  return step.tip;
}
