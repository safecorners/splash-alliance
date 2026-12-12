import type { AnimationTrack, MercAction, MercId, SourceDirection, SpriteEntry } from './manifest';
import { mercSheetSlotId } from './manifest';

export const DIRECTIONS = ['SE', 'SW', 'NE', 'NW'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export type PlaybackMode = 'loop' | 'clamp';

export interface DirectionRender {
  sourceDir: SourceDirection;
  flipX: boolean;
}

export interface SourceRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface DrawPlacement {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface SpriteDrawingContext {
  imageSmoothingEnabled: boolean;
  globalAlpha: number;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  drawImage(
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}

export interface DrawSpriteOptions {
  animation: string;
  frameIndex: number;
  x: number;
  y: number;
  flipX?: boolean;
  scale?: number;
  alpha?: number;
}

const DIRECTION_RENDERS: Record<Direction, DirectionRender> = {
  SE: { sourceDir: 'SE', flipX: false },
  SW: { sourceDir: 'SE', flipX: true },
  NE: { sourceDir: 'NE', flipX: false },
  NW: { sourceDir: 'NE', flipX: true },
};

export function resolveDirectionRender(direction: Direction): DirectionRender {
  return DIRECTION_RENDERS[direction];
}

export function mercSpriteFor(mercId: MercId, direction: Direction): { slotId: string; flipX: boolean } {
  const render = resolveDirectionRender(direction);
  return { slotId: mercSheetSlotId(mercId, render.sourceDir), flipX: render.flipX };
}

export function resolveFrameIndex(frameCount: number, step: number, mode: PlaybackMode): number {
  if (frameCount <= 0) {
    throw new Error('frameCount must be positive.');
  }
  const wholeStep = Math.floor(step);
  if (mode === 'clamp') {
    return Math.min(Math.max(wholeStep, 0), frameCount - 1);
  }
  return ((wholeStep % frameCount) + frameCount) % frameCount;
}

export function frameIndexAtTime(
  elapsedMs: number,
  fps: number,
  frameCount: number,
  mode: PlaybackMode,
): number {
  return resolveFrameIndex(frameCount, (Math.max(0, elapsedMs) * fps) / 1000, mode);
}

export function playbackModeFor(action: MercAction | string): PlaybackMode {
  return action === 'soaked' || action === 'shoot' ? 'clamp' : 'loop';
}

export function getAnimationTrack(sprite: SpriteEntry, animation: string): AnimationTrack {
  const track = sprite.animations[animation];
  if (!track) {
    throw new Error(`Sprite ${sprite.id} has no animation ${animation}.`);
  }
  return track;
}

export function frameSourceRect(sprite: SpriteEntry, animation: string, frameIndex: number): SourceRect {
  const track = getAnimationTrack(sprite, animation);
  const column = resolveFrameIndex(track.frames, frameIndex, 'clamp');
  return {
    sx: column * sprite.frameWidth,
    sy: track.row * sprite.frameHeight,
    sw: sprite.frameWidth,
    sh: sprite.frameHeight,
  };
}

export function anchorXForFlip(sprite: SpriteEntry, flipX: boolean): number {
  return flipX ? sprite.frameWidth - sprite.anchorX : sprite.anchorX;
}

export function computeDrawPlacement(
  sprite: SpriteEntry,
  x: number,
  y: number,
  flipX: boolean,
  scale = 1,
): DrawPlacement {
  const integerScale = Math.max(1, Math.round(scale));
  return {
    dx: Math.round(x) - anchorXForFlip(sprite, flipX) * integerScale,
    dy: Math.round(y) - sprite.anchorY * integerScale,
    dw: sprite.frameWidth * integerScale,
    dh: sprite.frameHeight * integerScale,
  };
}

export function mapFramePixelToScreen(
  sprite: SpriteEntry,
  placement: DrawPlacement,
  frameX: number,
  frameY: number,
  flipX: boolean,
): { x: number; y: number } {
  const scale = placement.dw / sprite.frameWidth;
  const mirroredX = flipX ? sprite.frameWidth - frameX : frameX;
  return { x: placement.dx + mirroredX * scale, y: placement.dy + frameY * scale };
}

export function preparePixelContext(context: Pick<SpriteDrawingContext, 'imageSmoothingEnabled'>): void {
  context.imageSmoothingEnabled = false;
}

export function drawSpriteFrame(
  context: SpriteDrawingContext,
  image: CanvasImageSource,
  sprite: SpriteEntry,
  options: DrawSpriteOptions,
): DrawPlacement {
  const flipX = options.flipX === true;
  const source = frameSourceRect(sprite, options.animation, options.frameIndex);
  const placement = computeDrawPlacement(sprite, options.x, options.y, flipX, options.scale);
  context.save();
  preparePixelContext(context);
  context.globalAlpha = options.alpha ?? 1;
  if (flipX) {
    context.translate(placement.dx + placement.dw, placement.dy);
    context.scale(-1, 1);
    context.drawImage(image, source.sx, source.sy, source.sw, source.sh, 0, 0, placement.dw, placement.dh);
  } else {
    context.drawImage(
      image,
      source.sx,
      source.sy,
      source.sw,
      source.sh,
      placement.dx,
      placement.dy,
      placement.dw,
      placement.dh,
    );
  }
  context.restore();
  return placement;
}
