import type { MercId } from '../assets/manifest';
import { createBattleController, type BattleController, type BattleSnapshot } from './battleController';
import {
  COVER_PENALTIES,
  CROUCH_ATTACK_BONUS,
  CROUCH_DEFENSE_PENALTY,
  CROUCH_INTERRUPT_BONUS,
  MAX_HIT_CHANCE,
  MIN_HIT_CHANCE,
} from './combat';
import { createButton, createElement } from './domKit';
import { createBattleHud, createFramedPortrait, createResultOverlay, type PortraitAssets } from './hud';
import { TILE_MOVE_COSTS } from './mapData';
import type { RendererAssets } from './renderer';
import { MERC_ROSTER, SQUAD_SIZE } from './roster';
import type { SoundEngine } from './sound';
import { STANCE_AP_COST, TURN_AP_COST, type BattleState } from './state';
import {
  advanceTutorialProgress,
  createTutorialBattleState,
  createTutorialProgress,
  describeTutorialTip,
  getTutorialObjective,
  getTutorialStep,
  TUTORIAL_STEPS,
  type TutorialProgress,
} from './tutorialFlow';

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

export type BootCampAssets = PortraitAssets & RendererAssets;

export interface InteractiveTutorialOptions {
  assets: BootCampAssets;
  sound: SoundEngine;
  onTitle: () => void;
  onHire: () => void;
  onRestart: () => void;
  extraHeaderActions?: readonly Node[];
}

export interface InteractiveTutorialScreen {
  element: HTMLElement;
  dispose: () => void;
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
const COMPLETION_TITLE = 'BOOT CAMP COMPLETE!';
const INSTRUCTOR_PORTRAIT_SIZE = 64;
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
      createRule('rule', '전방 180°', 'WATCH는 바라보는 전방 180° 시야각 안에서만 발동한다. 등 뒤로 우회하면 피할 수 있다.'),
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
      createRule('key', ['L', 'Q·E'], `제자리 방향 전환 ${TURN_AP_COST} AP. L로 방향 선택, Q·E로 즉시 90° 회전.`),
      createRule('key', 'Space', '턴 종료.'),
      createRule('key', 'Esc', '조준·방향 전환 취소 / 교범 닫기.'),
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

export interface FieldManualOptions {
  sound: SoundEngine;
  sections: readonly HTMLElement[];
  getController: () => BattleController;
}

export interface FieldManual {
  modal: TutorialModal;
  open(): void;
}

export function setSectionsInert(sections: readonly HTMLElement[], inert: boolean): void {
  sections.forEach((section) => (section.inert = inert));
}

export function createFieldManual({ sound, sections, getController }: FieldManualOptions): FieldManual {
  let focusBeforeOpen: HTMLElement | null = null;
  const modal = createTutorialModal({
    onClose: () => {
      sound.play('uiClick');
      setSectionsInert(sections, false);
      getController().setInputPaused(false);
      focusBeforeOpen?.focus();
    },
  });
  return {
    modal,
    open: () => {
      sound.play('uiClick');
      focusBeforeOpen = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      getController().setInputPaused(true);
      setSectionsInert(sections, true);
      modal.open();
    },
  };
}

interface InstructorBanner {
  element: HTMLElement;
  update(progress: TutorialProgress, state: BattleState): void;
}

function createStepPills(): { element: HTMLElement; update: (progress: TutorialProgress) => void } {
  const pills = TUTORIAL_STEPS.map(() => createElement('li', { className: 'step-pill' }));
  const element = createElement('ol', { className: 'step-pills' }, pills);
  return {
    element,
    update: ({ stepIndex }) =>
      pills.forEach((pill, index) => {
        const done = index < stepIndex;
        pill.dataset.status = done ? 'done' : index === stepIndex ? 'active' : 'waiting';
        pill.textContent = done ? '✓' : String(index + 1);
        pill.setAttribute('aria-label', `${index + 1}단계 ${TUTORIAL_STEPS[index]?.title ?? ''}${done ? ' 완료' : ''}`);
        if (index === stepIndex) {
          pill.setAttribute('aria-current', 'step');
        } else {
          pill.removeAttribute('aria-current');
        }
      }),
  };
}

function createInstructorBanner(assets: BootCampAssets): InstructorBanner {
  const portraits = new Map(
    TUTORIAL_STEPS.map(({ instructorId }) => [
      instructorId,
      createFramedPortrait(assets, instructorId, INSTRUCTOR_PORTRAIT_SIZE),
    ]),
  );
  const portraitSlot = createElement('div', { className: 'instructor-portrait' });
  const pills = createStepPills();
  const title = createElement('h2', { className: 'instructor-title' });
  const instruction = createElement('p', { className: 'instructor-instruction' });
  const tip = createElement('p', { className: 'instructor-tip' });
  const message = createElement('div', { className: 'instructor-message' }, [title, instruction, tip]);
  message.setAttribute('role', 'status');
  const element = createElement('section', { className: 'instructor-banner bevel' }, [
    portraitSlot,
    message,
    pills.element,
  ]);
  element.setAttribute('aria-label', '교관 통신');
  let instructorId: MercId | null = null;
  const show = (nextInstructor: MercId, texts: readonly [string, string, string]): void => {
    const portrait = portraits.get(nextInstructor);
    if (portrait && instructorId !== nextInstructor) {
      instructorId = nextInstructor;
      portraitSlot.replaceChildren(portrait);
    }
    [title, instruction, tip].forEach((line, index) => {
      const text = texts[index] ?? '';
      if (line.textContent !== text) {
        line.textContent = text;
      }
    });
  };
  return {
    element,
    update: (progress, state) => {
      const step = getTutorialStep(progress);
      pills.update(progress);
      if (step) {
        show(step.instructorId, [
          `STEP ${progress.stepIndex + 1}/${TUTORIAL_STEPS.length} — ${step.title}`,
          step.instruction,
          `TIP: ${describeTutorialTip(progress, state)}`,
        ]);
      } else {
        show('merc_rex', [
          'BOOT CAMP COMPLETE!',
          '훈련 과정을 모두 마쳤습니다. 이제 실전에 투입될 준비가 됐습니다.',
          'TIP: 남은 교전을 마저 치르거나 [ SKIP → HIRE ]로 용병을 고용하세요.',
        ]);
      }
    },
  };
}

interface CompletionOptions {
  canContinue: boolean;
  onHire: () => void;
  onContinue: () => void;
  onReplay: () => void;
}

function createCompletionOverlay(options: CompletionOptions): HTMLElement {
  const continueButton = createButton('command-button', '[ CONTINUE SKIRMISH ]', options.onContinue);
  const panel = createElement('section', { className: 'result-panel boot-camp-complete bevel' }, [
    createElement('h2', { className: 'result-title', text: COMPLETION_TITLE }),
    createElement(
      'ul',
      { className: 'completion-list' },
      TUTORIAL_STEPS.map(({ title }) => createElement('li', { text: title })),
    ),
    createElement('p', {
      className: 'completion-text',
      text: options.canContinue
        ? '훈련 수료! 바로 스쿼드를 꾸리거나, 남은 교전을 자유롭게 이어가세요.'
        : '훈련 교전 종료! 이제 6인 용병 풀에서 스쿼드를 꾸리세요.',
    }),
    createElement('div', { className: 'result-actions' }, [
      createButton('command-button command-primary', '[ HIRE SQUAD ]', options.onHire),
      ...(options.canContinue ? [continueButton] : []),
      createButton('command-button', '[ REPLAY ]', options.onReplay),
    ]),
  ]);
  panel.tabIndex = -1;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', COMPLETION_TITLE);
  return createElement('div', { className: 'result-overlay' }, [panel]);
}

export function createInteractiveTutorialScreen(options: InteractiveTutorialOptions): InteractiveTutorialScreen {
  const { assets, sound } = options;
  const battle = createTutorialBattleState();
  let previousState = battle;
  let progress = createTutorialProgress();
  let completion: HTMLElement | null = null;
  let celebrated = false;

  const withClick = (action: () => void) => (): void => {
    sound.play('uiClick');
    action();
  };
  const canvas = createElement('canvas', { className: 'battle-canvas' });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '실전 훈련장. 교관의 안내에 따라 타일과 라이벌을 클릭한다.');
  const getController = (): BattleController => controller;
  const hud = createBattleHud({ assets, battle, getController });
  const banner = createInstructorBanner(assets);
  const manualButton = createButton('command-button', '[ ? MANUAL ]', () => manual.open());
  manualButton.setAttribute('aria-haspopup', 'dialog');
  const header = createElement('header', { className: 'terminal-bar battle-header bevel' }, [
    createElement('h1', { className: 'terminal-title', text: 'BOOT CAMP · 실전 훈련장' }),
    createElement('div', { className: 'battle-actions' }, [
      ...(options.extraHeaderActions ?? []),
      manualButton,
      createButton('command-button', '[ RESTART ]', withClick(options.onRestart)),
      createButton('command-button', '[ SKIP → HIRE ]', withClick(options.onHire)),
      createButton('command-button', '[ TITLE ]', withClick(options.onTitle)),
    ]),
  ]);
  header.addEventListener('mousedown', (event) => event.preventDefault());
  const sections = [header, banner.element, createElement('div', { className: 'battle-stage' }, [canvas]), hud.element];
  const manual = createFieldManual({ sound, sections, getController });
  const element = createElement('main', { className: 'screen battle-screen boot-camp-screen' }, [
    ...sections,
    manual.modal.element,
  ]);

  const showDialog = (overlay: HTMLElement): void => {
    manual.modal.close();
    controller.setInputPaused(true);
    setSectionsInert(sections, true);
    element.append(overlay);
    overlay.querySelector<HTMLElement>('[role="dialog"]')?.focus();
  };
  const dismissCompletion = (): void => {
    completion?.remove();
    completion = null;
    setSectionsInert(sections, false);
    controller.setInputPaused(false);
    element.focus();
  };
  const celebrate = (canContinue: boolean): void => {
    celebrated = true;
    sound.play('victory');
    completion = createCompletionOverlay({
      canContinue,
      onHire: withClick(options.onHire),
      onContinue: withClick(dismissCompletion),
      onReplay: withClick(options.onRestart),
    });
    showDialog(completion);
  };
  const renderGuidance = (state: BattleState): void => {
    banner.update(progress, state);
    element.dataset.step = getTutorialStep(progress)?.id ?? 'complete';
    controller.setTutorialMarker(getTutorialObjective(progress, state));
  };
  const handleChange = (snapshot: BattleSnapshot): void => {
    const next = advanceTutorialProgress(progress, previousState, snapshot.state);
    previousState = snapshot.state;
    if (next !== progress) {
      progress = next;
      sound.play('uiHire');
    }
    hud.update(snapshot);
    renderGuidance(snapshot.state);
    if (progress.completed && !snapshot.busy && !celebrated) {
      celebrate(snapshot.state.outcome === 'ongoing');
    }
  };
  const showFinalResult = (state: BattleState): void => {
    if (completion) {
      return;
    }
    sound.play(state.outcome === 'ally_victory' ? 'victory' : 'defeat');
    showDialog(
      createResultOverlay({
        assets,
        state,
        onRematch: withClick(options.onRestart),
        onHireNewSquad: withClick(options.onHire),
      }),
    );
  };
  const controller = createBattleController({
    canvas,
    assets,
    battle,
    sound,
    onChange: handleChange,
    onFinish: showFinalResult,
  });
  hud.update(controller.getSnapshot());
  renderGuidance(battle);
  return {
    element,
    dispose: () => {
      manual.modal.destroy();
      controller.destroy();
    },
  };
}
