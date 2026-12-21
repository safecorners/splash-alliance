import type { CoverLevel, MercId } from '../assets/manifest';
import type { Direction } from '../assets/spriteRenderer';
import type { GridPoint } from './iso';
import { getPropAt, isTileBlocked, type TacticalMap } from './mapData';
import { getMercProfile } from './roster';

export type Team = 'ally' | 'rival';
export type Stance = 'stand' | 'crouch';
export type CoverState = 'none' | CoverLevel;
export type Rng = () => number;

export interface Combatant extends GridPoint {
  id: MercId;
  team: Team;
  stance: Stance;
  ap: number;
  dryness: number;
  soaked: boolean;
}

export type ShotBlockReason =
  | 'attacker_soaked'
  | 'target_soaked'
  | 'same_team'
  | 'out_of_range'
  | 'no_line_of_sight'
  | 'insufficient_ap';

export interface ShotPreview {
  canShoot: boolean;
  reason: ShotBlockReason | null;
  hitChance: number;
  cover: CoverState;
  distance: number;
  apCost: number;
  damage: number;
  inRange: boolean;
  hasLos: boolean;
}

export interface ShotResolution {
  hit: boolean;
  damageDealt: number;
  remainingDryness: number;
  targetSoaked: boolean;
}

export interface DirectionalWatcher extends GridPoint {
  id: MercId;
  facing: Direction;
}

export const FACING_VECTORS: Readonly<Record<Direction, Readonly<GridPoint>>> = {
  SE: { x: 1, y: 0 },
  SW: { x: 0, y: 1 },
  NW: { x: -1, y: 0 },
  NE: { x: 0, y: -1 },
};
export const MIN_HIT_CHANCE = 15;
export const MAX_HIT_CHANCE = 95;
export const RANGE_PENALTY_PER_TILE = 10;
export const CROUCH_ATTACK_BONUS = 10;
export const CROUCH_DEFENSE_PENALTY = 15;
export const CROUCH_INTERRUPT_BONUS = 2;
export const COVER_PENALTIES: Readonly<Record<CoverState, number>> = { none: 0, half: 25, full: 45 };

export function getGridDistance(from: Readonly<GridPoint>, to: Readonly<GridPoint>): number {
  return Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
}

function isAdjacent(first: Readonly<GridPoint>, second: Readonly<GridPoint>): boolean {
  return Math.max(Math.abs(first.x - second.x), Math.abs(first.y - second.y)) === 1;
}

function traceRayCrossings(from: Readonly<GridPoint>, to: Readonly<GridPoint>): GridPoint[][] {
  const spanX = Math.abs(to.x - from.x);
  const spanY = Math.abs(to.y - from.y);
  const signX = Math.sign(to.x - from.x);
  const signY = Math.sign(to.y - from.y);
  const crossings: GridPoint[][] = [];
  let stepsX = 0;
  let stepsY = 0;
  while (stepsX < spanX || stepsY < spanY) {
    const cell = { x: from.x + stepsX * signX, y: from.y + stepsY * signY };
    const balance = (1 + 2 * stepsX) * spanY - (1 + 2 * stepsY) * spanX;
    if (balance === 0) {
      crossings.push([
        { x: cell.x + signX, y: cell.y },
        { x: cell.x, y: cell.y + signY },
      ]);
    }
    if (balance <= 0) {
      stepsX += 1;
    }
    if (balance >= 0) {
      stepsY += 1;
    }
    if (stepsX < spanX || stepsY < spanY) {
      crossings.push([{ x: from.x + stepsX * signX, y: from.y + stepsY * signY }]);
    }
  }
  return crossings;
}

function getCoverAt(map: TacticalMap, point: Readonly<GridPoint>): CoverState {
  return getPropAt(map, point.x, point.y)?.cover ?? 'none';
}

function getCrossingCover(map: TacticalMap, crossing: readonly GridPoint[]): CoverState {
  const levels = crossing.map((cell) => getCoverAt(map, cell));
  if (levels.includes('none')) {
    return 'none';
  }
  return levels.includes('half') ? 'half' : 'full';
}

export function hasLineOfSight(map: TacticalMap, from: Readonly<GridPoint>, to: Readonly<GridPoint>): boolean {
  return traceRayCrossings(from, to).every(
    (crossing) =>
      getCrossingCover(map, crossing) !== 'full' ||
      crossing.some((cell) => isAdjacent(cell, from) || isAdjacent(cell, to)),
  );
}

function getFacingNeighbors(attacker: Readonly<GridPoint>, target: Readonly<GridPoint>): GridPoint[] {
  const deltaX = attacker.x - target.x;
  const deltaY = attacker.y - target.y;
  const neighbors: GridPoint[] = [];
  if (deltaX !== 0 && Math.abs(deltaX) >= Math.abs(deltaY)) {
    neighbors.push({ x: target.x + Math.sign(deltaX), y: target.y });
  }
  if (deltaY !== 0 && Math.abs(deltaY) >= Math.abs(deltaX)) {
    neighbors.push({ x: target.x, y: target.y + Math.sign(deltaY) });
  }
  return neighbors;
}

export function getDirectionalCover(
  map: TacticalMap,
  attacker: Readonly<GridPoint>,
  target: Readonly<GridPoint>,
): CoverState {
  const rayLevels = traceRayCrossings(attacker, target)
    .filter((crossing) => crossing.some((cell) => isAdjacent(cell, target)))
    .map((crossing) => getCrossingCover(map, crossing));
  const levels = [...rayLevels, ...getFacingNeighbors(attacker, target).map((cell) => getCoverAt(map, cell))];
  if (levels.includes('full')) {
    return 'full';
  }
  return levels.includes('half') ? 'half' : 'none';
}

function findBlockReason(
  attacker: Readonly<Combatant>,
  target: Readonly<Combatant>,
  shot: Pick<ShotPreview, 'inRange' | 'hasLos' | 'apCost'>,
): ShotBlockReason | null {
  if (attacker.soaked) {
    return 'attacker_soaked';
  }
  if (attacker.team === target.team) {
    return 'same_team';
  }
  if (target.soaked) {
    return 'target_soaked';
  }
  if (!shot.inRange) {
    return 'out_of_range';
  }
  if (!shot.hasLos) {
    return 'no_line_of_sight';
  }
  return attacker.ap < shot.apCost ? 'insufficient_ap' : null;
}

export function isInForwardArc(
  watcher: Readonly<GridPoint & { facing: Direction }>,
  target: Readonly<GridPoint>,
): boolean {
  const forward = FACING_VECTORS[watcher.facing];
  return (target.x - watcher.x) * forward.x + (target.y - watcher.y) * forward.y >= 0;
}

export function getWatchZoneTiles(
  map: TacticalMap,
  watcher: Readonly<DirectionalWatcher>,
  facingOverride: Direction = watcher.facing,
): GridPoint[] {
  const { maxRange } = getMercProfile(watcher.id);
  const facingWatcher = { x: watcher.x, y: watcher.y, facing: facingOverride };
  return map.tiles
    .flatMap((row, y) => row.map((_, x): GridPoint => ({ x, y })))
    .filter(
      (tile) =>
        getGridDistance(watcher, tile) <= maxRange &&
        isInForwardArc(facingWatcher, tile) &&
        !isTileBlocked(map, tile.x, tile.y) &&
        hasLineOfSight(map, watcher, tile),
    );
}

export function canHoldInterrupt(unit: Readonly<Combatant>): boolean {
  return !unit.soaked && unit.ap >= getMercProfile(unit.id).shootAp;
}

export function getInterruptPriority(unit: Readonly<Combatant>): number {
  return unit.ap + (unit.stance === 'crouch' ? CROUCH_INTERRUPT_BONUS : 0);
}

export function calculateHitChance(
  attacker: Readonly<Combatant>,
  target: Readonly<Combatant>,
  cover: CoverState,
): number {
  const { baseAcc, optimalRange } = getMercProfile(attacker.id);
  const rangePenalty = Math.max(0, getGridDistance(attacker, target) - optimalRange) * RANGE_PENALTY_PER_TILE;
  const attackBonus = attacker.stance === 'crouch' ? CROUCH_ATTACK_BONUS : 0;
  const defensePenalty = target.stance === 'crouch' ? CROUCH_DEFENSE_PENALTY : 0;
  const rawChance = baseAcc - rangePenalty - COVER_PENALTIES[cover] + attackBonus - defensePenalty;
  return Math.min(MAX_HIT_CHANCE, Math.max(MIN_HIT_CHANCE, rawChance));
}

export function calculateShotPreview(
  map: TacticalMap,
  attacker: Readonly<Combatant>,
  target: Readonly<Combatant>,
): ShotPreview {
  const { maxRange, shootAp, damage } = getMercProfile(attacker.id);
  const distance = getGridDistance(attacker, target);
  const cover = getDirectionalCover(map, attacker, target);
  const inRange = distance <= maxRange;
  const hasLos = hasLineOfSight(map, attacker, target);
  const reason = findBlockReason(attacker, target, { inRange, hasLos, apCost: shootAp });
  const canShoot = reason === null;
  return {
    canShoot,
    reason,
    hitChance: canShoot ? calculateHitChance(attacker, target, cover) : 0,
    cover,
    distance,
    apCost: shootAp,
    damage,
    inRange,
    hasLos,
  };
}

export function resolveShot(
  preview: Readonly<ShotPreview>,
  target: Readonly<Combatant>,
  rng: Rng = Math.random,
): ShotResolution {
  const hit = preview.canShoot && rng() * 100 < preview.hitChance;
  const damageDealt = hit ? Math.min(preview.damage, target.dryness) : 0;
  const remainingDryness = target.dryness - damageDealt;
  return { hit, damageDealt, remainingDryness, targetSoaked: remainingDryness === 0 };
}
