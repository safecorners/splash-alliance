import { describe, expect, it } from 'vitest';
import { MERC_IDS, type MercId, type PropSlotId } from '../src/assets/manifest';
import {
  calculateShotPreview,
  getDirectionalCover,
  hasLineOfSight,
  resolveShot,
  type Combatant,
} from '../src/game/combat';
import type { GridPoint } from '../src/game/iso';
import { createWaterparkMap, PROP_COVER_LEVELS, type TacticalMap } from '../src/game/mapData';
import { buildSquadDraft, getMercProfile, MERC_ROSTER } from '../src/game/roster';
import {
  createBattleState,
  endTurn,
  fireWaterGun,
  getActiveUnit,
  getReachableTiles,
  getUnit,
  getUnitStats,
  moveActiveUnit,
  moveUnit,
  selectAlly,
  selectUnit,
  toggleUnitStance,
  type ActionResult,
  type BattleState,
  type BattleUnit,
} from '../src/game/state';

const PICK_FIRST_RIVALS = () => 0;
const ALWAYS_HIT = () => 0;
const ALWAYS_MISS = () => 0.999;

function createPropMap(...props: [PropSlotId, number, number][]): TacticalMap {
  const map = createWaterparkMap();
  return {
    ...map,
    tiles: map.tiles.map((row) => row.map(() => 'tile_deck')),
    props: props.map(([slotId, x, y]) => ({ slotId, x, y, cover: PROP_COVER_LEVELS[slotId] })),
  };
}

function createCombatant(id: MercId, x: number, y: number, overrides: Partial<Combatant> = {}): Combatant {
  const { maxAp, maxDryness } = getMercProfile(id);
  return { id, team: 'ally', x, y, stance: 'stand', ap: maxAp, dryness: maxDryness, soaked: false, ...overrides };
}

function createRival(x: number, y: number, overrides: Partial<Combatant> = {}): Combatant {
  return createCombatant('merc_bruno', x, y, { team: 'rival', ...overrides });
}

function createState(units: Partial<Record<MercId, Partial<BattleUnit>>> = {}, map = createPropMap()): BattleState {
  const state = createBattleState(buildSquadDraft(['merc_rex', 'merc_vix'], MERC_IDS, PICK_FIRST_RIVALS), map);
  return { ...state, units: state.units.map((unit) => ({ ...unit, ...units[unit.id] })) };
}

function requireState(result: ActionResult): BattleState {
  if (!result.ok) {
    throw new Error(`Unexpected rejection ${result.reason}.`);
  }
  return result.state;
}

const DUEL_POSITIONS = {
  merc_rex: { x: 3, y: 5 },
  merc_vix: { x: 3, y: 7 },
  merc_kai: { x: 6, y: 5 },
  merc_bruno: { x: 6, y: 7 },
} as const;

describe('시야선', () => {
  const from = { x: 1, y: 5 };
  const to = { x: 7, y: 5 };

  it('트인 직선과 중간 half 엄폐물은 시야를 막지 않는다', () => {
    expect(hasLineOfSight(createPropMap(), from, to)).toBe(true);
    expect(hasLineOfSight(createPropMap(['prop_sunbed', 4, 5]), from, to)).toBe(true);
  });

  it('중간 full 엄폐물은 양방향 시야를 막는다', () => {
    const map = createPropMap(['prop_umbrella', 4, 5]);
    expect(hasLineOfSight(map, from, to)).toBe(false);
    expect(hasLineOfSight(map, to, from)).toBe(false);
  });

  it('공격자나 대상에 인접한 full 엄폐물은 시야를 막지 않는다', () => {
    expect(hasLineOfSight(createPropMap(['prop_umbrella', 2, 5]), from, to)).toBe(true);
    expect(hasLineOfSight(createPropMap(['prop_umbrella', 6, 5]), from, to)).toBe(true);
  });

  it('대각 모서리는 양쪽이 모두 full일 때만 막힌다', () => {
    const start = { x: 1, y: 1 };
    const end = { x: 6, y: 6 };
    expect(hasLineOfSight(createPropMap(['prop_umbrella', 4, 3]), start, end)).toBe(true);
    expect(hasLineOfSight(createPropMap(['prop_umbrella', 4, 3], ['prop_lifeguard', 3, 4]), start, end)).toBe(false);
  });

  it('모든 좌표 쌍에서 시야가 대칭이다', () => {
    const map = createWaterparkMap();
    const points: GridPoint[] = Array.from({ length: 144 }, (_, index) => ({ x: index % 12, y: Math.floor(index / 12) }));
    const asymmetric = points.flatMap((first) =>
      points.filter((second) => hasLineOfSight(map, first, second) !== hasLineOfSight(map, second, first)),
    );
    expect(asymmetric).toEqual([]);
  });
});

describe('방향성 엄폐', () => {
  const target = { x: 5, y: 5 };

  it.each([
    [{ x: 9, y: 5 }, 6, 5],
    [{ x: 1, y: 5 }, 4, 5],
    [{ x: 5, y: 9 }, 5, 6],
    [{ x: 5, y: 1 }, 5, 4],
  ] as const)('공격자 %o 쪽 인접 엄폐물만 적용된다', (attacker, x, y) => {
    expect(getDirectionalCover(createPropMap(['prop_icebox', x, y]), attacker, target)).toBe('half');
    expect(getDirectionalCover(createPropMap(['prop_lifeguard', x, y]), attacker, target)).toBe('full');
    const flanker = { x: 10 - attacker.x, y: 10 - attacker.y };
    expect(getDirectionalCover(createPropMap(['prop_lifeguard', x, y]), flanker, target)).toBe('none');
  });

  it('측면과 비인접 엄폐물은 무시한다', () => {
    const attacker = { x: 9, y: 5 };
    expect(getDirectionalCover(createPropMap(['prop_lifeguard', 5, 6]), attacker, target)).toBe('none');
    expect(getDirectionalCover(createPropMap(['prop_sunbed', 7, 5]), attacker, target)).toBe('none');
  });

  it('대각 사격은 공격선의 대각 이웃과 양쪽 직교 이웃 중 가장 높은 엄폐를 쓴다', () => {
    const attacker = { x: 8, y: 8 };
    expect(getDirectionalCover(createPropMap(['prop_sunbed', 6, 6]), attacker, target)).toBe('half');
    expect(getDirectionalCover(createPropMap(['prop_sunbed', 6, 5], ['prop_umbrella', 5, 6]), attacker, target)).toBe(
      'full',
    );
  });
});

describe('사격 미리보기', () => {
  it.each(MERC_ROSTER.map((profile) => [profile.id, profile] as const))(
    '%s의 무기 스탯과 사거리 경계를 적용한다',
    (id, profile) => {
      const attacker = createCombatant(id, 1, 5);
      expect(calculateShotPreview(createPropMap(), attacker, createRival(1 + profile.optimalRange, 5))).toEqual({
        canShoot: true,
        reason: null,
        hitChance: profile.baseAcc,
        cover: 'none',
        distance: profile.optimalRange,
        apCost: profile.shootAp,
        damage: profile.damage,
        inRange: true,
        hasLos: true,
      });
      expect(calculateShotPreview(createPropMap(), attacker, createRival(1 + profile.maxRange, 5))).toMatchObject({
        canShoot: true,
        hitChance: profile.baseAcc - (profile.maxRange - profile.optimalRange) * 10,
      });
      expect(calculateShotPreview(createPropMap(), attacker, createRival(2 + profile.maxRange, 5))).toMatchObject({
        canShoot: false,
        reason: 'out_of_range',
        inRange: false,
        hitChance: 0,
      });
    },
  );

  it('엄폐 보정은 half -25, full -45이다', () => {
    const attacker = createCombatant('merc_rex', 2, 5);
    const target = createRival(5, 5);
    expect(calculateShotPreview(createPropMap(['prop_sunbed', 4, 5]), attacker, target).hitChance).toBe(60);
    expect(calculateShotPreview(createPropMap(['prop_umbrella', 4, 5]), attacker, target).hitChance).toBe(40);
  });

  it('웅크리기 보정은 공격자 +10, 대상 -15이다', () => {
    const map = createPropMap();
    const attacker = createCombatant('merc_bruno', 2, 5);
    const crouchedAttacker = { ...attacker, stance: 'crouch' as const };
    const target = createCombatant('merc_rex', 4, 5, { team: 'rival' });
    const crouchedTarget = { ...target, stance: 'crouch' as const };
    expect(calculateShotPreview(map, crouchedAttacker, target).hitChance).toBe(88);
    expect(calculateShotPreview(map, attacker, crouchedTarget).hitChance).toBe(63);
    expect(calculateShotPreview(map, crouchedAttacker, crouchedTarget).hitChance).toBe(73);
  });

  it('최종 명중률을 15와 95로 클램프한다', () => {
    const sniper = createCombatant('merc_vix', 2, 5, { stance: 'crouch' });
    expect(calculateShotPreview(createPropMap(), sniper, createRival(5, 5)).hitChance).toBe(95);
    const kai = createCombatant('merc_kai', 1, 5);
    const hidden = createRival(5, 5, { stance: 'crouch' });
    expect(calculateShotPreview(createPropMap(['prop_umbrella', 4, 5]), kai, hidden).hitChance).toBe(15);
  });

  it('사격 불가 사유를 구분한다', () => {
    const map = createPropMap();
    const attacker = createCombatant('merc_rex', 2, 5);
    const target = createRival(5, 5);
    expect(calculateShotPreview(map, { ...attacker, ap: 3 }, target).reason).toBe('insufficient_ap');
    expect(calculateShotPreview(map, { ...attacker, ap: 4 }, target).canShoot).toBe(true);
    expect(calculateShotPreview(map, { ...attacker, soaked: true }, target).reason).toBe('attacker_soaked');
    expect(calculateShotPreview(map, attacker, { ...target, soaked: true }).reason).toBe('target_soaked');
    expect(calculateShotPreview(map, attacker, { ...target, team: 'ally' }).reason).toBe('same_team');
    expect(
      calculateShotPreview(createPropMap(['prop_umbrella', 4, 5]), attacker, createRival(6, 5)),
    ).toMatchObject({ canShoot: false, reason: 'no_line_of_sight', hasLos: false, inRange: true });
  });

  it('주입한 난수가 명중률 미만일 때만 명중하고 피해는 남은 건조도를 넘지 않는다', () => {
    const target = createRival(5, 5, { dryness: 20 });
    const preview = calculateShotPreview(createPropMap(), createCombatant('merc_rex', 2, 5), target);
    expect(resolveShot(preview, target, () => 0.849)).toEqual({
      hit: true,
      damageDealt: 20,
      remainingDryness: 0,
      targetSoaked: true,
    });
    expect(resolveShot(preview, target, () => 0.85)).toEqual({
      hit: false,
      damageDealt: 0,
      remainingDryness: 20,
      targetSoaked: false,
    });
  });
});

describe('전투 상태 초기화와 아군 전환', () => {
  it('아군 2명과 선발된 라이벌 2명을 최대 스탯으로 배치한다', () => {
    const map = createWaterparkMap();
    const state = createBattleState(buildSquadDraft(['merc_kai', 'merc_bruno'], MERC_IDS, PICK_FIRST_RIVALS));
    expect(state).toMatchObject({ phase: 'player', turn: 1, outcome: 'ongoing', activeUnitId: 'merc_kai' });
    expect(state.units.map((unit) => [unit.id, unit.team])).toEqual([
      ['merc_kai', 'ally'],
      ['merc_bruno', 'ally'],
      ['merc_rex', 'rival'],
      ['merc_vix', 'rival'],
    ]);
    const spawns = [...map.allySpawns, ...map.rivalSpawns];
    state.units.forEach((unit, index) => {
      const { maxAp, maxDryness } = getMercProfile(unit.id);
      expect(unit).toMatchObject({ ...spawns[index], ap: maxAp, dryness: maxDryness, stance: 'stand', soaked: false });
      expect(getUnitStats(state, unit.id)).toEqual({ shotsFired: 0, hits: 0, damageDealt: 0 });
    });
  });

  it('중복 출전 편성을 거부한다', () => {
    expect(() =>
      createBattleState({ allyIds: ['merc_rex', 'merc_vix'], rivalIds: ['merc_vix', 'merc_kai'] }),
    ).toThrow();
  });

  it('플레이어 턴에 생존 아군을 AP 소모 없이 자유롭게 오간다', () => {
    const initial = createState();
    const moved = requireState(moveActiveUnit(initial, { x: 4, y: 9 }));
    const switched = requireState(selectAlly(moved, 'merc_vix'));
    expect(getActiveUnit(switched)).toMatchObject({ id: 'merc_vix', ap: 9 });
    const returned = requireState(selectAlly(switched, 'merc_rex'));
    expect(getActiveUnit(returned)).toMatchObject({ id: 'merc_rex', ap: 9 });
  });

  it('젖은 아군과 라이벌은 선택할 수 없고 라이벌 턴에는 아군을 선택할 수 없다', () => {
    const state = createState({ merc_vix: { soaked: true, dryness: 0 } });
    expect(selectAlly(state, 'merc_vix')).toEqual({ ok: false, state, reason: 'unit_soaked' });
    expect(selectAlly(state, 'merc_kai')).toMatchObject({ ok: false, reason: 'not_ally' });
    const rivalTurn = requireState(endTurn(state));
    expect(selectAlly(rivalTurn, 'merc_rex')).toMatchObject({ ok: false, reason: 'not_unit_turn' });
    expect(requireState(selectUnit(rivalTurn, 'merc_bruno')).activeUnitId).toBe('merc_bruno');
  });
});

describe('이동과 자세', () => {
  it('자세 전환은 2 AP를 쓰고 이동하면 자동으로 일어선다', () => {
    const crouched = requireState(toggleUnitStance(createState()));
    expect(getActiveUnit(crouched)).toMatchObject({ stance: 'crouch', ap: 8 });
    expect(getActiveUnit(requireState(toggleUnitStance(crouched)))).toMatchObject({ stance: 'stand', ap: 6 });
    const result = moveActiveUnit(crouched, { x: 5, y: 9 });
    expect(result).toMatchObject({ ok: true, path: { apCost: 2 } });
    expect(getActiveUnit(requireState(result))).toMatchObject({ x: 5, y: 9, stance: 'stand', ap: 6 });
  });

  it.each([
    [{ x: 5, y: 10 }, 'SE'],
    [{ x: 3, y: 10 }, 'NW'],
    [{ x: 4, y: 11 }, 'SW'],
    [{ x: 4, y: 9 }, 'NE'],
  ] as const)('%o 이동 후 %s를 바라본다', (destination, facing) => {
    expect(getActiveUnit(requireState(moveActiveUnit(createState(), destination))).facing).toBe(facing);
  });

  it('AP 부족, 막힌 타일, 제자리 이동을 상태 변경 없이 거부한다', () => {
    const state = createState({ merc_rex: { ap: 1 } });
    expect(moveActiveUnit(state, { x: 4, y: 8 })).toEqual({ ok: false, state, reason: 'insufficient_ap' });
    expect(moveActiveUnit(state, { x: 7, y: 10 })).toMatchObject({ ok: false, reason: 'unreachable' });
    expect(moveActiveUnit(state, { x: 4, y: 10 })).toMatchObject({ ok: false, reason: 'already_there' });
    expect(toggleUnitStance(state)).toMatchObject({ ok: false, reason: 'insufficient_ap' });
  });

  it('젖은 유닛과 상대 턴 유닛은 행동할 수 없다', () => {
    const state = createState({ merc_vix: { soaked: true, dryness: 0 } });
    expect(moveUnit(state, 'merc_vix', { x: 7, y: 9 })).toMatchObject({ ok: false, reason: 'unit_soaked' });
    expect(toggleUnitStance(state, 'merc_vix')).toMatchObject({ ok: false, reason: 'unit_soaked' });
    expect(fireWaterGun(state, 'merc_vix', 'merc_kai')).toMatchObject({ ok: false, reason: 'unit_soaked' });
    expect(getReachableTiles(state, 'merc_vix')).toEqual([]);
    expect(moveUnit(state, 'merc_kai', { x: 7, y: 2 })).toMatchObject({ ok: false, reason: 'not_unit_turn' });
  });
});

describe('물총 사격', () => {
  it('명중 시 AP, 방향, 건조도, 통계를 갱신하고 이전 상태는 보존한다', () => {
    const state = createState({ ...DUEL_POSITIONS, merc_kai: { ...DUEL_POSITIONS.merc_kai, ap: 0 } });
    const result = fireWaterGun(state, 'merc_rex', 'merc_kai', ALWAYS_HIT);
    const next = requireState(result);
    expect(result).toMatchObject({ resolution: { hit: true, damageDealt: 38 }, preview: { hitChance: 85 } });
    expect(getUnit(next, 'merc_rex')).toMatchObject({ ap: 6, facing: 'SE' });
    expect(getUnit(next, 'merc_kai')).toMatchObject({ dryness: 47, soaked: false });
    expect(getUnitStats(next, 'merc_rex')).toEqual({ shotsFired: 1, hits: 1, damageDealt: 38 });
    expect(next.log).toHaveLength(state.log.length + 1);
    expect(getUnit(state, 'merc_kai')?.dryness).toBe(85);
  });

  it('빗나가도 AP와 발사 수는 소모된다', () => {
    const next = requireState(fireWaterGun(createState(DUEL_POSITIONS), 'merc_rex', 'merc_kai', ALWAYS_MISS));
    expect(getUnit(next, 'merc_rex')?.ap).toBe(6);
    expect(getUnit(next, 'merc_kai')?.dryness).toBe(85);
    expect(getUnitStats(next, 'merc_rex')).toEqual({ shotsFired: 1, hits: 0, damageDealt: 0 });
  });

  it('사거리 초과 사격과 AP 부족 사격을 거부한다', () => {
    const distant = createState();
    expect(fireWaterGun(distant, 'merc_rex', 'merc_kai', ALWAYS_HIT)).toEqual({
      ok: false,
      state: distant,
      reason: 'out_of_range',
    });
    const once = requireState(fireWaterGun(createState(DUEL_POSITIONS), 'merc_rex', 'merc_kai', ALWAYS_MISS));
    const twice = requireState(fireWaterGun(once, 'merc_rex', 'merc_kai', ALWAYS_MISS));
    expect(fireWaterGun(twice, 'merc_rex', 'merc_kai', ALWAYS_HIT)).toMatchObject({ reason: 'insufficient_ap' });
  });
});

describe('턴 전환과 승패', () => {
  it('턴을 넘기면 새 팀의 생존자만 AP를 회복하고 첫 생존자가 선택된다', () => {
    const state = createState({
      merc_rex: { ap: 1, soaked: true, dryness: 0 },
      merc_vix: { ap: 2 },
      merc_kai: { ap: 0, soaked: true, dryness: 0 },
      merc_bruno: { ap: 3 },
    });
    const rivalTurn = requireState(endTurn(state));
    expect(rivalTurn).toMatchObject({ phase: 'rival', turn: 1, activeUnitId: 'merc_bruno' });
    expect(rivalTurn.units.map((unit) => unit.ap)).toEqual([1, 2, 0, 8]);
    const playerTurn = requireState(endTurn(rivalTurn));
    expect(playerTurn).toMatchObject({ phase: 'player', turn: 2, activeUnitId: 'merc_vix' });
    expect(playerTurn.units.map((unit) => unit.ap)).toEqual([1, 9, 0, 8]);
  });

  it('라이벌 1명만 젖으면 계속되고 2명 모두 젖으면 승리한다', () => {
    const state = createState({
      ...DUEL_POSITIONS,
      merc_kai: { ...DUEL_POSITIONS.merc_kai, dryness: 10 },
      merc_bruno: { ...DUEL_POSITIONS.merc_bruno, dryness: 10 },
    });
    const first = requireState(fireWaterGun(state, 'merc_rex', 'merc_kai', ALWAYS_HIT));
    expect(first.outcome).toBe('ongoing');
    expect(getUnit(first, 'merc_kai')).toMatchObject({ dryness: 0, soaked: true });
    expect(fireWaterGun(first, 'merc_vix', 'merc_kai')).toMatchObject({ ok: false, reason: 'target_soaked' });
    const second = requireState(fireWaterGun(first, 'merc_vix', 'merc_bruno', ALWAYS_HIT));
    expect(second.outcome).toBe('ally_victory');
    expect(getUnitStats(second, 'merc_vix').damageDealt).toBe(10);
    expect(endTurn(second)).toEqual({ ok: false, state: second, reason: 'battle_over' });
    expect(moveActiveUnit(second, { x: 3, y: 4 })).toMatchObject({ ok: false, reason: 'battle_over' });
    expect(selectAlly(second, 'merc_vix')).toMatchObject({ ok: false, reason: 'battle_over' });
  });

  it('아군 2명이 모두 젖으면 패배한다', () => {
    const state = createState({
      ...DUEL_POSITIONS,
      merc_rex: { ...DUEL_POSITIONS.merc_rex, dryness: 10 },
      merc_vix: { ...DUEL_POSITIONS.merc_vix, dryness: 10 },
    });
    const rivalTurn = requireState(endTurn(state));
    const first = requireState(fireWaterGun(rivalTurn, 'merc_kai', 'merc_rex', ALWAYS_HIT));
    expect(first.outcome).toBe('ongoing');
    const second = requireState(fireWaterGun(first, 'merc_bruno', 'merc_vix', ALWAYS_HIT));
    expect(second.outcome).toBe('rival_victory');
  });
});
