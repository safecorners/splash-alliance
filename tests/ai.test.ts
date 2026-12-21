import { describe, expect, it } from 'vitest';
import { MERC_IDS, type MercId, type PropSlotId } from '../src/assets/manifest';
import { chooseNextRivalAction, planRivalUnitActions, type RivalAction } from '../src/game/ai';
import { calculateShotPreview, getDirectionalCover, type Rng } from '../src/game/combat';
import { createWaterparkMap, PROP_COVER_LEVELS, type TacticalMap } from '../src/game/mapData';
import { buildSquadDraft } from '../src/game/roster';
import {
  createBattleState,
  endTurn,
  fireWaterGun,
  getLivingUnits,
  getUnit,
  moveUnit,
  selectUnit,
  toggleUnitStance,
  type ActionResult,
  type BattleState,
  type BattleUnit,
} from '../src/game/state';

const PICK_FIRST_RIVALS = () => 0;
const ALWAYS_HIT = () => 0;
const ALWAYS_MISS = () => 0.999;
const MAX_ACTIONS_PER_UNIT = 20;

function createPropMap(...props: [PropSlotId, number, number][]): TacticalMap {
  const map = createWaterparkMap();
  return {
    ...map,
    tiles: map.tiles.map((row) => row.map(() => 'tile_deck')),
    props: props.map(([slotId, x, y]) => ({ slotId, x, y, cover: PROP_COVER_LEVELS[slotId] })),
  };
}

function requireState(result: ActionResult): BattleState {
  if (!result.ok) {
    throw new Error(`Unexpected rejection ${result.reason}.`);
  }
  return result.state;
}

function createRivalTurn(units: Partial<Record<MercId, Partial<BattleUnit>>>, map = createPropMap()): BattleState {
  const state = requireState(endTurn(createBattleState(buildSquadDraft(['merc_rex', 'merc_vix'], MERC_IDS, PICK_FIRST_RIVALS), map)));
  return { ...state, units: state.units.map((unit) => ({ ...unit, ...units[unit.id] })) };
}

function requireUnit(state: BattleState, unitId: MercId): Readonly<BattleUnit> {
  const unit = getUnit(state, unitId);
  if (!unit) {
    throw new Error(`Missing unit ${unitId}.`);
  }
  return unit;
}

function applyAction(state: BattleState, unitId: MercId, action: RivalAction, rng: Rng): BattleState {
  switch (action.type) {
    case 'select':
      return requireState(selectUnit(state, unitId));
    case 'move':
      return requireState(moveUnit(state, unitId, action.destination));
    case 'crouch':
      return requireState(toggleUnitStance(state, unitId));
    case 'shoot':
      return requireState(fireWaterGun(state, unitId, action.targetId, rng));
  }
}

function playUnit(state: BattleState, unitId: MercId, rng: Rng): { state: BattleState; actions: RivalAction[] } {
  const actions: RivalAction[] = [];
  let current = state;
  let action = chooseNextRivalAction(current, unitId);
  while (action) {
    expect(actions.length).toBeLessThan(MAX_ACTIONS_PER_UNIT);
    current = applyAction(current, unitId, action, rng);
    expect(requireUnit(current, unitId).ap).toBeGreaterThanOrEqual(0);
    actions.push(action);
    action = chooseNextRivalAction(current, unitId);
  }
  return { state: current, actions };
}

function playRivalTurn(state: BattleState, rng: Rng): BattleState {
  return getLivingUnits(state, 'rival').reduce((current, unit) => playUnit(current, unit.id, rng).state, state);
}

function createSequenceRng(seed: number): Rng {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return value / 2147483647;
  };
}

describe('라이벌 AI 행동 결정', () => {
  it('엄폐 없이 노출된 라이벌은 엄폐 타일로 이동한 뒤 사격한다', () => {
    const map = createPropMap(['prop_umbrella', 6, 6]);
    const state = createRivalTurn(
      {
        merc_rex: { x: 3, y: 6 },
        merc_vix: { x: 0, y: 11, soaked: true, dryness: 0 },
        merc_kai: { x: 8, y: 4 },
        merc_bruno: { x: 11, y: 0, soaked: true, dryness: 0 },
      },
      map,
    );
    const { state: finished, actions } = playUnit(state, 'merc_kai', ALWAYS_MISS);
    const cover = getDirectionalCover(map, requireUnit(finished, 'merc_rex'), requireUnit(finished, 'merc_kai'));
    expect(actions.some((action) => action.type === 'move')).toBe(true);
    expect(actions.some((action) => action.type === 'shoot')).toBe(true);
    expect(cover).toBe('full');
  });

  it('사거리 밖이면 아군 쪽으로 접근해 같은 턴에 사격한다', () => {
    const state = createRivalTurn({
      merc_rex: { x: 2, y: 6 },
      merc_vix: { x: 1, y: 11 },
      merc_kai: { x: 9, y: 6 },
      merc_bruno: { x: 11, y: 0 },
    });
    const before = calculateShotPreview(state.map, requireUnit(state, 'merc_kai'), requireUnit(state, 'merc_rex'));
    expect(before.inRange).toBe(false);
    const types = planRivalUnitActions(state, 'merc_kai').map((action) => action.type);
    expect(types.indexOf('move')).toBeGreaterThanOrEqual(0);
    expect(types.lastIndexOf('shoot')).toBeGreaterThan(types.indexOf('move'));
  });

  it('한 턴에 닿지 않는 거리에서도 가장 가까운 아군과의 거리를 좁힌다', () => {
    const state = createRivalTurn({
      merc_rex: { x: 0, y: 11 },
      merc_vix: { x: 1, y: 11 },
      merc_kai: { x: 10, y: 1 },
      merc_bruno: { x: 11, y: 0 },
    });
    const { state: finished } = playUnit(state, 'merc_bruno', ALWAYS_MISS);
    const bruno = requireUnit(finished, 'merc_bruno');
    expect(bruno.x + (11 - bruno.y)).toBeLessThan(18);
  });

  it('기대 피해가 더 높은 노출된 아군을 엄폐한 아군보다 우선 사격한다', () => {
    const map = createPropMap(['prop_umbrella', 5, 4]);
    const state = createRivalTurn(
      {
        merc_rex: { x: 4, y: 4 },
        merc_vix: { x: 6, y: 6 },
        merc_kai: { x: 11, y: 11 },
        merc_bruno: { x: 6, y: 4, ap: 4 },
      },
      map,
    );
    expect(planRivalUnitActions(state, 'merc_bruno')).toContainEqual({ type: 'shoot', targetId: 'merc_vix' });
  });

  it('같은 명중률이면 한 발에 젖는 아군을 마무리한다', () => {
    const units = {
      merc_rex: { x: 4, y: 6 },
      merc_vix: { x: 8, y: 6 },
      merc_kai: { x: 11, y: 0 },
      merc_bruno: { x: 6, y: 6, ap: 4 },
    };
    const weakRex = createRivalTurn({ ...units, merc_rex: { ...units.merc_rex, dryness: 40 } });
    const weakVix = createRivalTurn({ ...units, merc_vix: { ...units.merc_vix, dryness: 40 } });
    expect(planRivalUnitActions(weakRex, 'merc_bruno')).toContainEqual({ type: 'shoot', targetId: 'merc_rex' });
    expect(planRivalUnitActions(weakVix, 'merc_bruno')).toContainEqual({ type: 'shoot', targetId: 'merc_vix' });
  });

  it('사격 횟수를 줄이지 않는 여유 AP 2가 있으면 웅크린 뒤 사격한다', () => {
    const state = createRivalTurn({
      merc_rex: { x: 4, y: 6 },
      merc_vix: { x: 0, y: 11, soaked: true, dryness: 0 },
      merc_kai: { x: 11, y: 0 },
      merc_bruno: { x: 6, y: 6, ap: 6 },
    });
    const { state: finished, actions } = playUnit(state, 'merc_bruno', ALWAYS_MISS);
    expect(actions.map((action) => action.type)).toEqual(['select', 'crouch', 'shoot']);
    expect(requireUnit(finished, 'merc_bruno')).toMatchObject({ stance: 'crouch', ap: 0 });
  });

  it('여유 AP가 없으면 웅크리지 않고 사격만 하며 이미 웅크렸다면 일어서지 않는다', () => {
    const units = {
      merc_rex: { x: 4, y: 6 },
      merc_vix: { x: 0, y: 11 },
      merc_kai: { x: 11, y: 0 },
    };
    const tight = createRivalTurn({ ...units, merc_bruno: { x: 6, y: 6, ap: 5 } });
    const crouched = createRivalTurn({ ...units, merc_bruno: { x: 6, y: 6, ap: 6, stance: 'crouch' } });
    expect(planRivalUnitActions(tight, 'merc_bruno').map((action) => action.type)).not.toContain('crouch');
    expect(planRivalUnitActions(crouched, 'merc_bruno').map((action) => action.type)).not.toContain('crouch');
  });

  it('AP가 없거나 젖었거나 자기 턴이 아니거나 전투가 끝났으면 행동하지 않는다', () => {
    const state = createRivalTurn({
      merc_kai: { ap: 0 },
      merc_bruno: { soaked: true, dryness: 0 },
    });
    expect(planRivalUnitActions(state, 'merc_kai')).toEqual([]);
    expect(planRivalUnitActions(state, 'merc_bruno')).toEqual([]);
    expect(planRivalUnitActions(state, 'merc_rex')).toEqual([]);
    const ready = createRivalTurn({});
    expect(chooseNextRivalAction({ ...ready, phase: 'player' }, 'merc_kai')).toBeNull();
    expect(chooseNextRivalAction({ ...ready, outcome: 'rival_victory' }, 'merc_kai')).toBeNull();
  });

  it('이미 활성화된 라이벌에게는 선택 행동을 중복 발행하지 않는다', () => {
    const state = createRivalTurn({});
    expect(state.activeUnitId).toBe('merc_kai');
    expect(chooseNextRivalAction(state, 'merc_kai')?.type).not.toBe('select');
    expect(chooseNextRivalAction(state, 'merc_bruno')).toEqual({ type: 'select' });
  });

  it('첫 사격으로 대상이 젖으면 남은 AP는 살아 있는 아군에게만 사용한다', () => {
    const state = createRivalTurn({
      merc_rex: { x: 4, y: 6, dryness: 10 },
      merc_vix: { x: 6, y: 8 },
      merc_kai: { x: 6, y: 6 },
      merc_bruno: { x: 11, y: 0 },
    });
    const { state: finished, actions } = playUnit(state, 'merc_kai', ALWAYS_HIT);
    const targets = actions.flatMap((action) => (action.type === 'shoot' ? [action.targetId] : []));
    expect(targets.filter((targetId) => targetId === 'merc_rex')).toHaveLength(1);
    expect(targets).toContain('merc_vix');
    expect(requireUnit(finished, 'merc_rex').soaked).toBe(true);
  });

  it('모든 편성에서 두 라이벌이 규칙 위반 없이 행동하고 대기만 하는 아군을 제한 턴 안에 적신다', () => {
    const pairs = MERC_IDS.flatMap((first, index) =>
      MERC_IDS.slice(index + 1).map((second): [MercId, MercId] => [first, second]),
    );
    const drafts = pairs.flatMap((allyIds) =>
      pairs.filter((rivalIds) => !rivalIds.some((id) => allyIds.includes(id))).map((rivalIds) => ({ allyIds, rivalIds })),
    );
    expect(drafts).toHaveLength(90);
    drafts.forEach((draft, index) => {
      const rng = createSequenceRng(index + 7);
      let state = createBattleState(draft);
      const actedRivals = new Set<MercId>();
      while (state.outcome === 'ongoing') {
        expect(state.turn).toBeLessThan(15);
        const rivalTurn = requireState(endTurn(state));
        const finished = playRivalTurn(rivalTurn, rng);
        finished.units
          .filter((unit) => unit.team === 'rival' && unit.ap < requireUnit(rivalTurn, unit.id).ap)
          .forEach((unit) => actedRivals.add(unit.id));
        state = finished.outcome === 'ongoing' ? requireState(endTurn(finished)) : finished;
      }
      expect(state.outcome).toBe('rival_victory');
      expect(actedRivals.size).toBe(2);
    });
  });
});
