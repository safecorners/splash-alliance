import { TILE_SLOT_IDS, type SpriteEntry, type TileSlotId } from '../assets/manifest';
import { isoDiamondOutlinePixels } from '../assets/overlays';
import { resolveFrameIndex } from '../assets/spriteRenderer';
import {
  VIEWER_SOURCES,
  animationLoop,
  blitStage,
  checkboxControl,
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

export const CARPET_SIZE = 5;
const STAGE_MARGIN = 16;

export interface CarpetCell {
  column: number;
  row: number;
  x: number;
  y: number;
}

export function isoCarpetCells(size: number, tileWidth: number, tileHeight: number, originX: number, originY: number): CarpetCell[] {
  const cells: CarpetCell[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      cells.push({
        column,
        row,
        x: originX + (column - row) * (tileWidth / 2),
        y: originY + (column + row) * (tileHeight / 2),
      });
    }
  }
  return cells;
}

interface TileState {
  tileId: TileSlotId;
  source: ViewerSource;
  zoom: number;
  outline: boolean;
  animate: boolean;
  fps: number;
  step: number;
}

function drawTileOutline(context: CanvasRenderingContext2D, left: number, top: number, sprite: SpriteEntry): void {
  const centerX = left + sprite.frameWidth / 2;
  const centerY = top + sprite.frameHeight / 2;
  context.fillStyle = 'rgba(255, 225, 77, 0.85)';
  for (const pixel of isoDiamondOutlinePixels(sprite.frameWidth / 2, sprite.frameHeight / 2)) {
    context.fillRect(centerX + pixel.x, centerY + pixel.y, 1, 1);
  }
}

export function createTileInspector(data: ViewerData): Inspector {
  const state: TileState = {
    tileId: 'tile_water',
    source: 'active',
    zoom: 2,
    outline: false,
    animate: true,
    fps: 3,
    step: 0,
  };
  const tileWidth = data.manifest.tile.width;
  const tileHeight = data.manifest.tile.height;
  const stage = element('canvas', {
    width: String(tileWidth * CARPET_SIZE + STAGE_MARGIN * 2),
    height: String(tileHeight * CARPET_SIZE + STAGE_MARGIN * 2),
  });
  const stageContext = create2dContext(stage);
  const display = element('canvas', { class: 'stage', 'data-testid': 'tile-canvas' });
  const displayContext = create2dContext(display);
  const info = element('pre', { class: 'info', 'data-testid': 'tile-info' });

  const controls = element('div', { class: 'controls' }, [
    labeled(
      '타일',
      selectControl(
        TILE_SLOT_IDS.map((tileId) => ({ value: tileId, label: tileId })),
        state.tileId,
        (value) => {
          state.tileId = value;
          state.step = 0;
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
      '줌',
      rangeControl(1, 4, state.zoom, (value) => {
        state.zoom = value;
      }),
    ),
    labeled(
      '마름모 외곽선',
      checkboxControl(state.outline, (value) => {
        state.outline = value;
      }),
    ),
    labeled(
      '물결 재생',
      checkboxControl(state.animate, (value) => {
        state.animate = value;
      }),
    ),
    labeled(
      '물결 FPS',
      rangeControl(1, 8, state.fps, (value) => {
        state.fps = value;
      }),
    ),
  ]);

  const root = element('section', { class: 'inspector', 'data-inspector': 'tiles' }, [
    element('h2', {}, ['5×5 아이소메트릭 타일 이음새 인스펙터']),
    controls,
    element('div', { class: 'stage-wrap' }, [display]),
    info,
  ]);

  const images = new Map<string, HTMLImageElement>();
  function imageFor(sprite: SpriteEntry): HTMLImageElement | null {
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
    if (state.animate) {
      state.step += (elapsed * state.fps) / 1000;
    }
    paintBackground(stageContext, stage.width, stage.height, 'checker');
    const sprite = resolveViewerSprite(data, state.tileId, state.source);
    if (!sprite) {
      info.textContent = `${state.tileId} · 소스 ${state.source}: 후보 없음`;
      blitStage(displayContext, stage, state.zoom);
      return;
    }
    const image = imageFor(sprite);
    const frameCount = sprite.animations.default?.frames ?? 1;
    const frameIndex = resolveFrameIndex(frameCount, state.step, 'loop');
    const originX = stage.width / 2 - tileWidth / 2;
    const cells = isoCarpetCells(CARPET_SIZE, tileWidth, tileHeight, originX, STAGE_MARGIN);
    if (image) {
      for (const cell of cells) {
        stageContext.drawImage(
          image,
          frameIndex * sprite.frameWidth,
          0,
          sprite.frameWidth,
          sprite.frameHeight,
          Math.round(cell.x),
          Math.round(cell.y),
          sprite.frameWidth,
          sprite.frameHeight,
        );
      }
      if (state.outline) {
        for (const cell of cells) {
          drawTileOutline(stageContext, Math.round(cell.x), Math.round(cell.y), sprite);
        }
      }
    }
    blitStage(displayContext, stage, state.zoom);
    info.textContent = `슬롯 ${sprite.id} · 소스 ${sprite.source} · 프레임 ${frameIndex + 1}/${frameCount} · 타일 ${sprite.frameWidth}×${sprite.frameHeight} · 카펫 ${CARPET_SIZE}×${CARPET_SIZE}`;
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
