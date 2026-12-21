import { describe, expect, it } from 'vitest';
import { MERC_IDS, type MercId } from '../src/assets/manifest';
import { buildSquadDraft, getMercProfile, isMercId, MERC_ROSTER } from '../src/game/roster';

const SPEC_STATS = [
  ['merc_rex', 'REX', '슈퍼소커 라이플', 10, 100, 5, 85, 4, 38, 'portrait_rex'],
  ['merc_vix', 'VIX', '고압 펌프 랜스', 9, 80, 7, 92, 5, 46, 'portrait_vix'],
  ['merc_kai', 'KAI', '쌍물총', 12, 85, 4, 82, 3, 30, 'portrait_kai'],
  ['merc_bruno', 'BRUNO', '대형 워터캐논', 8, 130, 4, 78, 4, 48, 'portrait_bruno'],
  ['merc_maya', 'MAYA', '펌프 스플래시 샷건', 11, 95, 3, 88, 4, 54, 'portrait_maya'],
  ['merc_otto', 'OTTO', '가압 전술 블래스터', 10, 105, 6, 86, 3, 34, 'portrait_otto'],
] as const;

const HIRED: [MercId, MercId] = ['merc_rex', 'merc_vix'];

const RIVAL_PICKS: [number, number, MercId, MercId][] = [
  [0, 0, 'merc_kai', 'merc_bruno'],
  [0, 0.4, 'merc_kai', 'merc_maya'],
  [0, 0.999, 'merc_kai', 'merc_otto'],
  [0.25, 0.4, 'merc_bruno', 'merc_maya'],
  [0.25, 0.999, 'merc_bruno', 'merc_otto'],
  [0.999, 0.999, 'merc_maya', 'merc_otto'],
  [0.999, 0, 'merc_kai', 'merc_otto'],
];

const ALLY_PAIRS = MERC_IDS.flatMap((first) =>
  MERC_IDS.filter((second) => second !== first).map((second): [MercId, MercId] => [first, second]),
);

function createSequenceRng(...values: number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length] ?? 0;
}

describe('공용 6인 용병 풀', () => {
  it('중복 없는 6명이 매니페스트 순서대로 등록된다', () => {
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

  it('신규 용병의 역할과 소개 문구, 최적 사거리가 V2 사양과 일치한다', () => {
    expect(getMercProfile('merc_maya')).toMatchObject({
      role: '돌격형',
      tagline: '가까이 붙으면 피할 틈도 없이 흠뻑이야.',
      optimalRange: 2,
    });
    expect(getMercProfile('merc_otto')).toMatchObject({
      role: '전술가',
      tagline: '각도와 압력만 계산하면 승부는 끝났어.',
      optimalRange: 4,
    });
  });

  it('알 수 없는 용병 ID를 거부한다', () => {
    expect(isMercId('merc_rex')).toBe(true);
    expect(isMercId('toString')).toBe(false);
    expect(() => getMercProfile('merc_ghost' as MercId)).toThrow('Unknown mercenary');
  });
});

describe('2vs2 중복 방지 드래프트', () => {
  it.each(RIVAL_PICKS)('난수 %d, %d이면 미고용 4명 중 %s + %s가 라이벌이 된다', (first, second, rivalA, rivalB) => {
    const draft = buildSquadDraft(HIRED, MERC_IDS, createSequenceRng(first, second));
    expect(draft).toEqual({ allyIds: HIRED, rivalIds: [rivalA, rivalB] });
  });

  it('모든 고용 조합과 난수에서 네 명이 서로 겹치지 않는다', () => {
    const samples = [0, 0.2, 0.4, 0.6, 0.8, 0.999];
    for (const allyIds of ALLY_PAIRS) {
      for (const first of samples) {
        for (const second of samples) {
          const draft = buildSquadDraft(allyIds, MERC_IDS, createSequenceRng(first, second));
          expect(draft.allyIds).toEqual(allyIds);
          expect(new Set([...draft.allyIds, ...draft.rivalIds]).size).toBe(4);
          expect(draft.rivalIds.every(isMercId)).toBe(true);
        }
      }
    }
  });

  it('난수를 주입하지 않아도 미고용 인원에서만 라이벌을 뽑는다', () => {
    const { rivalIds } = buildSquadDraft(HIRED);
    expect(new Set([...HIRED, ...rivalIds]).size).toBe(4);
  });

  it('미고용 인원이 정확히 2명이면 난수와 무관하게 순서까지 유지한다', () => {
    const pool: MercId[] = [...HIRED, 'merc_otto', 'merc_kai'];
    for (const value of [0, 0.5, 0.999]) {
      expect(buildSquadDraft(HIRED, pool, () => value).rivalIds).toEqual(['merc_otto', 'merc_kai']);
    }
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
    ['6명', [...MERC_IDS]],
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
