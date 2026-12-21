import { describe, expect, it } from 'vitest';
import { TUTORIAL_SECTIONS, type TutorialSectionId } from '../src/game/tutorialScreen';

function readSection(id: TutorialSectionId): string {
  const section = TUTORIAL_SECTIONS.find((candidate) => candidate.id === id);
  if (!section) {
    throw new Error(`Tutorial section ${id} is missing.`);
  }
  return section.rules
    .map(({ badges, text }) => [...badges.map(({ label }) => label), text].join(' '))
    .join('\n');
}

function expectPhrases(id: TutorialSectionId, phrases: readonly string[]): void {
  const content = readSection(id);
  expect(phrases.filter((phrase) => !content.includes(phrase))).toEqual([]);
}

describe('전술 교범 콘텐츠', () => {
  it('4단계 브리핑을 순서대로 제공한다', () => {
    expect(TUTORIAL_SECTIONS.map(({ step, title, codename }) => [step, title, codename])).toEqual([
      ['01', '2vs2 용병 드래프트', 'SQUAD DRAFT'],
      ['02', '행동력(AP) & 이동', 'AP & MOVEMENT'],
      ['03', '엄폐 · 자세 · 명중률', 'COVER & COMBAT'],
      ['04', '조작 & 단축키', 'CONTROLS'],
    ]);
  });

  it('용병 풀과 랜덤 라이벌 편성, 피아 링 색상을 설명한다', () => {
    expectPhrases('draft', [
      '공용 6인 풀(REX, VIX, KAI, BRUNO, MAYA, OTTO) 중 2명',
      '미고용 4명 중 2명이 랜덤 라이벌',
      '중복 출전 금지',
      '아군 발밑 시안 링',
      '라이벌 발밑 크림슨 링',
      '자유롭게 전환',
    ]);
  });

  it('AP 회복과 타일별 이동 비용, 자동 기립을 설명한다', () => {
    expectPhrases('movement', [
      '매 턴 시작 시 생존한 아군의 AP가 전부 회복',
      '1 AP 나무 데크와 논슬립 타일',
      '2 AP 얕은 풀장',
      '웅크리기 자세가 자동으로 해제',
    ]);
  });

  it('엄폐·자세 보정과 명중률 범위, 승리 조건을 설명한다', () => {
    expectPhrases('combat', [
      'HALF -25%',
      'FULL -45%',
      '시야를 차단',
      '자세 2 AP',
      '본인 사격 +10%',
      '피격 -15%',
      '15%–95%',
      'WATCH 자동 인터럽트',
      '사격 AP 이상 남기고 턴을 끝내면 자동 경계',
      '시야·사거리에 들거나 쏘려 하면',
      '웅크리기 +2',
      'INTERRUPT! 선제 사격',
      '바라보는 전방 180° 시야각 안에서만 발동',
      '등 뒤로 우회하면 피할 수 있다',
      'SOAKED! 건조도 0',
      '적 2명이 전원 다운되면 승리',
    ]);
  });

  it('마우스 조작과 모든 단축키를 설명한다', () => {
    expectPhrases('controls', ['타일 클릭', '라이벌 클릭', '[ SHOOT ]', '명중률·엄폐', '우클릭 이동↔조준 모드 전환', 'L Q·E 제자리 방향 전환 1 AP', '캔버스 드래그']);
    const keys = TUTORIAL_SECTIONS.flatMap(({ rules }) => rules)
      .flatMap(({ badges }) => badges)
      .filter(({ kind }) => kind === 'key')
      .map(({ label }) => label);
    expect(keys).toEqual(['Tab', 'C', 'L', 'Q·E', 'Space', 'Esc', 'M', 'WASD', '방향키']);
  });
});
