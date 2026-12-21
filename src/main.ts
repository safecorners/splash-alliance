import {
  fetchManifest,
  getSprite,
  loadSpriteImages,
  MERC_IDS,
  type AssetManifest,
  type MercId,
  type SpriteImageMap,
} from './assets/manifest';
import { drawSpriteFrame, mercSpriteFor, preparePixelContext, type Direction } from './assets/spriteRenderer';
import { createBattleController, type BattleSnapshot } from './game/battleController';
import { createButton, createElement } from './game/domKit';
import { createHireScreen } from './game/hireScreen';
import { createBattleHud, createResultOverlay, createRivalStrip } from './game/hud';
import type { SquadDraft } from './game/roster';
import { createBattleState, type BattleState } from './game/state';
import { createTutorialModal, createTutorialScreen } from './game/tutorialScreen';

type Screen =
  | { name: 'title' }
  | { name: 'tutorial' }
  | { name: 'hire' }
  | { name: 'battle'; draft: SquadDraft };

interface GameAssets {
  baseUrl: string;
  manifest: AssetManifest;
  images: SpriteImageMap;
}

interface MountedScreen {
  element: HTMLElement;
  dispose?: () => void;
}

interface LineupMember {
  mercId: MercId;
  direction: Direction;
  x: number;
}

const TITLE_CANVAS_WIDTH = 320;
const TITLE_CANVAS_HEIGHT = 72;
const TITLE_LINEUP_SPACING = 52;
const CONTROLS_HINT = 'WASD·드래그: 시점 / Tab: 아군 전환';

function createLineupCanvas(
  assets: GameAssets,
  size: { width: number; height: number },
  members: readonly LineupMember[],
  groundY: number,
  scale: number,
): HTMLCanvasElement {
  const canvas = createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas 2D is not available.');
  }
  preparePixelContext(context);
  for (const { mercId, direction, x } of members) {
    const { slotId, flipX } = mercSpriteFor(mercId, direction);
    const image = assets.images.get(slotId);
    if (!image) {
      throw new Error(`Sprite image ${slotId} is not loaded.`);
    }
    drawSpriteFrame(context, image, getSprite(assets.manifest, slotId), {
      animation: 'idle',
      frameIndex: 0,
      x,
      y: groundY,
      flipX,
      scale,
    });
  }
  return canvas;
}

function createTitleScreen(assets: GameAssets, onHire: () => void, onTutorial: () => void): HTMLElement {
  const firstX = (TITLE_CANVAS_WIDTH - TITLE_LINEUP_SPACING * (MERC_IDS.length - 1)) / 2;
  const lineup = createLineupCanvas(
    assets,
    { width: TITLE_CANVAS_WIDTH, height: TITLE_CANVAS_HEIGHT },
    MERC_IDS.map((mercId, index) => ({
      mercId,
      direction: index < MERC_IDS.length / 2 ? 'SE' : 'SW',
      x: firstX + index * TITLE_LINEUP_SPACING,
    })),
    TITLE_CANVAS_HEIGHT - 6,
    1,
  );
  lineup.className = 'title-lineup';
  lineup.setAttribute('aria-hidden', 'true');
  return createElement('main', { className: 'screen title-screen' }, [
    createElement('div', { className: 'title-panel bevel' }, [
      createElement('h1', { className: 'title-logo', text: 'SPLASH ALLIANCE' }),
      createElement('p', { className: 'title-subtitle', text: 'WATERPARK MERCENARY SKIRMISH' }),
      lineup,
      createElement('div', { className: 'title-actions' }, [
        createButton('command-button command-primary', '[ HIRE SQUAD ]', onHire),
        createButton('command-button title-tutorial', '[ HOW TO PLAY ]', onTutorial),
      ]),
    ]),
  ]);
}

function createBattleScreen(
  assets: GameAssets,
  draft: SquadDraft,
  onRematch: () => void,
  onHireNewSquad: () => void,
): MountedScreen {
  const battle = createBattleState(draft);
  const canvas = createElement('canvas', { className: 'battle-canvas' });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '워터파크 전장. 타일을 클릭해 이동하고 라이벌을 클릭해 사격한다. 우클릭으로 이동과 조준 모드를 전환한다.');
  const hud = createBattleHud({ assets, battle, getController: () => controller });
  const rivalStrip = createRivalStrip({ battle, getController: () => controller });
  const updatePanels = (snapshot: BattleSnapshot): void => {
    hud.update(snapshot);
    rivalStrip.update(snapshot);
  };
  const helpButton = createButton('command-button', '[ ? HELP ]', () => openHelp());
  helpButton.setAttribute('aria-haspopup', 'dialog');
  helpButton.addEventListener('mousedown', (event) => event.preventDefault());
  const header = createElement('header', { className: 'terminal-bar battle-header bevel' }, [
    createElement('h1', { className: 'terminal-title', text: 'SPLASH ALLIANCE' }),
    rivalStrip.element,
    createElement('p', { className: 'controls-hint', text: CONTROLS_HINT }),
    createElement('div', { className: 'battle-actions' }, [
      helpButton,
      createButton('command-button', '[ HIRE NEW SQUAD ]', onHireNewSquad),
    ]),
  ]);
  const sections = [header, createElement('div', { className: 'battle-stage' }, [canvas]), hud.element];
  const setSectionsInert = (inert: boolean): void => sections.forEach((section) => (section.inert = inert));
  let focusBeforeHelp: HTMLElement | null = null;
  const help = createTutorialModal({
    onClose: () => {
      setSectionsInert(false);
      controller.setInputPaused(false);
      focusBeforeHelp?.focus();
    },
  });
  const openHelp = (): void => {
    focusBeforeHelp = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    controller.setInputPaused(true);
    setSectionsInert(true);
    help.open();
  };
  const element = createElement('main', { className: 'screen battle-screen' }, [...sections, help.element]);
  const showResult = (state: BattleState): void => {
    help.close();
    const overlay = createResultOverlay({ assets, state, onRematch, onHireNewSquad });
    setSectionsInert(true);
    element.append(overlay);
    overlay.querySelector<HTMLElement>('[role="dialog"]')?.focus();
  };
  const controller = createBattleController({ canvas, assets, battle, onChange: updatePanels, onFinish: showResult });
  updatePanels(controller.getSnapshot());
  return {
    element,
    dispose: () => {
      help.destroy();
      controller.destroy();
    },
  };
}

function createScreen(assets: GameAssets, screen: Screen, navigate: (next: Screen) => void): MountedScreen {
  switch (screen.name) {
    case 'title':
      return {
        element: createTitleScreen(
          assets,
          () => navigate({ name: 'hire' }),
          () => navigate({ name: 'tutorial' }),
        ),
      };
    case 'tutorial':
      return {
        element: createTutorialScreen({
          onBack: () => navigate({ name: 'title' }),
          onHire: () => navigate({ name: 'hire' }),
        }),
      };
    case 'hire':
      return {
        element: createHireScreen({
          manifest: assets.manifest,
          baseUrl: assets.baseUrl,
          onDeploy: (draft) => navigate({ name: 'battle', draft }),
          onBack: () => navigate({ name: 'title' }),
        }),
      };
    case 'battle':
      return createBattleScreen(
        assets,
        screen.draft,
        () => navigate({ name: 'battle', draft: screen.draft }),
        () => navigate({ name: 'hire' }),
      );
  }
}

function startRouter(root: HTMLElement, assets: GameAssets): void {
  let mounted: MountedScreen | null = null;
  const navigate = (screen: Screen): void => {
    mounted?.dispose?.();
    mounted = createScreen(assets, screen, navigate);
    mounted.element.tabIndex = -1;
    root.dataset.screen = screen.name;
    root.replaceChildren(mounted.element);
    mounted.element.focus();
  };
  navigate({ name: 'title' });
}

function createNotice(message: string, actions: readonly Node[] = []): HTMLElement {
  return createElement('main', { className: 'screen title-screen' }, [
    createElement('div', { className: 'title-panel bevel' }, [createElement('p', { text: message }), ...actions]),
  ]);
}

async function bootstrap(root: HTMLElement): Promise<void> {
  root.replaceChildren(createNotice('작전 자료를 불러오는 중…'));
  try {
    const baseUrl = import.meta.env.BASE_URL;
    const manifest = await fetchManifest(baseUrl);
    const images = await loadSpriteImages(manifest, baseUrl);
    startRouter(root, { baseUrl, manifest, images });
  } catch (error) {
    console.error(error);
    root.replaceChildren(
      createNotice('작전 자료를 불러오지 못했습니다. 연결을 확인하고 다시 시도하세요.', [
        createButton('command-button', '[ RETRY ]', () => void bootstrap(root)),
      ]),
    );
  }
}

const appRoot = document.querySelector<HTMLDivElement>('#app');
if (appRoot) {
  void bootstrap(appRoot);
}
