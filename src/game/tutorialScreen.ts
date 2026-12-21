import {
  COVER_PENALTIES,
  CROUCH_ATTACK_BONUS,
  CROUCH_DEFENSE_PENALTY,
  CROUCH_INTERRUPT_BONUS,
  MAX_HIT_CHANCE,
  MIN_HIT_CHANCE,
} from './combat';
import { createButton, createElement } from './domKit';
import { TILE_MOVE_COSTS } from './mapData';
import { MERC_ROSTER, SQUAD_SIZE } from './roster';
import { STANCE_AP_COST } from './state';

export type TutorialSectionId = 'draft' | 'movement' | 'combat' | 'controls';
export type TutorialBadgeKind = 'key' | 'mouse' | 'rule' | 'ally' | 'rival';

export interface TutorialBadge {
  kind: TutorialBadgeKind;
  label: string;
}

export interface TutorialRule {
  badges: readonly TutorialBadge[];
  text: string;
}

export interface TutorialSection {
  id: TutorialSectionId;
  step: string;
  title: string;
  codename: string;
  rules: readonly TutorialRule[];
}

export interface TutorialScreenOptions {
  onBack: () => void;
  onHire: () => void;
  extraHeaderActions?: readonly Node[];
}

export interface TutorialModalOptions {
  onClose?: () => void;
}

export interface TutorialModal {
  element: HTMLElement;
  open(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

const TUTORIAL_TITLE = 'FIELD MANUAL: 전술 교범';
const MERC_CALLSIGNS = MERC_ROSTER.map(({ callsign }) => callsign).join(', ');
const UNHIRED_COUNT = MERC_ROSTER.length - SQUAD_SIZE;

function createRule(kind: TutorialBadgeKind, labels: string | readonly string[], text: string): TutorialRule {
  const badges = (typeof labels === 'string' ? [labels] : labels).map((label) => ({ kind, label }));
  return { badges, text };
}

export const TUTORIAL_SECTIONS: readonly TutorialSection[] = [
  {
    id: 'draft',
    step: '01',
    title: '2vs2 용병 드래프트',
    codename: 'SQUAD DRAFT',
    rules: [
      createRule('rule', 'HIRE', `공용 ${MERC_ROSTER.length}인 풀(${MERC_CALLSIGNS}) 중 ${SQUAD_SIZE}명을 고용한다.`),
      createRule('rule', 'AUTO', `미고용 ${UNHIRED_COUNT}명 중 ${SQUAD_SIZE}명이 랜덤 라이벌로 편성된다. 중복 출전 금지.`),
      createRule('ally', '아군', '발밑 시안 링. 내 턴에는 아군 2명을 자유롭게 전환한다.'),
      createRule('rival', '라이벌', '발밑 크림슨 링. 내 턴이 끝나면 차례로 행동한다.'),
    ],
  },
  {
    id: 'movement',
    step: '02',
    title: '행동력(AP) & 이동',
    codename: 'AP & MOVEMENT',
    rules: [
      createRule('rule', 'AP 회복', '매 턴 시작 시 생존한 아군의 AP가 전부 회복된다.'),
      createRule('rule', `${TILE_MOVE_COSTS.tile_deck} AP`, '나무 데크와 논슬립 타일 한 칸 이동.'),
      createRule('rule', `${TILE_MOVE_COSTS.tile_water} AP`, '얕은 풀장 한 칸 이동. 물길은 느리다.'),
      createRule('rule', '자동 기립', '이동하면 웅크리기 자세가 자동으로 해제된다.'),
    ],
  },
  {
    id: 'combat',
    step: '03',
    title: '엄폐 · 자세 · 명중률',
    codename: 'COVER & COMBAT',
    rules: [
      createRule('rule', `HALF -${COVER_PENALTIES.half}%`, '사격 방향 쪽 낮은 엄폐물이 명중률을 깎는다.'),
      createRule('rule', `FULL -${COVER_PENALTIES.full}%`, '높은 엄폐물. 사선 중간에 있으면 시야를 차단한다.'),
      createRule(
        'rule',
        `자세 ${STANCE_AP_COST} AP`,
        `웅크리면 본인 사격 +${CROUCH_ATTACK_BONUS}%, 피격 -${CROUCH_DEFENSE_PENALTY}%.`,
      ),
      createRule('rule', `${MIN_HIT_CHANCE}%–${MAX_HIT_CHANCE}%`, '최종 명중률은 항상 이 범위 안에서 정해진다.'),
      createRule(
        'rule',
        'WATCH',
        `자동 인터럽트. 사격 AP 이상 남기고 턴을 끝내면 자동 경계. 적이 시야·사거리에 들거나 쏘려 하면 우선권(남은 AP, 웅크리기 +${CROUCH_INTERRUPT_BONUS})에 따라 INTERRUPT! 선제 사격.`,
      ),
      createRule('rule', 'SOAKED!', `건조도 0이면 다운. 적 ${SQUAD_SIZE}명이 전원 다운되면 승리.`),
    ],
  },
  {
    id: 'controls',
    step: '04',
    title: '조작 & 단축키',
    codename: 'CONTROLS',
    rules: [
      createRule('mouse', '타일 클릭', '하이라이트된 타일로 이동.'),
      createRule('mouse', '라이벌 클릭', '사격. [ SHOOT ]로 조준하고, 호버하면 명중률·엄폐 표시.'),
      createRule('mouse', '우클릭', '이동↔조준 모드 전환. 커서 모양으로 현재 모드를 확인.'),
      createRule('key', 'Tab', '아군 전환.'),
      createRule('key', 'C', '웅크리기 / 기립.'),
      createRule('key', 'Space', '턴 종료.'),
      createRule('key', 'Esc', '사격 취소 / 교범 닫기.'),
      createRule('key', 'M', '효과음(SFX) 켜기 / 끄기.'),
      createRule('key', ['WASD', '방향키'], '카메라 이동. 캔버스 드래그·휠 버튼 드래그로도 가능.'),
    ],
  },
];

function createBadge({ kind, label }: TutorialBadge): HTMLElement {
  const badge = createElement(kind === 'key' ? 'kbd' : 'span', { className: 'tutorial-badge', text: label });
  badge.dataset.kind = kind;
  return badge;
}

function createRuleRow({ badges, text }: TutorialRule): HTMLElement {
  return createElement('li', { className: 'tutorial-rule' }, [
    createElement('span', { className: 'tutorial-badges' }, badges.map(createBadge)),
    createElement('span', { className: 'tutorial-text', text }),
  ]);
}

function createSectionCard(section: TutorialSection): HTMLElement {
  const card = createElement('section', { className: 'tutorial-card bevel' }, [
    createElement('header', { className: 'tutorial-card-header' }, [
      createElement('span', { className: 'tutorial-step', text: section.step }),
      createElement('h2', { className: 'tutorial-card-title', text: section.title }),
      createElement('span', { className: 'tutorial-codename', text: section.codename }),
    ]),
    createElement('ul', { className: 'tutorial-rules' }, section.rules.map(createRuleRow)),
  ]);
  card.dataset.section = section.id;
  return card;
}

function createTutorialGrid(): HTMLElement {
  return createElement('div', { className: 'tutorial-grid' }, TUTORIAL_SECTIONS.map(createSectionCard));
}

export function createTutorialScreen(options: TutorialScreenOptions): HTMLElement {
  return createElement('main', { className: 'screen tutorial-screen' }, [
    createElement('header', { className: 'terminal-bar bevel' }, [
      createElement('h1', { className: 'terminal-title', text: TUTORIAL_TITLE }),
      createElement('div', { className: 'battle-actions' }, [
        ...(options.extraHeaderActions ?? []),
        createButton('command-button', '[ BACK ]', options.onBack),
      ]),
    ]),
    createTutorialGrid(),
    createElement('footer', { className: 'terminal-bar bevel' }, [
      createElement('p', { text: '교범은 전투 중에도 [ ? HELP ]로 다시 열 수 있다.' }),
      createButton('command-button command-primary', '[ HIRE SQUAD ]', options.onHire),
    ]),
  ]);
}

export function createTutorialModal(options: TutorialModalOptions = {}): TutorialModal {
  let openListeners: AbortController | null = null;
  let pressedBackdrop = false;

  const stopListening = (): void => {
    openListeners?.abort();
    openListeners = null;
  };
  const close = (): void => {
    if (openListeners) {
      stopListening();
      element.hidden = true;
      options.onClose?.();
    }
  };
  const closeOnEscape = (event: KeyboardEvent): void => {
    if (event.code === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  const panel = createElement('section', { className: 'tutorial-panel bevel' }, [
    createElement('header', { className: 'terminal-bar' }, [
      createElement('h2', { className: 'terminal-title', text: TUTORIAL_TITLE }),
      createButton('command-button', '[ CLOSE ]', close),
    ]),
    createTutorialGrid(),
  ]);
  panel.tabIndex = -1;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', TUTORIAL_TITLE);
  const element = createElement('div', { className: 'tutorial-overlay' }, [panel]);
  element.hidden = true;
  element.addEventListener('pointerdown', (event) => (pressedBackdrop = event.target === element));
  element.addEventListener('click', (event) => {
    if (pressedBackdrop && event.target === element) {
      close();
    }
  });

  return {
    element,
    open: () => {
      if (openListeners) {
        return;
      }
      openListeners = new AbortController();
      window.addEventListener('keydown', closeOnEscape, { capture: true, signal: openListeners.signal });
      element.hidden = false;
      panel.focus();
    },
    close,
    isOpen: () => openListeners !== null,
    destroy: () => {
      stopListening();
      element.remove();
    },
  };
}
