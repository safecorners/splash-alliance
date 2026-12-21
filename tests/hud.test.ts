import { describe, expect, it } from 'vitest';
import { MERC_IDS, type MercId } from '../src/assets/manifest';
import {
  calculateAccuracy,
  describeCommands,
  describeMode,
  describeRivalChip,
  describeTurnBanner,
  describeWatchReadiness,
  findMvp,
  getResultTitle,
  isCommandLocked,
  summarizeMatch,
} from '../src/game/hud';
import { buildSquadDraft } from '../src/game/roster';
import { createBattleState, endTurn, type BattleState, type BattleUnit, type UnitStats } from '../src/game/state';

const PICK_FIRST_RIVALS = () => 0;

function createBattle(): BattleState {
  return createBattleState(buildSquadDraft(['merc_rex', 'merc_vix'], MERC_IDS, PICK_FIRST_RIVALS));
}

function withStats(state: BattleState, stats: Partial<Record<MercId, UnitStats>>): BattleState {
  return { ...state, stats: { ...state.stats, ...stats } };
}

function patchUnit(state: BattleState, unitId: MercId, patch: Partial<BattleUnit>): BattleState {
  return { ...state, units: state.units.map((unit) => (unit.id === unitId ? { ...unit, ...patch } : unit)) };
}

function describeIdle(state: BattleState) {
  return describeCommands({ state, mode: 'move', busy: false });
}

describe('매치 통계', () => {
  it('명중률을 반올림하고 사격이 없으면 0%로 계산한다', () => {
    expect(calculateAccuracy({ hits: 0, shotsFired: 0 })).toBe(0);
    expect(calculateAccuracy({ hits: 2, shotsFired: 3 })).toBe(67);
  });

  it('스쿼드별 사격·명중·피해·생존 인원을 합산한다', () => {
    const battle = patchUnit(createBattle(), 'merc_kai', { soaked: true, dryness: 0 });
    const summary = summarizeMatch({
      ...withStats(battle, {
        merc_rex: { shotsFired: 3, hits: 2, damageDealt: 76 },
        merc_vix: { shotsFired: 1, hits: 1, damageDealt: 46 },
        merc_bruno: { shotsFired: 4, hits: 1, damageDealt: 48 },
      }),
      turn: 5,
    });
    expect(summary.turns).toBe(5);
    expect(summary.ally).toEqual({
      team: 'ally',
      shotsFired: 4,
      hits: 3,
      damageDealt: 122,
      accuracyPercent: 75,
      livingCount: 2,
      memberCount: 2,
    });
    expect(summary.rival).toMatchObject({ accuracyPercent: 25, damageDealt: 48, livingCount: 1 });
    expect(summary.mvp).toMatchObject({ mercId: 'merc_rex', callsign: 'REX', team: 'ally', damageDealt: 76 });
  });

  it('MVP 동점은 명중 수, 이어서 콜사인 순으로 가린다', () => {
    const tiedDamage = withStats(createBattle(), {
      merc_rex: { shotsFired: 2, hits: 1, damageDealt: 60 },
      merc_kai: { shotsFired: 2, hits: 2, damageDealt: 60 },
    });
    expect(findMvp(tiedDamage).mercId).toBe('merc_kai');
    const fullyTied = withStats(createBattle(), {
      merc_rex: { shotsFired: 2, hits: 2, damageDealt: 60 },
      merc_kai: { shotsFired: 2, hits: 2, damageDealt: 60 },
    });
    expect(findMvp(fullyTied).mercId).toBe('merc_kai');
  });

  it('승패에 맞는 임무 결과 제목을 반환한다', () => {
    expect(getResultTitle('ally_victory')).toBe('MISSION COMPLETE! (RIVAL SQUAD SOAKED)');
    expect(getResultTitle('rival_victory')).toBe('SQUAD SOAKED! (MISSION FAILED)');
  });
});

describe('라이벌 빠른 조준 칩과 모드 표시', () => {
  it('활성 용병 기준으로 명중률과 차단 사유를 요약한다', () => {
    const battle = createBattle();
    expect(describeRivalChip(battle, 'merc_kai')).toEqual({
      callsign: 'KAI',
      drynessPercent: 100,
      status: 'FAR',
      tone: 'blocked',
      hidden: false,
    });
    const near = patchUnit(battle, 'merc_kai', { x: 4, y: 9 });
    expect(describeRivalChip(near, 'merc_kai')).toMatchObject({ status: 'HIT 85%', tone: 'ready' });
    const tired = patchUnit(near, 'merc_rex', { ap: 1 });
    expect(describeRivalChip(tired, 'merc_kai')).toMatchObject({ status: 'NO AP', tone: 'blocked' });
  });

  it('라이벌 턴에는 대기 표시로 바꾸고 젖은 라이벌은 숨긴다', () => {
    const battle = createBattle();
    expect(describeRivalChip(endTurn(battle).state, 'merc_kai')).toMatchObject({ status: '--', tone: 'waiting' });
    const soaked = patchUnit(battle, 'merc_kai', { soaked: true, dryness: 0 });
    expect(describeRivalChip(soaked, 'merc_kai')).toMatchObject({ hidden: true, drynessPercent: 0 });
  });

  it('현재 커서 모드를 명확한 이름으로 표시한다', () => {
    expect(describeMode('move')).toBe('[ MOVE MODE ]');
    expect(describeMode('shoot')).toBe('[ AIM MODE ]');
    expect(describeMode('turn')).toBe('[ TURN MODE ]');
  });
});

describe('자동 경계 LED', () => {
  it('사격 AP 이상을 남긴 생존 아군만 WATCH 준비로 표시하고 턴 종료 효과를 설명한다', () => {
    const rex = createBattle().units[0];
    if (!rex) {
      throw new Error('Missing ally.');
    }
    expect(describeWatchReadiness({ ...rex, ap: 4 }).ready).toBe(true);
    expect(describeWatchReadiness({ ...rex, ap: 3 }).ready).toBe(false);
    expect(describeWatchReadiness({ ...rex, soaked: true }).ready).toBe(false);
    expect(describeWatchReadiness(rex).tooltip).toContain('사격 AP 4 이상을 남기고 턴을 끝내면');
    expect(describeWatchReadiness(rex).tooltip).toContain('INTERRUPT!');
    expect(describeWatchReadiness(rex).tooltip).toContain('전방 180°');
  });
});

describe('전술 명령 상태', () => {
  it('활성 용병의 사격 AP와 자세를 버튼에 반영한다', () => {
    const commands = describeIdle(createBattle());
    expect(commands.shoot).toEqual({ label: '[ SHOOT (4 AP) ]', disabled: false });
    expect(commands.turn).toEqual({ label: '[ TURN (1 AP) ]', disabled: false });
    expect(commands.stance).toEqual({ label: '[ CROUCH (2 AP) ]', disabled: false });
    const vixCrouched = patchUnit({ ...createBattle(), activeUnitId: 'merc_vix' }, 'merc_vix', { stance: 'crouch' });
    expect(describeIdle(vixCrouched).shoot.label).toBe('[ SHOOT (5 AP) ]');
    expect(describeIdle(vixCrouched).stance.label).toBe('[ STAND (2 AP) ]');
  });

  it('AP가 부족한 행동만 비활성화한다', () => {
    const threeAp = describeIdle(patchUnit(createBattle(), 'merc_rex', { ap: 3 }));
    expect(threeAp.shoot.disabled).toBe(true);
    expect(threeAp.stance.disabled).toBe(false);
    const oneAp = describeIdle(patchUnit(createBattle(), 'merc_rex', { ap: 1 }));
    expect(oneAp.stance.disabled).toBe(true);
    expect(oneAp.turn.disabled).toBe(false);
    expect(describeIdle(patchUnit(createBattle(), 'merc_rex', { ap: 0 })).turn.disabled).toBe(true);
    expect(oneAp.move.disabled).toBe(false);
    expect(oneAp.endTurn.disabled).toBe(false);
  });

  it('연출 중, 라이벌 턴, 전투 종료 시 모든 명령을 잠근다', () => {
    const battle = createBattle();
    const rivalTurn = endTurn(battle).state;
    const snapshots = [
      { state: battle, mode: 'move' as const, busy: true },
      { state: rivalTurn, mode: 'move' as const, busy: false },
      { state: { ...battle, outcome: 'ally_victory' as const }, mode: 'move' as const, busy: false },
    ];
    for (const snapshot of snapshots) {
      expect(isCommandLocked(snapshot)).toBe(true);
      expect(Object.values(describeCommands(snapshot)).every((command) => command.disabled)).toBe(true);
    }
    expect(describeIdle(rivalTurn).shoot.label).toBe('[ SHOOT (4 AP) ]');
  });

  it('턴 배너에 진영과 턴 번호를 표시한다', () => {
    const battle = createBattle();
    expect(describeTurnBanner(battle)).toBe('PLAYER TURN 1');
    expect(describeTurnBanner(endTurn(battle).state)).toBe('RIVAL TURN 1');
  });
});
