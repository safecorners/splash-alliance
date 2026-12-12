import { MERC_IDS, PROP_SLOT_IDS, type MercId, type PropSlotId, type SpriteEntry } from '../assets/manifest';
import { sortByDepth } from '../assets/depthSort';
import { drawSpriteFrame, mercSpriteFor, resolveFrameIndex } from '../assets/spriteRenderer';
import {
  VIEWER_SOURCES,
  animationLoop,
  blitStage,
  create2dContext,
  element,
  labeled,
  loadSpriteImage,
  paintBackground,
  rangeControl,
  resolveViewerSprite,
  selectControl,
  type Inspector,
  type ViewerData,
  type ViewerSource,
} from './viewerKit';

export type MercPlacement = 'none' | 'behind' | 'front';
type PropBackground = 'checker' | 'dark' | 'magenta' | 'floor';

const STAGE_WIDTH = 160;
const STAGE_HEIGHT = 140;
const PROP_POINT = { x: 80, y: 112 } as const;
export const PLACEMENT_OFFSETS: Record<Exclude<MercPlacement, 'none'>, { x: number; y: number }> = {
  behind: { x: 12, y: -10 },
  front: { x: -12, y: 10 },
};

export interface SceneItem {
  kind: 'prop' | 'merc';
  footX: number;
  footY: number;
}

export function buildPropScene(placement: MercPlacement, propPoint = PROP_POINT): SceneItem[] {
  const items: SceneItem[] = [{ kind: 'prop', footX: propPoint.x, footY: propPoint.y }];
  if (placement !== 'none') {
    const offset = PLACEMENT_OFFSETS[placement];
    items.push({ kind: 'merc', footX: propPoint.x + offset.x, footY: propPoint.y + offset.y });
  }
  return sortByDepth(items);
}

interface PropState {
  propId: PropSlotId;
  source: ViewerSource;
  background: PropBackground;
  mercId: MercId;
  placement: MercPlacement;
  stance: 'idle' | 'crouch';
  zoom: number;
  step: number;
}

export function createPropInspector(data: ViewerData): Inspector {
  const state: PropState = {
    propId: 'prop_umbrella',
    source: 'active',
    background: 'checker',
    mercId: 'merc_rex',
    placement: 'behind',
    stance: 'idle',
    zoom: 3,
    step: 0,
  };
  const stage = element('canvas', { width: String(STAGE_WIDTH), height: String(STAGE_HEIGHT) });
  const stageContext = create2dContext(stage);
  const display = element('canvas', { class: 'stage', 'data-testid': 'prop-canvas' });
  const displayContext = create2dContext(display);
  const info = element('pre', { class: 'info', 'data-testid': 'prop-info' });

  const controls = element('div', { class: 'controls' }, [
    labeled(
      '프롭',
      selectControl(
        PROP_SLOT_IDS.map((propId) => ({ value: propId, label: propId.replace('prop_', '') })),
        state.propId,
        (value) => {
          state.propId = value;
        },
      ),
    ),
    labeled(
      '소스',
      selectControl(
        VIEWER_SOURCES.map((source) => ({ value: source, label: source })),
        state.source,
        (value) => {
          state.source = value;
        },
      ),
    ),
    labeled(
      '배경',
      selectControl(
        [
          { value: 'checker' as PropBackground, label: '체커보드' },
          { value: 'dark' as PropBackground, label: '블랙' },
          { value: 'magenta' as PropBackground, label: '마젠타' },
          { value: 'floor' as PropBackground, label: '풀 타일' },
        ],
        state.background,
        (value) => {
          state.background = value;
        },
      ),
    ),
    labeled(
      '용병',
      selectControl(
        MERC_IDS.map((mercId) => ({ value: mercId, label: mercId.replace('merc_', '').toUpperCase() })),
        state.mercId,
        (value) => {
          state.mercId = value;
        },
      ),
    ),
    labeled(
      '배치',
      selectControl(
        [
          { value: 'behind' as MercPlacement, label: '프롭 뒤' },
          { value: 'front' as MercPlacement, label: '프롭 앞' },
          { value: 'none' as MercPlacement, label: '없음' },
        ],
        state.placement,
        (value) => {
          state.placement = value;
        },
      ),
    ),
    labeled(
      '자세',
      selectControl(
        [
          { value: 'idle' as const, label: 'STAND' },
          { value: 'crouch' as const, label: 'CROUCH' },
        ],
        state.stance,
        (value) => {
          state.stance = value;
        },
      ),
    ),
    labeled(
      '줌',
      rangeControl(1, 6, state.zoom, (value) => {
        state.zoom = value;
      }),
    ),
  ]);

  const root = element('section', { class: 'inspector', 'data-inspector': 'props' }, [
    element('h2', {}, ['프롭 알파 프린지 & Y-정렬 인스펙터']),
    controls,
    element('div', { class: 'stage-wrap' }, [display]),
    info,
  ]);

  const images = new Map<string, HTMLImageElement>();
  function imageFor(sprite: SpriteEntry | null): HTMLImageElement | null {
    if (!sprite) {
      return null;
    }
    const cached = images.get(sprite.src);
    if (!cached) {
      void loadSpriteImage(data, sprite).then((image) => images.set(sprite.src, image));
    }
    return cached ?? null;
  }

  let lastNow = 0;
  function render(now: number): void {
    const elapsed = lastNow === 0 ? 0 : now - lastNow;
    lastNow = now;
    state.step += (elapsed * 4) / 1000;
    const floorSprite = data.manifest.sprites.tile_nonslip ?? null;
    const floorImage = imageFor(floorSprite);
    paintBackground(
      stageContext,
      STAGE_WIDTH,
      STAGE_HEIGHT,
      state.background === 'floor' ? 'pool' : state.background,
      floorImage && floorSprite ? { image: floorImage, sprite: floorSprite } : undefined,
    );
    const propSprite = resolveViewerSprite(data, state.propId, state.source);
    const propImage = imageFor(propSprite);
    const mercTarget = mercSpriteFor(state.mercId, 'SW');
    const mercSprite = resolveViewerSprite(data, mercTarget.slotId, 'active');
    const mercImage = imageFor(mercSprite);
    const scene = buildPropScene(state.placement);
    for (const item of scene) {
      if (item.kind === 'prop' && propSprite && propImage) {
        drawSpriteFrame(stageContext, propImage, propSprite, {
          animation: 'default',
          frameIndex: 0,
          x: item.footX,
          y: item.footY,
        });
      }
      if (item.kind === 'merc' && mercSprite && mercImage) {
        const frames = mercSprite.animations[state.stance]?.frames ?? 1;
        drawSpriteFrame(stageContext, mercImage, mercSprite, {
          animation: state.stance,
          frameIndex: resolveFrameIndex(frames, state.step, 'loop'),
          x: item.footX,
          y: item.footY,
          flipX: mercTarget.flipX,
        });
      }
    }
    blitStage(displayContext, stage, state.zoom);
    const order = scene.map((item) => item.kind).join(' → ');
    info.textContent = propSprite
      ? `슬롯 ${propSprite.id} · 소스 ${propSprite.source} · 엄폐 ${propSprite.cover ?? '-'} · 프레임 ${propSprite.frameWidth}×${propSprite.frameHeight} · 앵커 (${propSprite.anchorX}, ${propSprite.anchorY})\n그리기 순서(Y-정렬): ${order}`
      : `${state.propId} · 소스 ${state.source}: 후보 없음`;
  }

  const loop = animationLoop(render);
  return {
    root,
    activate() {
      lastNow = 0;
      loop.start();
    },
    deactivate() {
      loop.stop();
    },
  };
}
