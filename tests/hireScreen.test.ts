import { describe, expect, it } from 'vitest';
import { MERC_IDS, type MercId } from '../src/assets/manifest';
import {
  buildStatBars,
  describeSelection,
  formatDeployLabel,
  getHireStatus,
  isSquadComplete,
  toggleHire,
} from '../src/game/hireScreen';
import { buildSquadDraft, getMercProfile, MERC_ROSTER } from '../src/game/roster';
import { createBattleState } from '../src/game/state';

function selectInOrder(...mercIds: MercId[]): readonly MercId[] {
  return mercIds.reduce<readonly MercId[]>(toggleHire, []);
}

function statusesFor(selectedIds: readonly MercId[]): string[] {
  return MERC_IDS.map((mercId) => getHireStatus(selectedIds, mercId));
}

describe('용병 고용 선택 상태', () => {
  it('0/2에서 1/2로 갈 때는 라이벌을 확정하지 않는다', () => {
    expect(statusesFor([])).toEqual(['available', 'available', 'available', 'available']);
    const selectedIds = selectInOrder('merc_vix');
    expect(statusesFor(selectedIds)).toEqual(['available', 'hired', 'available', 'available']);
    expect(isSquadComplete(selectedIds)).toBe(false);
  });

  it('2명을 고용하면 나머지 2명이 자동으로 라이벌이 된다', () => {
    const selectedIds = selectInOrder('merc_vix', 'merc_bruno');
    expect(isSquadComplete(selectedIds)).toBe(true);
    expect(statusesFor(selectedIds)).toEqual(['rival', 'hired', 'rival', 'hired']);
  });

  it('3번째 용병은 고용되지 않고 기존 선택이 유지된다', () => {
    const selectedIds = selectInOrder('merc_rex', 'merc_vix');
    expect(toggleHire(selectedIds, 'merc_kai')).toEqual(['merc_rex', 'merc_vix']);
  });

  it('고용한 용병을 해제하면 다른 용병으로 교체할 수 있다', () => {
    const released = toggleHire(selectInOrder('merc_rex', 'merc_vix'), 'merc_rex');
    expect(released).toEqual(['merc_vix']);
    expect(statusesFor(released)).toEqual(['available', 'hired', 'available', 'available']);
    expect(statusesFor(toggleHire(released, 'merc_kai'))).toEqual(['rival', 'hired', 'hired', 'rival']);
  });

  it('토글은 입력 배열을 변경하지 않는다', () => {
    const original: readonly MercId[] = Object.freeze<MercId[]>(['merc_rex']);
    toggleHire(original, 'merc_kai');
    toggleHire(original, 'merc_rex');
    expect(original).toEqual(['merc_rex']);
  });

  it('중복 배열은 완성된 스쿼드로 인정하지 않는다', () => {
    expect(isSquadComplete(['merc_rex', 'merc_rex'])).toBe(false);
  });

  it('완성된 선택으로 중복 없는 2vs2 전투 상태를 만든다', () => {
    const battle = createBattleState(buildSquadDraft(selectInOrder('merc_kai', 'merc_rex')));
    expect(battle.units.map(({ id, team }) => [id, team])).toEqual([
      ['merc_kai', 'ally'],
      ['merc_rex', 'ally'],
      ['merc_vix', 'rival'],
      ['merc_bruno', 'rival'],
    ]);
  });
});

describe('용병 고용 표시 값', () => {
  it('배치 버튼과 안내 문구가 선택 인원을 반영한다', () => {
    expect(formatDeployLabel(0)).toBe('[ DEPLOY SQUAD (0/2) ]');
    expect(formatDeployLabel(2)).toBe('[ DEPLOY SQUAD (2/2) ]');
    expect(describeSelection(['merc_rex'])).toContain('1명');
    expect(describeSelection(['merc_rex', 'merc_vix'])).toContain('라이벌');
  });

  it('스탯 바는 5개 항목을 0~100% 범위로 표시한다', () => {
    for (const profile of MERC_ROSTER) {
      const bars = buildStatBars(profile);
      expect(bars.map((bar) => bar.label)).toEqual(['AP', 'DRY', 'RNG', 'ACC', 'DMG']);
      expect(bars.every((bar) => bar.percent > 0 && bar.percent <= 100)).toBe(true);
    }
    expect(buildStatBars(getMercProfile('merc_vix'))).toContainEqual({
      label: 'ACC',
      valueText: '92%',
      percent: 92,
    });
  });
});
