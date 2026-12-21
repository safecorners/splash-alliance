import { describe, expect, it } from 'vitest';
import { MERC_IDS, type MercId, type PropSlotId } from '../src/assets/manifest';
import { canHoldInterrupt, getInterruptPriority } from '../src/game/combat';
import { createWaterparkMap, PROP_COVER_LEVELS, type TacticalMap } from '../src/game/mapData';
import { buildSquadDraft } from '../src/game/roster';
import {
  createBattleState,
  endTurn,
  fireWaterGun,
  getUnit,
  getUnitStats,
  isOnInterruptWatch,
  moveUnit,
  type ActionResult,
  type BattleState,
  type BattleUnit,
} from '../src/game/state';

type UnitPatches = Partial<Record<MercId, Partial<BattleUnit>>>;

const PICK_FIRST_RIVALS = () => 0;
const ALWAYS_HIT = () => 0;
const ALWAYS_MISS = () => 0.999;
const OUT_OF_PLAY: UnitPatches = {
  merc_vix: { x: 11, y: 11, ap: 0 },
  merc_bruno: { x: 11, y: 0, ap: 0 },
};

function createPropMap(...props: [PropSlotId, number, number][]): TacticalMap {
  const map = createWaterparkMap();
  return {
    ...map,
    tiles: map.tiles.map((row) => row.map(() => 'tile_deck')),
    props: props.map(([slotId, x, y]) => ({ slotId, x, y, cover: PROP_COVER_LEVELS[slotId] })),
  };
}

function patchUnits(state: BattleState, patches: UnitPatches): BattleState {
  return { ...state, units: state.units.map((unit) => ({ ...unit, ...patches[unit.id] })) };
}

function createPlayerTurn(patches: UnitPatches = {}, map = createPropMap()): BattleState {
  const draft = buildSquadDraft(['merc_rex', 'merc_vix'], MERC_IDS, PICK_FIRST_RIVALS);
  return patchUnits(patchUnits(createBattleState(draft, map), OUT_OF_PLAY), patches);
}

function createRivalTurn(patches: UnitPatches = {}, map = createPropMap()): BattleState {
  return patchUnits(patchUnits(endTurn(createPlayerTurn({}, map)).state, OUT_OF_PLAY), patches);
}

function requireSuccess<Result extends ActionResult>(result: Result): Extract<Result, { ok: true }> {
  if (!result.ok) {
    throw new Error(`Unexpected rejection ${result.reason}.`);
  }
  return result as Extract<Result, { ok: true }>;
}

describe('경계 상태와 우선권', () => {
  it('사격 AP가 남은 생존 유닛만 경계할 수 있고 대기 팀만 WATCH가 된다', () => {
    const state = createPlayerTurn({ merc_kai: { ap: 3 }, merc_bruno: { ap: 3 } });
    expect(isOnInterruptWatch(state, 'merc_kai')).toBe(true);
    expect(isOnInterruptWatch(state, 'merc_bruno')).toBe(false);
    expect(isOnInterruptWatch(state, 'merc_rex')).toBe(false);
    expect(isOnInterruptWatch(state, 'merc_otto')).toBe(false);
    expect(isOnInterruptWatch(patchUnits(state, { merc_kai: { soaked: true } }), 'merc_kai')).toBe(false);
    expect(isOnInterruptWatch({ ...state, outcome: 'ally_victory' }, 'merc_kai')).toBe(false);
    const rex = state.units[0];
    expect(rex && canHoldInterrupt(rex)).toBe(true);
    expect(isOnInterruptWatch(endTurn(state).state, 'merc_rex')).toBe(true);
  });

  it('웅크리면 우선권에 2를 더한다', () => {
    const rex = getUnit(createPlayerTurn({ merc_rex: { ap: 6 } }), 'merc_rex');
    if (!rex) {
      throw new Error('Missing unit.');
    }
    expect(getInterruptPriority(rex)).toBe(6);
    expect(getInterruptPriority({ ...rex, stance: 'crouch' })).toBe(8);
  });
});

describe('이동 저지 인터럽트', () => {
  const approach: UnitPatches = {
    merc_rex: { x: 1, y: 5, stance: 'crouch' },
    merc_kai: { x: 9, y: 5, ap: 7 },
  };

  it('처음 노출된 타일에서 멈추고 걸은 만큼만 AP를 쓴다', () => {
    const state = createPlayerTurn(approach);
    const result = requireSuccess(moveUnit(state, 'merc_rex', { x: 8, y: 5 }, ALWAYS_HIT));
    expect(result.interruptedAt).toEqual({ x: 5, y: 5 });
    expect(result.path).toEqual({
      steps: [2, 3, 4, 5].map((x) => ({ x, y: 5 })),
      apCost: 4,
    });
    expect(getUnit(result.state, 'merc_rex')).toMatchObject({ x: 5, y: 5, ap: 6, dryness: 70, stance: 'stand', facing: 'SE' });
    expect(getUnit(result.state, 'merc_kai')).toMatchObject({ ap: 4, facing: 'NW' });
    expect(getUnitStats(result.state, 'merc_kai')).toEqual({ shotsFired: 1, hits: 1, damageDealt: 30 });
    expect(result.state.log.slice(-2).map(({ message }) => message)).toEqual([
      'REX 이동 (4 AP).',
      '⚡ INTERRUPT! KAI → REX: 명중 -30.',
    ]);
    expect(getUnit(state, 'merc_rex')).toMatchObject({ x: 1, ap: 10 });
  });

  it('선제 사격 전후 상태를 분리해 돌려준다', () => {
    const result = requireSuccess(moveUnit(createPlayerTurn(approach), 'merc_rex', { x: 8, y: 5 }, ALWAYS_HIT));
    expect(result.interrupt).toMatchObject({ watcherId: 'merc_kai', targetId: 'merc_rex', resolution: { hit: true } });
    const before = result.interrupt?.stateBeforeInterrupt;
    expect(before && getUnit(before, 'merc_rex')).toMatchObject({ x: 5, ap: 6, dryness: 100 });
    expect(before && getUnit(before, 'merc_kai')).toMatchObject({ ap: 7 });
    expect(result.interrupt?.stateAfterInterrupt).toBe(result.state);
  });

  it('빗나가도 이동은 멈추고 살아남으면 남은 AP로 다시 움직일 수 있다', () => {
    const first = requireSuccess(moveUnit(createPlayerTurn(approach), 'merc_rex', { x: 8, y: 5 }, ALWAYS_MISS));
    expect(getUnit(first.state, 'merc_rex')).toMatchObject({ x: 5, ap: 6, dryness: 100 });
    const second = requireSuccess(moveUnit(first.state, 'merc_rex', { x: 8, y: 5 }, ALWAYS_MISS));
    expect(second.interruptedAt).toEqual({ x: 6, y: 5 });
    const third = requireSuccess(moveUnit(second.state, 'merc_rex', { x: 8, y: 5 }, ALWAYS_MISS));
    expect(third).toMatchObject({ interrupt: null, interruptedAt: null });
    expect(getUnit(third.state, 'merc_rex')).toMatchObject({ x: 8, ap: 3 });
  });

  it('AP 부족, 사거리 밖, 시야 차단, 젖은 경계자는 저지하지 못한다', () => {
    const wall = createPropMap(['prop_umbrella', 5, 5]);
    const cases = [
      createPlayerTurn({ ...approach, merc_kai: { x: 4, y: 5, ap: 2 } }),
      createPlayerTurn({ ...approach, merc_kai: { x: 9, y: 9 } }),
      createPlayerTurn({ merc_rex: { x: 2, y: 5 }, merc_kai: { x: 7, y: 5 } }, wall),
      createPlayerTurn({ ...approach, merc_kai: { x: 4, y: 5, soaked: true, dryness: 0 } }),
    ];
    for (const state of cases) {
      const result = requireSuccess(moveUnit(state, 'merc_rex', { x: 3, y: 5 }, ALWAYS_HIT));
      expect(result).toMatchObject({ interrupt: null, interruptedAt: null });
      expect(getUnit(result.state, 'merc_rex')).toMatchObject({ x: 3, y: 5, dryness: 100 });
    }
  });

  it('우선권, 명중률, 로스터 순으로 경계자 한 명만 사격한다', () => {
    const mover: UnitPatches = { merc_rex: { x: 5, y: 6 } };
    const interruptBy = (patches: UnitPatches) =>
      requireSuccess(moveUnit(createPlayerTurn({ ...mover, ...patches }), 'merc_rex', { x: 5, y: 5 }, ALWAYS_MISS));
    const byPriority = interruptBy({ merc_kai: { x: 4, y: 5, ap: 5 }, merc_bruno: { x: 8, y: 5, ap: 6 } });
    expect(byPriority.interrupt?.watcherId).toBe('merc_bruno');
    expect(getUnit(byPriority.state, 'merc_kai')?.ap).toBe(5);
    const byHitChance = interruptBy({ merc_kai: { x: 9, y: 5, ap: 6 }, merc_bruno: { x: 6, y: 5, ap: 6 } });
    expect(byHitChance.interrupt?.watcherId).toBe('merc_bruno');
    const byCrouch = interruptBy({ merc_kai: { x: 4, y: 5, ap: 6 }, merc_bruno: { x: 8, y: 5, ap: 6, stance: 'crouch' } });
    expect(byCrouch.interrupt?.watcherId).toBe('merc_bruno');
    const byRoster = interruptBy({
      merc_kai: { x: 5, y: 1, ap: 6, stance: 'crouch' },
      merc_bruno: { x: 5, y: 1, ap: 6, stance: 'crouch' },
    });
    expect(byRoster.interrupt?.preview.hitChance).toBe(72);
    expect(byRoster.interrupt?.watcherId).toBe('merc_kai');
  });

  it('아군도 라이벌 턴에 이동을 저지하고 마지막 라이벌을 적시면 승리한다', () => {
    const state = createRivalTurn({
      merc_rex: { x: 1, y: 5, ap: 4 },
      merc_kai: { x: 9, y: 5, dryness: 20 },
      merc_bruno: { soaked: true, dryness: 0 },
    });
    const result = requireSuccess(moveUnit(state, 'merc_kai', { x: 2, y: 5 }, ALWAYS_HIT));
    expect(result.interruptedAt).toEqual({ x: 6, y: 5 });
    expect(result.interrupt?.watcherId).toBe('merc_rex');
    expect(getUnit(result.state, 'merc_kai')).toMatchObject({ x: 6, soaked: true, ap: 9 });
    expect(getUnit(result.state, 'merc_rex')?.ap).toBe(0);
    expect(result.state.outcome).toBe('ally_victory');
  });

  it('활성 아군이 젖으면 생존한 아군으로 선택을 넘긴다', () => {
    const state = createPlayerTurn({ ...approach, merc_rex: { x: 1, y: 5, dryness: 20 } });
    const result = requireSuccess(moveUnit(state, 'merc_rex', { x: 8, y: 5 }, ALWAYS_HIT));
    expect(result.state).toMatchObject({ activeUnitId: 'merc_vix', outcome: 'ongoing' });
  });
});

describe('사격 직전 대응 인터럽트', () => {
  const duel: UnitPatches = { merc_rex: { x: 3, y: 5, ap: 6 }, merc_kai: { x: 5, y: 5, ap: 7 } };

  it('우선권이 높은 경계자가 먼저 쏘고 살아남은 공격자는 이어서 사격한다', () => {
    const result = requireSuccess(fireWaterGun(createPlayerTurn(duel), 'merc_rex', 'merc_kai', ALWAYS_HIT));
    expect(result).toMatchObject({
      cancelledByInterrupt: false,
      interrupt: { watcherId: 'merc_kai', targetId: 'merc_rex' },
      resolution: { hit: true, damageDealt: 38 },
    });
    expect(getUnit(result.state, 'merc_rex')).toMatchObject({ ap: 2, dryness: 70 });
    expect(getUnit(result.state, 'merc_kai')).toMatchObject({ ap: 4, dryness: 47 });
    expect(result.state.log.slice(-2).map(({ message }) => message)).toEqual([
      '⚡ INTERRUPT! KAI → REX: 명중 -30.',
      'REX → KAI: 명중 -38.',
    ]);
  });

  it('공격자가 젖으면 사격을 취소하고 사격 AP와 발사 기록을 남기지 않는다', () => {
    const state = createPlayerTurn({ ...duel, merc_rex: { ...duel.merc_rex, dryness: 30 } });
    const result = requireSuccess(fireWaterGun(state, 'merc_rex', 'merc_kai', ALWAYS_HIT));
    expect(result).toMatchObject({ cancelledByInterrupt: true, resolution: null });
    expect(getUnit(result.state, 'merc_rex')).toMatchObject({ soaked: true, ap: 6 });
    expect(getUnit(result.state, 'merc_kai')).toMatchObject({ dryness: 85, ap: 4 });
    expect(getUnitStats(result.state, 'merc_rex').shotsFired).toBe(0);
    expect(result.state.activeUnitId).toBe('merc_vix');
  });

  it('우선권이 같거나 낮으면 끼어들지 못하고 웅크리기 +2가 동률을 깬다', () => {
    const fireAgainst = (kai: Partial<BattleUnit>) =>
      requireSuccess(
        fireWaterGun(
          createPlayerTurn({ ...duel, merc_kai: { ...duel.merc_kai, ...kai } }),
          'merc_rex',
          'merc_kai',
          ALWAYS_MISS,
        ),
      );
    expect(fireAgainst({ ap: 5 }).interrupt).toBeNull();
    expect(fireAgainst({ ap: 6 }).interrupt).toBeNull();
    expect(fireAgainst({ ap: 6, stance: 'crouch' }).interrupt?.watcherId).toBe('merc_kai');
  });

  it('표적이 아닌 경계자도 공격자가 보이면 끼어들고 아군도 라이벌의 사격에 대응한다', () => {
    const state = createRivalTurn({
      merc_rex: { x: 3, y: 5, ap: 0 },
      merc_vix: { x: 9, y: 5, ap: 9 },
      merc_kai: { x: 5, y: 5, ap: 6 },
    });
    const result = requireSuccess(fireWaterGun(state, 'merc_kai', 'merc_rex', ALWAYS_HIT));
    expect(result.interrupt).toMatchObject({ watcherId: 'merc_vix', targetId: 'merc_kai' });
    expect(getUnit(result.state, 'merc_kai')).toMatchObject({ dryness: 39, ap: 3 });
    expect(getUnit(result.state, 'merc_rex')?.dryness).toBe(70);
  });

  it('공격 자체가 무효면 인터럽트도 발동하지 않는다', () => {
    const state = createPlayerTurn({ ...duel, merc_rex: { ...duel.merc_rex, ap: 3 } });
    expect(fireWaterGun(state, 'merc_rex', 'merc_kai', ALWAYS_HIT)).toEqual({ ok: false, state, reason: 'insufficient_ap' });
  });
});
