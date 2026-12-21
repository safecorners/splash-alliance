import { sortByDepth, type DepthSortable } from '../assets/depthSort';
import {
  getSprite,
  type AssetManifest,
  type MercAction,
  type MercId,
  type SpriteImageMap,
} from '../assets/manifest';
import { drawIsoRing, drawMiniBar, isoDiamondOutlinePixels } from '../assets/overlays';
import { drawPixelText, measurePixelText } from '../assets/pixelFont';
import {
  drawSpriteFrame,
  frameIndexAtTime,
  getAnimationTrack,
  mercSpriteFor,
  playbackModeFor,
  preparePixelContext,
  type Direction,
} from '../assets/spriteRenderer';
import type { ShotBlockReason, ShotPreview } from './combat';
import {
  depthKey,
  getFacingDirection,
  gridToScreen,
  MAP_SIZE,
  screenToGrid,
  TILE_H,
  TILE_W,
  type GridPoint,
  type ScreenBounds,
  type ScreenPoint,
} from './iso';
import type { GridPath, ReachableTile } from './pathfinding';
import { getMercProfile } from './roster';
import type { BattleState, BattleUnit } from './state';

export const VIEW_WIDTH = 640;
export const VIEW_HEIGHT = 360;

const HALF_TILE_W = TILE_W / 2;
const HALF_TILE_H = TILE_H / 2;
const WORLD_MARGIN = { side: 16, top: 84, bottom: 28 } as const;
const POOL_EDGE_DEPTH = 10;
const PREVIEW_PATH_DOT = 4;
const WATER_FPS = 3;
const SPLASH_FPS = 12;
const STREAM_ARC = 0.08;
const TEXT_RISE = 22;
const TEAM_RING_HALF_HEIGHTS = [9, 10, 11] as const;
const BAR_OFFSET_Y = 52;
const UNIT_BODY = { halfWidth: 12, height: 44, below: 5 } as const;
const COLORS = {
  void: '#0b2a33',
  deckEdge: '#5c3a22',
  poolEdge: '#1d5c68',
  reachable: 'rgba(120, 255, 190, 0.26)',
  reachableEdge: '#7dffc0',
  hover: '#ffffff',
  path: '#fff27a',
  target: '#ff4d5e',
  targetFill: 'rgba(255, 59, 78, 0.32)',
  targetBlocked: '#8a9aa0',
  outline: '#081418',
  panel: '#10191e',
  panelEdge: '#8fa3ab',
  text: '#e9f4f2',
  amber: '#ffc04d',
  cyan: '#5cecff',
} as const;
const STREAM_COLORS = ['#ffffff', '#8df4ff', '#38c6ff'] as const;
const ANIMATION_FPS: Readonly<Record<MercAction, number>> = { idle: 2, walk: 10, crouch: 2, shoot: 8, soaked: 4 };
const MUZZLE_OFFSETS: Readonly<Record<Direction, ScreenPoint>> = {
  SE: { x: 17, y: -31 },
  SW: { x: -17, y: -31 },
  NE: { x: 17, y: -34 },
  NW: { x: -17, y: -34 },
};
const BLOCK_LABELS: Readonly<Record<ShotBlockReason, string>> = {
  attacker_soaked: 'SOAKED',
  target_soaked: 'SOAKED',
  same_team: 'FRIENDLY',
  out_of_range: 'OUT OF RANGE',
  no_line_of_sight: 'NO LINE',
  insufficient_ap: 'NOT ENOUGH AP',
};

export type InteractionMode = 'move' | 'shoot';

export interface RendererAssets {
  manifest: AssetManifest;
  images: SpriteImageMap;
}

export type UnitMotion =
  | { kind: 'walk'; route: readonly GridPoint[]; startedAt: number; stepMs: number }
  | { kind: 'action'; animation: MercAction; facing: Direction; startedAt: number };

export interface UnitPose extends GridPoint {
  facing: Direction;
  animation: MercAction;
  elapsedMs: number;
}

export type BattleEffect =
  | { kind: 'stream'; from: ScreenPoint; to: ScreenPoint; startedAt: number; durationMs: number; travelMs: number }
  | { kind: 'splash'; at: ScreenPoint; startedAt: number; durationMs: number }
  | { kind: 'text'; at: ScreenPoint; text: string; color: string; startedAt: number; durationMs: number };

export interface TargetMark extends GridPoint {
  canShoot: boolean;
}

export interface ShotBadge extends GridPoint {
  preview: ShotPreview;
  maxRange: number;
}

export interface BattleScene {
  state: BattleState;
  now: number;
  cameraCenter: ScreenPoint;
  motions: ReadonlyMap<MercId, UnitMotion>;
  effects: readonly BattleEffect[];
  reachable: readonly ReachableTile[];
  hoverTile: GridPoint | null;
  path: GridPath | null;
  targets: readonly TargetMark[];
  selectedAllyId: MercId | null;
  badge: ShotBadge | null;
  textScale: number;
}

export function clientToLogical(clientX: number, clientY: number, bounds: Readonly<ScreenBounds>): ScreenPoint {
  return {
    x: ((clientX - bounds.left) * VIEW_WIDTH) / bounds.width,
    y: ((clientY - bounds.top) * VIEW_HEIGHT) / bounds.height,
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function clampCameraCenter(center: Readonly<ScreenPoint>, mapSize: number = MAP_SIZE): ScreenPoint {
  const reachX = mapSize * HALF_TILE_W + WORLD_MARGIN.side - VIEW_WIDTH / 2;
  const top = -HALF_TILE_H - WORLD_MARGIN.top + VIEW_HEIGHT / 2;
  const bottom = (mapSize * 2 - 1) * HALF_TILE_H + WORLD_MARGIN.bottom - VIEW_HEIGHT / 2;
  return { x: clamp(center.x, -reachX, reachX), y: clamp(center.y, top, bottom) };
}

export function getCameraOrigin(center: Readonly<ScreenPoint>): ScreenPoint {
  return { x: Math.round(VIEW_WIDTH / 2 - center.x), y: Math.round(VIEW_HEIGHT / 2 - center.y) };
}

export function getUnitPose(unit: Readonly<BattleUnit>, motion: UnitMotion | undefined, now: number): UnitPose {
  if (motion?.kind === 'walk') {
    const elapsedMs = Math.max(0, now - motion.startedAt);
    const lastLeg = motion.route.length - 2;
    const progress = clamp(elapsedMs / motion.stepMs, 0, lastLeg + 1);
    const leg = Math.min(Math.floor(progress), lastLeg);
    const from = motion.route[leg] ?? unit;
    const to = motion.route[leg + 1] ?? unit;
    return {
      x: from.x + (to.x - from.x) * (progress - leg),
      y: from.y + (to.y - from.y) * (progress - leg),
      facing: getFacingDirection(from, to) ?? unit.facing,
      animation: 'walk',
      elapsedMs,
    };
  }
  if (motion) {
    return {
      x: unit.x,
      y: unit.y,
      facing: motion.facing,
      animation: motion.animation,
      elapsedMs: now - motion.startedAt,
    };
  }
  const restingAnimation = unit.stance === 'crouch' ? 'crouch' : 'idle';
  return {
    x: unit.x,
    y: unit.y,
    facing: unit.facing,
    animation: unit.soaked ? 'soaked' : restingAnimation,
    elapsedMs: unit.soaked ? Number.POSITIVE_INFINITY : now,
  };
}

export function getMuzzlePoint(unit: Readonly<GridPoint>, facing: Direction): ScreenPoint {
  const foot = gridToScreen(unit.x, unit.y);
  const offset = MUZZLE_OFFSETS[facing];
  return { x: foot.x + offset.x, y: foot.y + offset.y };
}

export function pickUnitAt(
  state: BattleState,
  point: Readonly<ScreenPoint>,
  origin: Readonly<ScreenPoint>,
): Readonly<BattleUnit> | null {
  const touched = state.units.filter((unit) => {
    const foot = gridToScreen(unit.x, unit.y, origin);
    return (
      !unit.soaked &&
      Math.abs(point.x - foot.x) <= UNIT_BODY.halfWidth &&
      point.y >= foot.y - UNIT_BODY.height &&
      point.y <= foot.y + UNIT_BODY.below
    );
  });
  const tile = screenToGrid(point.x, point.y, origin);
  const standing = state.units.find((unit) => !unit.soaked && unit.x === tile.x && unit.y === tile.y);
  return touched.sort((first, second) => depthKey(second.x, second.y) - depthKey(first.x, first.y))[0] ?? standing ?? null;
}

function drawSlot(
  context: CanvasRenderingContext2D,
  assets: RendererAssets,
  slotId: string,
  point: Readonly<ScreenPoint>,
  options: { animation?: string; elapsedMs?: number; fps?: number; mode?: 'loop' | 'clamp'; flipX?: boolean } = {},
): void {
  const sprite = getSprite(assets.manifest, slotId);
  const image = assets.images.get(slotId);
  if (!image) {
    throw new Error(`Sprite image ${slotId} is not loaded.`);
  }
  const animation = options.animation ?? 'default';
  const { frames } = getAnimationTrack(sprite, animation);
  drawSpriteFrame(context, image, sprite, {
    animation,
    frameIndex: frameIndexAtTime(options.elapsedMs ?? 0, options.fps ?? 1, frames, options.mode ?? 'loop'),
    x: point.x,
    y: point.y,
    flipX: options.flipX ?? false,
  });
}

function drawPoolEdges(
  context: CanvasRenderingContext2D,
  state: BattleState,
  origin: Readonly<ScreenPoint>,
): void {
  const last = state.map.size - 1;
  const drawEdge = (tile: GridPoint, side: 'left' | 'right'): void => {
    const center = gridToScreen(tile.x, tile.y, origin);
    context.fillStyle = state.map.tiles[tile.y]?.[tile.x] === 'tile_deck' ? COLORS.deckEdge : COLORS.poolEdge;
    for (let step = 0; step < HALF_TILE_W; step += 2) {
      const x = side === 'left' ? center.x - HALF_TILE_W + step : center.x + HALF_TILE_W - step - 2;
      context.fillRect(x, center.y + step / 2, 2, POOL_EDGE_DEPTH);
    }
  };
  for (let index = 0; index <= last; index += 1) {
    drawEdge({ x: index, y: last }, 'left');
    drawEdge({ x: last, y: index }, 'right');
  }
}

function drawGround(context: CanvasRenderingContext2D, assets: RendererAssets, scene: BattleScene, origin: ScreenPoint): void {
  scene.state.map.tiles.forEach((row, y) => {
    row.forEach((slotId, x) => {
      drawSlot(context, assets, slotId, gridToScreen(x, y, origin), { elapsedMs: scene.now, fps: WATER_FPS });
    });
  });
}

function fillTile(context: CanvasRenderingContext2D, center: Readonly<ScreenPoint>, color: string): void {
  context.fillStyle = color;
  for (let row = -HALF_TILE_H; row < HALF_TILE_H; row += 1) {
    const span = Math.floor(HALF_TILE_W * (1 - Math.abs(row + 0.5) / HALF_TILE_H));
    context.fillRect(center.x - span, center.y + row, span * 2, 1);
  }
}

function outlineTile(
  context: CanvasRenderingContext2D,
  center: Readonly<ScreenPoint>,
  color: string,
  inset = 0,
): void {
  context.fillStyle = color;
  for (const pixel of isoDiamondOutlinePixels(HALF_TILE_W - inset * 2, HALF_TILE_H - inset)) {
    context.fillRect(center.x + pixel.x, center.y + pixel.y, 1, 1);
  }
}

function drawTileHints(context: CanvasRenderingContext2D, scene: BattleScene, origin: ScreenPoint): void {
  for (const tile of scene.reachable) {
    const center = gridToScreen(tile.x, tile.y, origin);
    fillTile(context, center, COLORS.reachable);
    outlineTile(context, center, COLORS.reachable, 1);
  }
  for (const target of scene.targets) {
    const center = gridToScreen(target.x, target.y, origin);
    if (target.canShoot) {
      fillTile(context, center, COLORS.targetFill);
    }
    outlineTile(context, center, target.canShoot ? COLORS.target : COLORS.targetBlocked);
  }
  if (scene.hoverTile) {
    const center = gridToScreen(scene.hoverTile.x, scene.hoverTile.y, origin);
    outlineTile(context, center, scene.path ? COLORS.reachableEdge : COLORS.hover);
  }
  for (const step of scene.path?.steps ?? []) {
    const center = gridToScreen(step.x, step.y, origin);
    context.fillStyle = COLORS.outline;
    context.fillRect(center.x - PREVIEW_PATH_DOT - 1, center.y - PREVIEW_PATH_DOT / 2 - 1, PREVIEW_PATH_DOT * 2 + 2, PREVIEW_PATH_DOT + 2);
    context.fillStyle = COLORS.path;
    context.fillRect(center.x - PREVIEW_PATH_DOT, center.y - PREVIEW_PATH_DOT / 2, PREVIEW_PATH_DOT * 2, PREVIEW_PATH_DOT);
  }
}

function drawSelectionBracket(context: CanvasRenderingContext2D, center: Readonly<ScreenPoint>, now: number): void {
  const blink = Math.floor(now / 250) % 2;
  const spread = 26 + blink * 2;
  const rise = spread / 2;
  context.fillStyle = blink === 0 ? COLORS.path : COLORS.hover;
  for (let step = 0; step < 8; step += 1) {
    const drop = Math.floor(step / 2);
    context.fillRect(center.x - spread + step, center.y - drop - 1, 2, 2);
    context.fillRect(center.x - spread + step, center.y + drop, 2, 2);
    context.fillRect(center.x + spread - step - 2, center.y - drop - 1, 2, 2);
    context.fillRect(center.x + spread - step - 2, center.y + drop, 2, 2);
    context.fillRect(center.x - step - 1, center.y - rise + drop, 2, 2);
    context.fillRect(center.x + step - 1, center.y - rise + drop, 2, 2);
    context.fillRect(center.x - step - 1, center.y + rise - drop - 2, 2, 2);
    context.fillRect(center.x + step - 1, center.y + rise - drop - 2, 2, 2);
  }
}

interface PosedUnit {
  unit: Readonly<BattleUnit>;
  pose: UnitPose;
  foot: ScreenPoint;
}

function poseUnits(scene: BattleScene, origin: ScreenPoint): PosedUnit[] {
  return scene.state.units.map((unit) => {
    const pose = getUnitPose(unit, scene.motions.get(unit.id), scene.now);
    const foot = gridToScreen(pose.x, pose.y, origin);
    return { unit, pose, foot: { x: Math.round(foot.x), y: Math.round(foot.y) } };
  });
}

function drawUnitMarkers(context: CanvasRenderingContext2D, scene: BattleScene, posedUnits: readonly PosedUnit[]): void {
  for (const { unit, foot } of posedUnits) {
    if (!unit.soaked) {
      for (const halfHeight of TEAM_RING_HALF_HEIGHTS) {
        drawIsoRing(context, foot.x, foot.y, unit.team, halfHeight * 2, halfHeight);
      }
    }
    if (unit.id === scene.selectedAllyId) {
      drawSelectionBracket(context, foot, scene.now);
    }
  }
}

function drawSortedSprites(
  context: CanvasRenderingContext2D,
  assets: RendererAssets,
  scene: BattleScene,
  posedUnits: readonly PosedUnit[],
  origin: ScreenPoint,
): void {
  const props = scene.state.map.props.map((prop): DepthSortable & { draw: () => void } => ({
    footY: depthKey(prop.x, prop.y),
    footX: prop.x - prop.y,
    draw: () => drawSlot(context, assets, prop.slotId, gridToScreen(prop.x, prop.y, origin)),
  }));
  const units = posedUnits.map(({ unit, pose, foot }): DepthSortable & { draw: () => void } => {
    const { slotId, flipX } = mercSpriteFor(unit.id, pose.facing);
    return {
      footY: depthKey(pose.x, pose.y),
      footX: pose.x - pose.y,
      layer: unit.soaked ? 1 : 2,
      draw: () =>
        drawSlot(context, assets, slotId, foot, {
          animation: pose.animation,
          elapsedMs: pose.elapsedMs,
          fps: ANIMATION_FPS[pose.animation],
          mode: playbackModeFor(pose.animation),
          flipX,
        }),
    };
  });
  for (const item of sortByDepth([...props, ...units])) {
    item.draw();
  }
}

function drawDrynessBars(context: CanvasRenderingContext2D, posedUnits: readonly PosedUnit[]): void {
  for (const { unit, foot } of posedUnits) {
    if (!unit.soaked) {
      const { maxDryness } = getMercProfile(unit.id);
      drawMiniBar(context, foot.x, foot.y - BAR_OFFSET_Y, unit.dryness / maxDryness, unit.team, 24);
    }
  }
}

function drawStream(
  context: CanvasRenderingContext2D,
  effect: Extract<BattleEffect, { kind: 'stream' }>,
  now: number,
  origin: ScreenPoint,
): void {
  const elapsed = now - effect.startedAt;
  const head = clamp(elapsed / effect.travelMs, 0, 1);
  const tail = clamp((elapsed - effect.durationMs + effect.travelMs) / effect.travelMs, 0, 1);
  const deltaX = effect.to.x - effect.from.x;
  const deltaY = effect.to.y - effect.from.y;
  const length = Math.max(1, Math.hypot(deltaX, deltaY));
  const ripple = Math.floor(now / 40);
  for (let travelled = Math.ceil(tail * length); travelled <= head * length; travelled += 2) {
    const progress = travelled / length;
    const lift = Math.sin(progress * Math.PI) * length * STREAM_ARC;
    const band = (((travelled >> 1) - ripple) % 6 + 6) % 6;
    const x = Math.round(origin.x + effect.from.x + deltaX * progress);
    const y = Math.round(origin.y + effect.from.y + deltaY * progress - lift);
    context.fillStyle = STREAM_COLORS[2];
    context.fillRect(x - 1, y - 1, 3, 4);
    context.fillStyle = band < 2 ? STREAM_COLORS[0] : STREAM_COLORS[1];
    context.fillRect(x - 1, y - 1, 3, 2);
    if (band === 0) {
      context.fillRect(x, y + 4 + (travelled % 3), 1, 1);
    }
  }
}

function drawEffects(context: CanvasRenderingContext2D, assets: RendererAssets, scene: BattleScene, origin: ScreenPoint): void {
  for (const effect of scene.effects) {
    const elapsed = scene.now - effect.startedAt;
    if (elapsed < 0 || elapsed >= effect.durationMs) {
      continue;
    }
    if (effect.kind === 'stream') {
      drawStream(context, effect, scene.now, origin);
      continue;
    }
    const point = { x: origin.x + effect.at.x, y: origin.y + effect.at.y };
    if (effect.kind === 'splash') {
      drawSlot(context, assets, 'fx_splash', point, { elapsedMs: elapsed, fps: SPLASH_FPS, mode: 'clamp' });
      continue;
    }
    const { width } = measurePixelText(effect.text, 2);
    const rise = TEXT_RISE * clamp((elapsed / effect.durationMs) * 1.5, 0, 1);
    drawPixelText(context, effect.text, clamp(point.x - width / 2, 4, VIEW_WIDTH - width - 4), Math.max(4, point.y - rise), {
      color: effect.color,
      outlineColor: COLORS.outline,
      scale: 2,
    });
  }
}

export function describeShotBadge(badge: Readonly<ShotBadge>): { headline: string; lines: string[] } {
  const { preview, maxRange } = badge;
  return {
    headline: preview.reason === null ? `${preview.hitChance}%` : BLOCK_LABELS[preview.reason],
    lines: [
      `COVER ${preview.cover.toUpperCase()}`,
      `RANGE ${preview.distance}/${maxRange} ${preview.inRange ? 'OK' : 'FAR'}`,
      `SIGHT ${preview.hasLos ? 'CLEAR' : 'BLOCKED'}`,
      `DMG ${preview.damage} - ${preview.apCost} AP`,
    ],
  };
}

function drawShotBadge(context: CanvasRenderingContext2D, badge: ShotBadge, origin: ScreenPoint, scale: number): void {
  const { headline, lines } = describeShotBadge(badge);
  const headlineScale = badge.preview.canShoot ? scale + 1 : scale;
  const headlineSize = measurePixelText(headline, headlineScale);
  const lineHeight = 10 * scale;
  const padding = 4 * scale;
  const width = Math.max(headlineSize.width, ...lines.map((line) => measurePixelText(line, scale).width)) + padding * 2;
  const height = headlineSize.height + 4 * scale + lines.length * lineHeight - 3 * scale + padding * 2;
  const foot = gridToScreen(badge.x, badge.y, origin);
  const fitsRight = foot.x + 24 + width <= VIEW_WIDTH - 4;
  const left = Math.round(fitsRight ? foot.x + 24 : foot.x - 24 - width);
  const top = Math.round(clamp(foot.y - 24 - height / 2, 4, VIEW_HEIGHT - height - 4));
  context.fillStyle = COLORS.outline;
  context.fillRect(left - 2, top - 2, width + 4, height + 4);
  context.fillStyle = badge.preview.canShoot ? COLORS.target : COLORS.panelEdge;
  context.fillRect(left - 1, top - 1, width + 2, height + 2);
  context.fillStyle = COLORS.panel;
  context.fillRect(left, top, width, height);
  drawPixelText(context, headline, left + padding, top + padding, { color: COLORS.amber, scale: headlineScale });
  lines.forEach((line, index) => {
    drawPixelText(context, line, left + padding, top + padding + headlineSize.height + 4 * scale + index * lineHeight, {
      color: COLORS.text,
      scale,
    });
  });
}

function drawMoveCost(context: CanvasRenderingContext2D, path: GridPath, origin: ScreenPoint, scale: number): void {
  const destination = path.steps.at(-1);
  if (!destination) {
    return;
  }
  const label = `${path.apCost} AP`;
  const { width, height } = measurePixelText(label, scale);
  const center = gridToScreen(destination.x, destination.y, origin);
  drawPixelText(context, label, center.x - width / 2, center.y - height - 6, {
    color: COLORS.path,
    outlineColor: COLORS.outline,
    scale,
  });
}

export function renderBattle(context: CanvasRenderingContext2D, assets: RendererAssets, scene: BattleScene): void {
  const origin = getCameraOrigin(scene.cameraCenter);
  const posedUnits = poseUnits(scene, origin);
  preparePixelContext(context);
  context.fillStyle = COLORS.void;
  context.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  drawPoolEdges(context, scene.state, origin);
  drawGround(context, assets, scene, origin);
  drawTileHints(context, scene, origin);
  drawUnitMarkers(context, scene, posedUnits);
  drawSortedSprites(context, assets, scene, posedUnits, origin);
  drawDrynessBars(context, posedUnits);
  drawEffects(context, assets, scene, origin);
  if (scene.path) {
    drawMoveCost(context, scene.path, origin, scene.textScale);
  }
  if (scene.badge) {
    drawShotBadge(context, scene.badge, origin, scene.textScale);
  }
}
