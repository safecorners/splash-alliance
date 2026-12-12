import { MERC_ACTIONS, MERC_IDS, type MercId, type SpriteEntry } from '../assets/manifest';
import { drawIsoRing, type TeamSide } from '../assets/overlays';
import {
  DIRECTIONS,
  drawSpriteFrame,
  frameSourceRect,
  mercSpriteFor,
  playbackModeFor,
  resolveFrameIndex,
  type Direction,
} from '../assets/spriteRenderer';
import {
  BACKGROUNDS,
  VIEWER_SOURCES,
  animationLoop,
  blitStage,
  buttonControl,
  checkboxControl,
  create2dContext,
  element,
  labeled,
  loadSpriteImage,
  measureFrameBounds,
  paintBackground,
  rangeControl,
  resolveViewerSprite,
  selectControl,
  type BackgroundKind,
  type Inspector,
  type ViewerData,
  type ViewerSource,
} from './viewerKit';

type Subject = MercId | 'fx_splash';
type RingPreview = 'none' | TeamSide;

interface AnimState {
  subject: Subject;
  source: ViewerSource;
  direction: Direction;
  action: string;
  playing: boolean;
  fps: number;
  zoom: number;
  background: BackgroundKind;
  crosshair: boolean;
  boundingBox: boolean;
  onionSkin: boolean;
  ring: RingPreview;
  step: number;
}

const STAGE_SIZE = 96;
const MERC_FOOT_POINT = { x: 48, y: 78 } as const;
const FX_CENTER_POINT = { x: 48, y: 48 } as const;
const ONION_ALPHA = 0.3;

const SUBJECT_OPTIONS: { value: Subject; label: string }[] = [
  ...MERC_IDS.map((mercId) => ({ value: mercId as Subject, label: mercId.replace('merc_', '').toUpperCase() })),
  { value: 'fx_splash', label: 'FX SPLASH' },
];

export function resolveSubjectSprite(subject: Subject, direction: Direction): { slotId: string; flipX: boolean } {
  if (subject === 'fx_splash') {
    return { slotId: 'fx_splash', flipX: direction === 'SW' || direction === 'NW' };
  }
  return mercSpriteFor(subject, direction);
}

function animationNameFor(sprite: SpriteEntry, requested: string): string {
  return sprite.animations[requested] ? requested : (Object.keys(sprite.animations)[0] ?? 'default');
}

function drawCrosshair(context: CanvasRenderingContext2D, x: number, y: number): void {
  context.fillStyle = '#FFE14D';
  context.fillRect(x - 6, y, 13, 1);
  context.fillRect(x, y - 6, 1, 13);
  context.fillStyle = '#FF2BD6';
  context.fillRect(x, y, 1, 1);
}

function drawBoundingBox(
  context: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  height: number,
): void {
  context.strokeStyle = '#7CFF6B';
  context.lineWidth = 1;
  context.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1);
}

export function createAnimInspector(data: ViewerData): Inspector {
  const state: AnimState = {
    subject: 'merc_rex',
    source: 'active',
    direction: 'SE',
    action: 'idle',
    playing: true,
    fps: 8,
    zoom: 4,
    background: 'checker',
    crosshair: true,
    boundingBox: false,
    onionSkin: false,
    ring: 'none',
    step: 0,
  };

  const stage = element('canvas', { width: String(STAGE_SIZE), height: String(STAGE_SIZE) });
  const stageContext = create2dContext(stage);
  const display = element('canvas', { class: 'stage', 'data-testid': 'anim-canvas' });
  const displayContext = create2dContext(display);
  const info = element('pre', { class: 'info', 'data-testid': 'anim-info' });

  const actionSelect = selectControl(
    MERC_ACTIONS.map((action) => ({ value: action as string, label: action })),
    state.action,
    (value) => {
      state.action = value;
      state.step = 0;
    },
  );
  const playButton = buttonControl('일시정지', () => {
    state.playing = !state.playing;
    playButton.textContent = state.playing ? '일시정지' : '재생';
  });

  const controls = element('div', { class: 'controls' }, [
    labeled(
      '대상',
      selectControl(SUBJECT_OPTIONS, state.subject, (value) => {
        state.subject = value;
        state.step = 0;
        actionSelect.disabled = value === 'fx_splash';
      }),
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
      '방향',
      selectControl(
        DIRECTIONS.map((direction) => ({
          value: direction,
          label: direction === 'SW' || direction === 'NW' ? `${direction} (반전)` : direction,
        })),
        state.direction,
        (value) => {
          state.direction = value;
        },
      ),
    ),
    labeled('동작', actionSelect),
    playButton,
    buttonControl('◀ 이전', () => {
      state.playing = false;
      playButton.textContent = '재생';
      state.step = Math.floor(state.step) - 1;
    }),
    buttonControl('다음 ▶', () => {
      state.playing = false;
      playButton.textContent = '재생';
      state.step = Math.floor(state.step) + 1;
    }),
    labeled(
      'FPS',
      rangeControl(2, 12, state.fps, (value) => {
        state.fps = value;
      }),
    ),
    labeled(
      '줌',
      rangeControl(1, 8, state.zoom, (value) => {
        state.zoom = value;
      }),
    ),
    labeled(
      '배경',
      selectControl(
        BACKGROUNDS.map((background) => ({ value: background, label: background })),
        state.background,
        (value) => {
          state.background = value;
        },
      ),
    ),
    labeled(
      '앵커 십자선',
      checkboxControl(state.crosshair, (value) => {
        state.crosshair = value;
      }),
    ),
    labeled(
      '바운딩 박스',
      checkboxControl(state.boundingBox, (value) => {
        state.boundingBox = value;
      }),
    ),
    labeled(
      '어니언스킨 30%',
      checkboxControl(state.onionSkin, (value) => {
        state.onionSkin = value;
      }),
    ),
    labeled(
      '피아 링',
      selectControl(
        [
          { value: 'none' as RingPreview, label: '없음' },
          { value: 'ally' as RingPreview, label: '아군(시안)' },
          { value: 'rival' as RingPreview, label: '라이벌(크림슨)' },
        ],
        state.ring,
        (value) => {
          state.ring = value;
        },
      ),
    ),
  ]);

  const root = element('section', { class: 'inspector', 'data-inspector': 'anim' }, [
    element('h2', {}, ['용병 애니메이션 인스펙터']),
    controls,
    element('div', { class: 'stage-wrap' }, [display]),
    info,
  ]);

  let poolImage: HTMLImageElement | null = null;
  const poolSprite = data.manifest.sprites.tile_water ?? null;
  if (poolSprite) {
    void loadSpriteImage(data, poolSprite).then((image) => {
      poolImage = image;
    });
  }

  const loadedImages = new Map<string, HTMLImageElement>();
  const failedImages = new Set<string>();

  function imageFor(sprite: SpriteEntry): HTMLImageElement | null {
    const cached = loadedImages.get(sprite.src);
    if (cached || failedImages.has(sprite.src)) {
      return cached ?? null;
    }
    void loadSpriteImage(data, sprite)
      .then((image) => loadedImages.set(sprite.src, image))
      .catch((error: unknown) => {
        failedImages.add(sprite.src);
        console.warn(error);
      });
    return null;
  }

  let lastNow = 0;

  function render(now: number): void {
    const elapsed = lastNow === 0 ? 0 : now - lastNow;
    lastNow = now;
    if (state.playing) {
      state.step += (elapsed * state.fps) / 1000;
    }
    const target = resolveSubjectSprite(state.subject, state.direction);
    const sprite = resolveViewerSprite(data, target.slotId, state.source);
    paintBackground(
      stageContext,
      STAGE_SIZE,
      STAGE_SIZE,
      state.background,
      poolImage && poolSprite ? { image: poolImage, sprite: poolSprite } : undefined,
    );
    if (!sprite) {
      stageContext.fillStyle = '#FFFFFF';
      stageContext.font = '8px monospace';
      stageContext.fillText('NO CANDIDATE', 18, 48);
      info.textContent = `${target.slotId} · 소스 ${state.source}: 후보 없음`;
      blitStage(displayContext, stage, state.zoom);
      return;
    }
    const image = imageFor(sprite);
    const animation = animationNameFor(sprite, state.action);
    const track = sprite.animations[animation];
    const frameCount = track?.frames ?? 1;
    const frameIndex = resolveFrameIndex(frameCount, state.step, 'loop');
    const point = sprite.kind === 'merc' ? MERC_FOOT_POINT : FX_CENTER_POINT;
    if (state.ring !== 'none' && sprite.kind === 'merc') {
      drawIsoRing(stageContext, point.x, point.y, state.ring);
    }
    let boundsText = '-';
    if (image) {
      if (state.onionSkin && frameCount > 1) {
        drawSpriteFrame(stageContext, image, sprite, {
          animation,
          frameIndex: resolveFrameIndex(frameCount, frameIndex - 1, 'loop'),
          x: point.x,
          y: point.y,
          flipX: target.flipX,
          alpha: ONION_ALPHA,
        });
      }
      const placement = drawSpriteFrame(stageContext, image, sprite, {
        animation,
        frameIndex,
        x: point.x,
        y: point.y,
        flipX: target.flipX,
      });
      const source = frameSourceRect(sprite, animation, frameIndex);
      const bounds = measureFrameBounds(image, source.sx, source.sy, source.sw, source.sh);
      if (bounds) {
        boundsText = `${bounds.width}×${bounds.height} @(${bounds.x},${bounds.y})`;
        if (state.boundingBox) {
          const left = target.flipX ? sprite.frameWidth - bounds.x - bounds.width : bounds.x;
          drawBoundingBox(stageContext, placement.dx + left, placement.dy + bounds.y, bounds.width, bounds.height);
        }
      }
    }
    if (state.crosshair) {
      drawCrosshair(stageContext, point.x, point.y);
    }
    blitStage(displayContext, stage, state.zoom);
    info.textContent = [
      `슬롯 ${sprite.id} · 소스 ${sprite.source} · 방향 ${state.direction}${target.flipX ? ' (SE/NE 반전)' : ''}`,
      `동작 ${animation} · 프레임 ${frameIndex + 1}/${frameCount} · 게임 재생 모드 ${playbackModeFor(animation)}`,
      `프레임 ${sprite.frameWidth}×${sprite.frameHeight} · 앵커 (${sprite.anchorX}, ${sprite.anchorY}) · 불투명 영역 ${boundsText}`,
    ].join('\n');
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
