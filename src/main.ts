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
import type { Team } from './game/combat';
import { createButton, createElement } from './game/domKit';
import { createHireScreen, createPortrait } from './game/hireScreen';
import { getMercProfile } from './game/roster';
import { createBattleState, type BattleState } from './game/state';

type Screen = { name: 'title' } | { name: 'hire' } | { name: 'battle'; battle: BattleState };

interface GameAssets {
  baseUrl: string;
  manifest: AssetManifest;
  images: SpriteImageMap;
}

interface LineupMember {
  mercId: MercId;
  direction: Direction;
  x: number;
}

const BATTLE_CANVAS_WIDTH = 640;
const BATTLE_CANVAS_HEIGHT = 360;
const TITLE_CANVAS_WIDTH = 320;
const TITLE_CANVAS_HEIGHT = 72;
const TITLE_LINEUP_SPACING = 72;
const SQUAD_PORTRAIT_SIZE = 64;
const SQUAD_TITLES: Readonly<Record<Team, string>> = { ally: 'YOUR SQUAD', rival: 'RIVAL SQUAD' };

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

function createSquadSummary(assets: GameAssets, battle: BattleState, team: Team): HTMLElement {
  const members = battle.units.filter((unit) => unit.team === team);
  const summary = createElement('section', { className: 'squad-summary bevel' }, [
    createElement('h2', { className: 'squad-title', text: SQUAD_TITLES[team] }),
    ...members.map((unit) => {
      const profile = getMercProfile(unit.id);
      return createElement('div', { className: 'squad-member' }, [
        createElement('span', { className: 'portrait-frame' }, [
          createPortrait(assets.manifest, assets.baseUrl, profile, SQUAD_PORTRAIT_SIZE),
        ]),
        createElement('span', { className: 'squad-dossier' }, [
          createElement('span', { className: 'callsign', text: profile.callsign }),
          createElement('span', { text: profile.weaponName }),
          createElement('span', { text: `AP ${unit.ap} / DRY ${unit.dryness}` }),
        ]),
      ]);
    }),
  ]);
  summary.dataset.team = team;
  return summary;
}

function createBattleScreen(assets: GameAssets, battle: BattleState, onReturnToHire: () => void): HTMLElement {
  const lineupXs = [120, 220, 420, 520] as const;
  const canvas = createLineupCanvas(
    assets,
    { width: BATTLE_CANVAS_WIDTH, height: BATTLE_CANVAS_HEIGHT },
    lineupXs.flatMap((x, index) => {
      const unit = battle.units[index];
      return unit ? [{ mercId: unit.id, direction: unit.team === 'ally' ? 'SE' : 'SW', x }] : [];
    }),
    240,
    2,
  );
  canvas.className = 'battle-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '아군과 라이벌 스쿼드 대치 화면');
  return createElement('main', { className: 'screen battle-screen' }, [
    createElement('header', { className: 'terminal-bar bevel' }, [
      createElement('h1', { className: 'terminal-title', text: `TURN ${battle.turn}` }),
      createElement('p', { className: 'battle-log', text: battle.log.at(-1)?.message ?? '' }),
      createButton('command-button', '[ HIRE NEW SQUAD ]', onReturnToHire),
    ]),
    createElement('div', { className: 'battle-stage' }, [canvas]),
    createElement('footer', { className: 'battle-squads' }, [
      createSquadSummary(assets, battle, 'ally'),
      createSquadSummary(assets, battle, 'rival'),
    ]),
  ]);
}

function createScreen(assets: GameAssets, screen: Screen, navigate: (next: Screen) => void): HTMLElement {
  switch (screen.name) {
    case 'title':
      return createTitleScreen(assets, () => navigate({ name: 'hire' }));
    case 'hire':
      return createHireScreen({
        manifest: assets.manifest,
        baseUrl: assets.baseUrl,
        onDeploy: (draft) => navigate({ name: 'battle', battle: createBattleState(draft) }),
        onBack: () => navigate({ name: 'title' }),
      });
    case 'battle':
      return createBattleScreen(assets, screen.battle, () => navigate({ name: 'hire' }));
  }
}

function startRouter(root: HTMLElement, assets: GameAssets): void {
  const navigate = (screen: Screen): void => {
    const element = createScreen(assets, screen, navigate);
    element.tabIndex = -1;
    root.dataset.screen = screen.name;
    root.replaceChildren(element);
    element.focus();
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
