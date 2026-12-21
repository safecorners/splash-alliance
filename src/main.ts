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
import { createBattleController, type BattleController, type BattleSnapshot } from './game/battleController';
import type { Team } from './game/combat';
import { createButton, createElement } from './game/domKit';
import { createHireScreen, createPortrait } from './game/hireScreen';
import { getMercProfile } from './game/roster';
import { createBattleState, getActiveUnit, STANCE_AP_COST, type BattleOutcome, type BattleState } from './game/state';

type Screen = { name: 'title' } | { name: 'hire' } | { name: 'battle'; battle: BattleState };

interface GameAssets {
  baseUrl: string;
  manifest: AssetManifest;
  images: SpriteImageMap;
}

interface MountedScreen {
  element: HTMLElement;
  dispose?: () => void;
}

interface BattlePanel {
  element: HTMLElement;
  update: (snapshot: BattleSnapshot) => void;
}

interface LineupMember {
  mercId: MercId;
  direction: Direction;
  x: number;
}

const TITLE_CANVAS_WIDTH = 320;
const TITLE_CANVAS_HEIGHT = 72;
const TITLE_LINEUP_SPACING = 72;
const SQUAD_PORTRAIT_SIZE = 64;
const SQUAD_TITLES: Readonly<Record<Team, string>> = { ally: 'YOUR SQUAD', rival: 'RIVAL SQUAD' };
const OUTCOME_TITLES: Readonly<Record<Exclude<BattleOutcome, 'ongoing'>, string>> = {
  ally_victory: 'MISSION COMPLETE!',
  rival_victory: 'SQUAD SOAKED!',
};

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

function createTitleScreen(assets: GameAssets, onHire: () => void): HTMLElement {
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
      createButton('command-button command-primary', '[ HIRE SQUAD ]', onHire),
    ]),
  ]);
}

function createSquadSummary(assets: GameAssets, battle: BattleState, team: Team): BattlePanel {
  const members = battle.units
    .filter((unit) => unit.team === team)
    .map((unit) => {
      const profile = getMercProfile(unit.id);
      const status = createElement('span');
      const element = createElement('div', { className: 'squad-member' }, [
        createElement('span', { className: 'portrait-frame' }, [
          createPortrait(assets.manifest, assets.baseUrl, profile, SQUAD_PORTRAIT_SIZE),
        ]),
        createElement('span', { className: 'squad-dossier' }, [
          createElement('span', { className: 'callsign', text: profile.callsign }),
          createElement('span', { text: profile.weaponName }),
          status,
        ]),
      ]);
      return { id: unit.id, element, status };
    });
  const element = createElement('section', { className: 'squad-summary bevel' }, [
    createElement('h2', { className: 'squad-title', text: SQUAD_TITLES[team] }),
    ...members.map((member) => member.element),
  ]);
  element.dataset.team = team;
  return {
    element,
    update: ({ state }) => {
      for (const member of members) {
        const unit = state.units.find((candidate) => candidate.id === member.id);
        if (unit) {
          member.element.dataset.active = String(unit.id === state.activeUnitId && !unit.soaked);
          member.element.dataset.soaked = String(unit.soaked);
          member.status.textContent = unit.soaked ? 'SOAKED' : `AP ${unit.ap} / DRY ${unit.dryness}`;
        }
      }
    },
  };
}

function createBattleCommands(getController: () => BattleController): BattlePanel {
  const moveButton = createButton('command-button', '[ MOVE ]', () => getController().setMode('move'));
  const shootButton = createButton('command-button', '[ SHOOT ]', () => getController().setMode('shoot'));
  const stanceButton = createButton('command-button', '[ CROUCH ]', () => getController().toggleStance());
  const endTurnButton = createButton('command-button', '[ END TURN ]', () => getController().endPlayerTurn());
  const element = createElement('section', { className: 'battle-commands bevel' }, [
    moveButton,
    shootButton,
    stanceButton,
    endTurnButton,
  ]);
  element.setAttribute('aria-label', '전술 명령');
  element.addEventListener('pointerdown', (event) => event.preventDefault());
  return {
    element,
    update: ({ state, mode, busy }) => {
      const active = getActiveUnit(state);
      const { shootAp } = getMercProfile(active.id);
      const locked = busy || state.phase !== 'player' || state.outcome !== 'ongoing';
      moveButton.disabled = locked;
      moveButton.setAttribute('aria-pressed', String(mode === 'move'));
      shootButton.disabled = locked || active.ap < shootAp;
      shootButton.setAttribute('aria-pressed', String(mode === 'shoot'));
      stanceButton.disabled = locked || active.ap < STANCE_AP_COST;
      endTurnButton.disabled = locked;
      if (state.phase === 'player') {
        shootButton.textContent = `[ SHOOT (${shootAp} AP) ]`;
        stanceButton.textContent = `[ ${active.stance === 'crouch' ? 'STAND' : 'CROUCH'} (${STANCE_AP_COST} AP) ]`;
      }
    },
  };
}

function describeTurn(state: BattleState): string {
  if (state.outcome !== 'ongoing') {
    return OUTCOME_TITLES[state.outcome];
  }
  return `TURN ${state.turn} — ${state.phase === 'player' ? 'PLAYER' : 'RIVAL'}`;
}

function createBattleScreen(assets: GameAssets, battle: BattleState, onReturnToHire: () => void): MountedScreen {
  const canvas = createElement('canvas', { className: 'battle-canvas' });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '워터파크 전장. 타일을 클릭해 이동하고 라이벌을 클릭해 사격한다.');
  const turnTitle = createElement('h1', { className: 'terminal-title' });
  const battleLog = createElement('p', { className: 'battle-log' });
  battleLog.setAttribute('role', 'status');
  const panels = [
    createSquadSummary(assets, battle, 'ally'),
    createBattleCommands(() => controller),
    createSquadSummary(assets, battle, 'rival'),
  ];
  const update = (snapshot: BattleSnapshot): void => {
    turnTitle.textContent = describeTurn(snapshot.state);
    battleLog.textContent = snapshot.state.log.at(-1)?.message ?? '';
    panels.forEach((panel) => panel.update(snapshot));
  };
  const controller = createBattleController({ canvas, assets, battle, onChange: update });
  update(controller.getSnapshot());
  const element = createElement('main', { className: 'screen battle-screen' }, [
    createElement('header', { className: 'terminal-bar bevel' }, [
      turnTitle,
      battleLog,
      createButton('command-button', '[ HIRE NEW SQUAD ]', onReturnToHire),
    ]),
    createElement('div', { className: 'battle-stage' }, [canvas]),
    createElement(
      'footer',
      { className: 'battle-hud' },
      panels.map((panel) => panel.element),
    ),
  ]);
  return { element, dispose: controller.destroy };
}

function createScreen(assets: GameAssets, screen: Screen, navigate: (next: Screen) => void): MountedScreen {
  switch (screen.name) {
    case 'title':
      return { element: createTitleScreen(assets, () => navigate({ name: 'hire' })) };
    case 'hire':
      return {
        element: createHireScreen({
          manifest: assets.manifest,
          baseUrl: assets.baseUrl,
          onDeploy: (draft) => navigate({ name: 'battle', battle: createBattleState(draft) }),
          onBack: () => navigate({ name: 'title' }),
        }),
      };
    case 'battle':
      return createBattleScreen(assets, screen.battle, () => navigate({ name: 'hire' }));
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
