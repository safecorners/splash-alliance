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
import { FACING_VECTORS, type ShotBlockReason, type ShotPreview, type Team } from './combat';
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
import { getMoveCost, getTileAt, type TacticalMap } from './mapData';
import type { GridPath, ReachableTile } from './pathfinding';
import { getMercProfile } from './roster';
import { getActiveUnit, getUnit, isOnInterruptWatch, type BattleState, type BattleUnit } from './state';

export const VIEW_WIDTH = 640;
export const VIEW_HEIGHT = 360;

const HALF_TILE_W = TILE_W / 2;
const HALF_TILE_H = TILE_H / 2;
const WORLD_MARGIN = { side: 16, top: 84, bottom: 28 } as const;
const POOL_EDGE_DEPTH = 10;
const PREVIEW_PATH_DOT = 4;
const CHEST_OFFSET_Y = -24;
const RETICLE_FRAME = { halfWidth: 18, height: 54, below: 8, arm: 8 } as const;
const RETICLE_FLASH_SPREAD = 16;
const FIRE_LINE = { step: 2, dash: 8, gap: 6, marchMs: 45 } as const;
const WATER_FPS = 3;
const SPLASH_FPS = 12;
const STREAM_ARC = 0.08;
const TEXT_RISE = 22;
const TEAM_RING_HALF_HEIGHTS = [9, 10, 11] as const;
const BAR_OFFSET_Y = 52;
const WATCH_TAG_GAP = 4;
const WATCH_PIP_GAP = 3;
const FACING_ARROW = { start: 0.45, neck: 0.8, tip: 1.2, shaft: 0.04, head: 0.24, step: 0.02, label: 1.6 } as const;
const TUTORIAL_MARKER = { pulseMs: 180, unitLift: 70, tileLift: 20, arrowRows: 5 } as const;
const UNIT_BODY = { halfWidth: 12, height: 44, below: 5 } as const;
const COLORS = {
  void: '#0b2a33',
  deckEdge: '#5c3a22',
  poolEdge: '#1d5c68',
  reachable: 'rgba(120, 255, 190, 0.26)',
  reachableEdge: '#7dffc0',
  hover: '#ffffff',
  path: '#fff27a',
  waterPath: '#5cecff',
  lineBlocked: '#e0525c',
  target: '#ff4d5e',
  targetFill: 'rgba(255, 59, 78, 0.32)',
  targetBlocked: '#8a9aa0',
  turnZone: 'rgba(0, 128, 190, 0.45)',
  turnZoneEdge: 'rgba(190, 250, 255, 0.7)',
  rivalZone: 'rgba(255, 70, 50, 0.4)',
  rivalZoneEdge: 'rgba(255, 176, 77, 0.55)',
  objectiveBright: 'rgba(255, 192, 77, 0.6)',
  objectiveDim: 'rgba(255, 192, 77, 0.35)',
  outline: '#081418',
  panel: '#10191e',
  panelEdge: '#8fa3ab',
  text: '#e9f4f2',
  amber: '#ffc04d',
  cyan: '#5cecff',
} as const;
const WATCH_TAG_COLORS: Readonly<Record<Team, string>> = { ally: COLORS.cyan, rival: COLORS.amber };
const FACING_PIP_ROWS = ['X....', '.X..X', '..X.X', '...XX', '.XXXX'] as const;
const FACING_PIP_SIZE = FACING_PIP_ROWS.length;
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

export type InteractionMode = 'move' | 'shoot' | 'turn';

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
  | { kind: 'reticle'; at: ScreenPoint; blocked: boolean; startedAt: number; durationMs: number }
  | {
      kind: 'text';
      at: ScreenPoint;
      text: string;
      color: string;
      startedAt: number;
      durationMs: number;
      notice?: boolean;
    };

export interface TargetMark extends GridPoint {
  canShoot: boolean;
}

export interface PathStep extends GridPoint {
  apCost: number;
  water: boolean;
}

export interface FireLine {
  from: ScreenPoint;
  to: ScreenPoint;
}

export interface ShotBadge extends GridPoint {
  preview: ShotPreview;
  maxRange: number;
}

export interface TutorialMarker extends GridPoint {
  label?: string;
}

export interface TurnPreview extends GridPoint {
  facing: Direction;
  zone: readonly GridPoint[];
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
  turnPreview: TurnPreview | null;
  rivalWatchZone: readonly GridPoint[];
  tutorialMarker?: TutorialMarker | null;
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

export function getChestPoint(unit: Readonly<GridPoint>): ScreenPoint {
  const foot = gridToScreen(unit.x, unit.y);
  return { x: foot.x, y: foot.y + CHEST_OFFSET_Y };
}

export function getFireLine(attacker: Readonly<BattleUnit>, target: Readonly<GridPoint>): FireLine {
  const facing = getFacingDirection(attacker, target) ?? attacker.facing;
  return { from: getMuzzlePoint(attacker, facing), to: getChestPoint(target) };
}

export function describePathSteps(map: TacticalMap, path: Readonly<GridPath>): PathStep[] {
  return path.steps.map(({ x, y }) => ({
    x,
    y,
    apCost: getMoveCost(map, x, y),
    water: getTileAt(map, x, y) === 'tile_water',
  }));
}

export function describeMoveCost(apCost: number, availableAp: number): string {
  return `${apCost} AP / ${availableAp - apCost} LEFT`;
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

function drawWatchZone(
  context: CanvasRenderingContext2D,
  tiles: readonly GridPoint[],
  colors: { fill: string; edge: string },
  origin: ScreenPoint,
): void {
  for (const tile of tiles) {
    const center = gridToScreen(tile.x, tile.y, origin);
    fillTile(context, center, colors.fill);
    outlineTile(context, center, colors.edge, 1);
  }
}

function drawTileHints(context: CanvasRenderingContext2D, scene: BattleScene, origin: ScreenPoint): void {
  for (const tile of scene.reachable) {
    const center = gridToScreen(tile.x, tile.y, origin);
    fillTile(context, center, COLORS.reachable);
    outlineTile(context, center, COLORS.reachable, 1);
  }
  drawWatchZone(context, scene.rivalWatchZone, { fill: COLORS.rivalZone, edge: COLORS.rivalZoneEdge }, origin);
  drawWatchZone(context, scene.turnPreview?.zone ?? [], { fill: COLORS.turnZone, edge: COLORS.turnZoneEdge }, origin);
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
}

function drawPathSteps(context: CanvasRenderingContext2D, map: TacticalMap, path: GridPath, origin: ScreenPoint): void {
  for (const step of describePathSteps(map, path)) {
    const center = gridToScreen(step.x, step.y, origin);
    context.fillStyle = COLORS.outline;
    context.fillRect(center.x - PREVIEW_PATH_DOT - 1, center.y - PREVIEW_PATH_DOT / 2 - 1, PREVIEW_PATH_DOT * 2 + 2, PREVIEW_PATH_DOT + 2);
    context.fillStyle = step.water ? COLORS.waterPath : COLORS.path;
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

export function getWatchTag(state: BattleState, unitId: MercId): { label: string; color: string } | null {
  const unit = getUnit(state, unitId);
  return unit && isOnInterruptWatch(state, unitId) ? { label: 'WATCH', color: WATCH_TAG_COLORS[unit.team] } : null;
}

export function getFacingPipPixels(facing: Direction): GridPoint[] {
  const last = FACING_PIP_SIZE - 1;
  const pointsLeft = facing === 'SW' || facing === 'NW';
  const pointsUp = facing === 'NE' || facing === 'NW';
  return FACING_PIP_ROWS.flatMap((row, y) =>
    Array.from(row).flatMap((pixel, x) =>
      pixel === 'X' ? [{ x: pointsLeft ? last - x : x, y: pointsUp ? last - y : y }] : [],
    ),
  );
}

function drawFacingArrow(
  context: CanvasRenderingContext2D,
  preview: Readonly<TurnPreview>,
  origin: ScreenPoint,
  scale: number,
): void {
  const { start, neck, tip, shaft, head, step, label } = FACING_ARROW;
  const forward = FACING_VECTORS[preview.facing];
  const dots: ScreenPoint[] = [];
  for (let distance = start; distance <= tip; distance += step) {
    const halfWidth = distance < neck ? shaft : (head * (tip - distance)) / (tip - neck);
    for (let side = -halfWidth; side <= halfWidth; side += step) {
      const point = gridToScreen(
        preview.x + forward.x * distance - forward.y * side,
        preview.y + forward.y * distance + forward.x * side,
        origin,
      );
      dots.push({ x: Math.round(point.x), y: Math.round(point.y) });
    }
  }
  context.fillStyle = COLORS.outline;
  dots.forEach(({ x, y }) => context.fillRect(x - 2, y - 2, 5, 5));
  context.fillStyle = COLORS.path;
  dots.forEach(({ x, y }) => context.fillRect(x - 1, y - 1, 2, 2));
  const { width, height } = measurePixelText(preview.facing, scale);
  const anchor = gridToScreen(preview.x + forward.x * label, preview.y + forward.y * label, origin);
  drawPixelText(context, preview.facing, anchor.x - width / 2, anchor.y - height / 2, {
    color: COLORS.cyan,
    outlineColor: COLORS.outline,
    scale,
  });
}

function drawWatchTags(context: CanvasRenderingContext2D, scene: BattleScene, posedUnits: readonly PosedUnit[]): void {
  for (const { unit, pose, foot } of posedUnits) {
    const tag = getWatchTag(scene.state, unit.id);
    if (tag) {
      const text = measurePixelText(tag.label, scene.textScale);
      const { height } = text;
      const pipOffset = text.width + WATCH_PIP_GAP * scene.textScale;
      const width = pipOffset + FACING_PIP_SIZE * scene.textScale;
      const left = Math.round(foot.x - width / 2);
      const top = foot.y - BAR_OFFSET_Y - WATCH_TAG_GAP - height;
      context.fillStyle = COLORS.outline;
      context.fillRect(left - 2, top - 2, width + 4, height + 4);
      drawPixelText(context, tag.label, left, top, { color: tag.color, scale: scene.textScale });
      for (const pixel of getFacingPipPixels(pose.facing)) {
        context.fillRect(
          left + pipOffset + pixel.x * scene.textScale,
          top + (pixel.y + 1) * scene.textScale,
          scene.textScale,
          scene.textScale,
        );
      }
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

function drawReticleCorners(
  context: CanvasRenderingContext2D,
  foot: Readonly<ScreenPoint>,
  spread: number,
  color: string,
): void {
  const { halfWidth, height, below, arm } = RETICLE_FRAME;
  const left = Math.round(foot.x - halfWidth - spread);
  const right = Math.round(foot.x + halfWidth + spread);
  const top = Math.round(foot.y - height - spread);
  const bottom = Math.round(foot.y + below + spread);
  for (const [padding, fill] of [
    [1, COLORS.outline],
    [0, color],
  ] as const) {
    context.fillStyle = fill;
    for (const x of [left, right - arm]) {
      context.fillRect(x - padding, top - padding, arm + padding * 2, 2 + padding * 2);
      context.fillRect(x - padding, bottom - 2 - padding, arm + padding * 2, 2 + padding * 2);
    }
    for (const x of [left, right - 2]) {
      context.fillRect(x - padding, top - padding, 2 + padding * 2, arm + padding * 2);
      context.fillRect(x - padding, bottom - arm - padding, 2 + padding * 2, arm + padding * 2);
    }
  }
}

function drawBlockedMark(context: CanvasRenderingContext2D, center: Readonly<ScreenPoint>, reach: number): void {
  const x = Math.round(center.x);
  const y = Math.round(center.y);
  for (const [padding, fill] of [
    [1, COLORS.outline],
    [0, COLORS.target],
  ] as const) {
    context.fillStyle = fill;
    for (let step = -reach; step <= reach; step += 1) {
      context.fillRect(x + step - 1 - padding, y + step - 1 - padding, 3 + padding * 2, 2 + padding * 2);
      context.fillRect(x + step - 1 - padding, y - step - 1 - padding, 3 + padding * 2, 2 + padding * 2);
    }
  }
}

function drawFireLine(context: CanvasRenderingContext2D, scene: BattleScene, badge: ShotBadge, origin: ScreenPoint): void {
  const { from, to } = getFireLine(getActiveUnit(scene.state), badge);
  const { canShoot } = badge.preview;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const cycle = FIRE_LINE.dash + FIRE_LINE.gap;
  const march = canShoot ? Math.floor(scene.now / FIRE_LINE.marchMs) : 0;
  const dots: (ScreenPoint & { color: string })[] = [];
  for (let travelled = 0; travelled < length; travelled += FIRE_LINE.step) {
    const phase = (((travelled - march) % cycle) + cycle) % cycle;
    if (phase < FIRE_LINE.dash) {
      const liveColor = phase < FIRE_LINE.dash / 2 ? COLORS.cyan : COLORS.amber;
      dots.push({
        x: Math.round(origin.x + from.x + ((to.x - from.x) * travelled) / length),
        y: Math.round(origin.y + from.y + ((to.y - from.y) * travelled) / length),
        color: canShoot ? liveColor : COLORS.lineBlocked,
      });
    }
  }
  context.fillStyle = COLORS.outline;
  dots.forEach(({ x, y }) => context.fillRect(x - 1, y - 1, 4, 4));
  for (const { x, y, color } of dots) {
    context.fillStyle = color;
    context.fillRect(x, y, 2, 2);
  }
  const foot = gridToScreen(badge.x, badge.y, origin);
  const breath = canShoot ? Math.floor(scene.now / 160) % 3 : 0;
  drawReticleCorners(context, foot, breath, canShoot ? COLORS.amber : COLORS.lineBlocked);
  if (!canShoot) {
    drawBlockedMark(context, { x: origin.x + (from.x + to.x) / 2, y: origin.y + (from.y + to.y) / 2 }, 5);
  }
}

function drawReticleFlash(
  context: CanvasRenderingContext2D,
  effect: Extract<BattleEffect, { kind: 'reticle' }>,
  elapsed: number,
  origin: ScreenPoint,
): void {
  const foot = { x: origin.x + effect.at.x, y: origin.y + effect.at.y };
  const spread = RETICLE_FLASH_SPREAD * (1 - clamp((elapsed / effect.durationMs) * 2, 0, 1));
  const bright = Math.floor(elapsed / 70) % 2 === 0;
  const flashColor = effect.blocked ? COLORS.target : COLORS.amber;
  outlineTile(context, foot, flashColor);
  drawReticleCorners(context, foot, spread, bright ? COLORS.hover : flashColor);
  if (effect.blocked) {
    drawBlockedMark(context, { x: foot.x, y: foot.y + CHEST_OFFSET_Y }, 8);
  }
}

function isFloatingText(effect: BattleEffect): effect is Extract<BattleEffect, { kind: 'text' }> {
  return effect.kind === 'text';
}

function drawFloatingTexts(context: CanvasRenderingContext2D, scene: BattleScene, origin: ScreenPoint): void {
  for (const effect of scene.effects.filter(isFloatingText)) {
    const elapsed = scene.now - effect.startedAt;
    if (elapsed < 0 || elapsed >= effect.durationMs) {
      continue;
    }
    const { width, height } = measurePixelText(effect.text, 2);
    const rise = TEXT_RISE * clamp((elapsed / effect.durationMs) * 1.5, 0, 1);
    const left = clamp(origin.x + effect.at.x - width / 2, 6, VIEW_WIDTH - width - 6);
    const top = Math.max(6, origin.y + effect.at.y - rise);
    if (effect.notice) {
      context.fillStyle = effect.color;
      context.fillRect(Math.round(left) - 5, Math.round(top) - 5, width + 10, height + 10);
      context.fillStyle = COLORS.panel;
      context.fillRect(Math.round(left) - 4, Math.round(top) - 4, width + 8, height + 8);
    }
    drawPixelText(context, effect.text, left, top, {
      color: effect.color,
      outlineColor: COLORS.outline,
      scale: 2,
    });
  }
}

function drawEffects(context: CanvasRenderingContext2D, assets: RendererAssets, scene: BattleScene, origin: ScreenPoint): void {
  for (const effect of scene.effects) {
    const elapsed = scene.now - effect.startedAt;
    if (effect.kind === 'text' || elapsed < 0 || elapsed >= effect.durationMs) {
      continue;
    }
    if (effect.kind === 'reticle') {
      drawReticleFlash(context, effect, elapsed, origin);
      continue;
    }
    if (effect.kind === 'stream') {
      drawStream(context, effect, scene.now, origin);
      continue;
    }
    const point = { x: origin.x + effect.at.x, y: origin.y + effect.at.y };
    drawSlot(context, assets, 'fx_splash', point, { elapsedMs: elapsed, fps: SPLASH_FPS, mode: 'clamp' });
  }
}

function isSameTile(first: Readonly<GridPoint>, second: Readonly<GridPoint>): boolean {
  return first.x === second.x && first.y === second.y;
}

function drawTutorialRing(
  context: CanvasRenderingContext2D,
  marker: Readonly<TutorialMarker>,
  now: number,
  origin: ScreenPoint,
): void {
  const center = gridToScreen(marker.x, marker.y, origin);
  const pulse = Math.floor(now / TUTORIAL_MARKER.pulseMs) % 4;
  const inset = pulse === 3 ? 1 : pulse;
  fillTile(context, center, pulse % 2 === 0 ? COLORS.objectiveBright : COLORS.objectiveDim);
  outlineTile(context, center, COLORS.outline, inset - 1);
  outlineTile(context, center, COLORS.amber, inset);
  outlineTile(context, center, COLORS.amber, inset + 1);
  outlineTile(context, center, COLORS.cyan, inset + 3);
}

function drawTutorialLabel(
  context: CanvasRenderingContext2D,
  marker: Readonly<TutorialMarker>,
  scene: BattleScene,
  origin: ScreenPoint,
): void {
  const { pulseMs, unitLift, tileLift, arrowRows } = TUTORIAL_MARKER;
  const destination = scene.path?.steps.at(-1);
  const covered = [destination, scene.badge].some((point) => point && isSameTile(point, marker));
  if (!marker.label || covered || scene.turnPreview) {
    return;
  }
  const center = gridToScreen(marker.x, marker.y, origin);
  const occupant = scene.state.units.find((unit) => !unit.soaked && isSameTile(unit, marker));
  const watchHeight = occupant && getWatchTag(scene.state, occupant.id) ? measurePixelText('WATCH', scene.textScale).height : 0;
  const bob = Math.floor(scene.now / (pulseMs * 2)) % 2;
  const tip = center.y - (occupant ? unitLift - 10 + watchHeight : tileLift) - bob * 2;
  const { width, height } = measurePixelText(marker.label, scene.textScale);
  const left = Math.round(clamp(center.x - width / 2, 8, VIEW_WIDTH - width - 8));
  const top = Math.max(8, tip - arrowRows - 6 - height);
  context.fillStyle = COLORS.outline;
  context.fillRect(left - 6, top - 5, width + 12, height + 10);
  context.fillStyle = COLORS.amber;
  context.fillRect(left - 5, top - 4, width + 10, height + 8);
  for (let row = 0; row < arrowRows; row += 1) {
    context.fillRect(center.x - arrowRows + row, top + height + 4 + row, (arrowRows - row) * 2, 1);
  }
  drawPixelText(context, marker.label, left, top, { color: COLORS.outline, scale: scene.textScale });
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

function drawMoveCost(
  context: CanvasRenderingContext2D,
  path: GridPath,
  availableAp: number,
  origin: ScreenPoint,
  scale: number,
): void {
  const destination = path.steps.at(-1);
  if (!destination) {
    return;
  }
  const label = describeMoveCost(path.apCost, availableAp);
  const { width, height } = measurePixelText(label, scale);
  const center = gridToScreen(destination.x, destination.y, origin);
  drawPixelText(context, label, clamp(center.x - width / 2, 4, VIEW_WIDTH - width - 4), center.y - height - 6, {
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
  if (scene.tutorialMarker) {
    drawTutorialRing(context, scene.tutorialMarker, scene.now, origin);
  }
  drawUnitMarkers(context, scene, posedUnits);
  drawSortedSprites(context, assets, scene, posedUnits, origin);
  drawDrynessBars(context, posedUnits);
  drawWatchTags(context, scene, posedUnits);
  if (scene.path) {
    drawPathSteps(context, scene.state.map, scene.path, origin);
  }
  if (scene.turnPreview) {
    drawFacingArrow(context, scene.turnPreview, origin, scene.textScale);
  }
  if (scene.badge) {
    drawFireLine(context, scene, scene.badge, origin);
  }
  if (scene.tutorialMarker) {
    drawTutorialLabel(context, scene.tutorialMarker, scene, origin);
  }
  drawEffects(context, assets, scene, origin);
  if (scene.path) {
    drawMoveCost(context, scene.path, getActiveUnit(scene.state).ap, origin, scene.textScale);
  }
  if (scene.badge) {
    drawShotBadge(context, scene.badge, origin, scene.textScale);
  }
  drawFloatingTexts(context, scene, origin);
}
