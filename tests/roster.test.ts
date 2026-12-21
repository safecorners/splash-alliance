import { describe, expect, it } from 'vitest';
import { MERC_IDS, type MercId } from '../src/assets/manifest';
import { buildSquadDraft, getMercProfile, isMercId, MERC_ROSTER } from '../src/game/roster';

const SPEC_STATS = [
  ['merc_rex', 'REX', '슈퍼소커 라이플', 10, 100, 5, 85, 4, 38, 'portrait_rex'],
  ['merc_vix', 'VIX', '고압 펌프 랜스', 9, 80, 7, 92, 5, 46, 'portrait_vix'],
  ['merc_kai', 'KAI', '쌍물총', 12, 85, 4, 82, 3, 30, 'portrait_kai'],
  ['merc_bruno', 'BRUNO', '대형 워터캐논', 8, 130, 4, 78, 4, 48, 'portrait_bruno'],
] as const;

const VALID_PAIRS: [MercId, MercId, MercId, MercId][] = [
  ['merc_rex', 'merc_vix', 'merc_kai', 'merc_bruno'],
  ['merc_rex', 'merc_kai', 'merc_vix', 'merc_bruno'],
  ['merc_rex', 'merc_bruno', 'merc_vix', 'merc_kai'],
  ['merc_vix', 'merc_kai', 'merc_rex', 'merc_bruno'],
  ['merc_vix', 'merc_bruno', 'merc_rex', 'merc_kai'],
  ['merc_kai', 'merc_bruno', 'merc_rex', 'merc_vix'],
];

describe('공용 4인 용병 풀', () => {
  it('중복 없는 4명이 매니페스트 순서대로 등록된다', () => {
    expect(MERC_ROSTER.map((profile) => profile.id)).toEqual([...MERC_IDS]);
  });

  it.each(SPEC_STATS)(
    '%s 스탯이 SPEC과 일치한다',
    (id, callsign, weaponName, maxAp, maxDryness, maxRange, baseAcc, shootAp, damage, portraitSlotId) => {
      expect(getMercProfile(id)).toMatchObject({
        id,
        callsign,
        weaponName,
        maxAp,
        maxDryness,
        maxRange,
        baseAcc,
        shootAp,
        damage,
        portraitSlotId,
      });
    },
  );

  it('모든 용병이 소개 문구와 최대 사거리 이내의 최적 사거리를 가진다', () => {
    for (const profile of MERC_ROSTER) {
      expect(profile.role).not.toBe('');
      expect(profile.tagline).not.toBe('');
      expect(profile.optimalRange).toBeGreaterThan(0);
      expect(profile.optimalRange).toBeLessThanOrEqual(profile.maxRange);
    }
  });

  it('알 수 없는 용병 ID를 거부한다', () => {
    expect(isMercId('merc_rex')).toBe(true);
    expect(isMercId('toString')).toBe(false);
    expect(() => getMercProfile('merc_ghost' as MercId)).toThrow('Unknown mercenary');
  });
});

describe('2vs2 중복 방지 드래프트', () => {
  it.each(VALID_PAIRS)('%s + %s 고용 시 나머지 2명이 라이벌이 된다', (first, second, rivalA, rivalB) => {
    const draft = buildSquadDraft([first, second]);
    expect(draft).toEqual({ allyIds: [first, second], rivalIds: [rivalA, rivalB] });
    expect(new Set([...draft.allyIds, ...draft.rivalIds])).toEqual(new Set(MERC_IDS));
  });

  it('고용 순서를 보존하고 입력 배열을 변경하지 않는다', () => {
    const selected: MercId[] = ['merc_bruno', 'merc_rex'];
    expect(buildSquadDraft(selected, MERC_IDS).allyIds).toEqual(['merc_bruno', 'merc_rex']);
    expect(selected).toEqual(['merc_bruno', 'merc_rex']);
  });

  it.each<[string, MercId[]]>([
    ['0명', []],
    ['1명', ['merc_rex']],
    ['3명', ['merc_rex', 'merc_vix', 'merc_kai']],
    ['4명', [...MERC_IDS]],
    ['같은 용병 2회', ['merc_rex', 'merc_rex']],
    ['중복이 섞인 3개 입력', ['merc_rex', 'merc_rex', 'merc_vix']],
  ])('%s 선택은 예외를 던진다', (_label, selected) => {
    expect(() => buildSquadDraft(selected)).toThrow('Exactly 2 distinct');
  });

  it('알 수 없는 용병 선택은 예외를 던진다', () => {
    expect(() => buildSquadDraft(['merc_rex', 'merc_ghost' as MercId])).toThrow('Unknown mercenary');
  });

  it('비정상 풀 구성은 예외를 던진다', () => {
    expect(() => buildSquadDraft(['merc_rex', 'merc_vix'], ['merc_rex', 'merc_vix', 'merc_kai'])).toThrow(
      'Invalid mercenary pool',
    );
    expect(() =>
      buildSquadDraft(['merc_rex', 'merc_vix'], ['merc_rex', 'merc_vix', 'merc_kai', 'merc_kai']),
    ).toThrow('Invalid mercenary pool');
    expect(() => buildSquadDraft(['merc_rex', 'merc_vix'], ['merc_rex', 'merc_kai', 'merc_bruno'])).toThrow(
      'must belong to the roster',
    );
  });
});
