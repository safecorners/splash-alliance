import { describe, expect, it } from 'vitest';
import { measurePixelText } from '../src/assets/pixelFont';
import { describeMoveDenial, describeShotDenial } from '../src/game/notices';
import { VIEW_WIDTH } from '../src/game/renderer';
import { MERC_IDS } from '../src/assets/manifest';
import { buildSquadDraft } from '../src/game/roster';
import { createBattleState, getActiveUnit, type BattleState } from '../src/game/state';

const PICK_FIRST_RIVALS = () => 0;

function createBattle(ap?: number): BattleState {
  const state = createBattleState(buildSquadDraft(['merc_rex', 'merc_vix'], MERC_IDS, PICK_FIRST_RIVALS));
  return ap === undefined ? state : { ...state, units: state.units.map((unit) => ({ ...unit, ap })) };
}

describe('행동 거부 알림', () => {
  it('사격 불가 사유를 짧은 전술 문구로 알린다', () => {
    expect(describeShotDenial('out_of_range', { apCost: 4 })).toBe('OUT OF RANGE!');
    expect(describeShotDenial('no_line_of_sight', { apCost: 4 })).toBe('NO LINE OF SIGHT!');
    expect(describeShotDenial('insufficient_ap', { apCost: 5 })).toBe('NEED 5 AP!');
    expect(measurePixelText('NO LINE OF SIGHT!', 2).width).toBeLessThan(VIEW_WIDTH);
  });

  it('이동 불가 사유를 장애물·AP 부족·맵 밖·현재 위치로 구분한다', () => {
    const state = createBattle(1);
    const active = getActiveUnit(state);
    expect(describeMoveDenial(state, { x: 5, y: 9 })).toBe('BLOCKED!');
    expect(describeMoveDenial(state, { x: active.x - 2, y: active.y })).toBe('NEED 2 AP!');
    expect(describeMoveDenial(state, { x: active.x, y: active.y })).toBe('ALREADY HERE!');
    expect(describeMoveDenial(state, null)).toBe('OUT OF BOUNDS!');
  });
});
