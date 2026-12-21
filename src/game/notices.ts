import type { ShotBlockReason, ShotPreview } from './combat';
import type { GridPoint } from './iso';
import { getPropAt, isInBounds } from './mapData';
import { findPath } from './pathfinding';
import { getActiveUnit, type BattleState } from './state';

export const NO_TARGET_NOTICE = 'NO TARGET!';

export function describeApShortage(apCost: number): string {
  return `NEED ${apCost} AP!`;
}

export function describeShotDenial(reason: ShotBlockReason, { apCost }: Pick<ShotPreview, 'apCost'>): string {
  switch (reason) {
    case 'out_of_range':
      return 'OUT OF RANGE!';
    case 'no_line_of_sight':
      return 'NO LINE OF SIGHT!';
    case 'insufficient_ap':
      return describeApShortage(apCost);
    case 'same_team':
      return 'FRIENDLY!';
    case 'attacker_soaked':
    case 'target_soaked':
      return 'ALREADY SOAKED!';
  }
}

export function describeMoveDenial(state: BattleState, tile: Readonly<GridPoint> | null): string {
  const active = getActiveUnit(state);
  if (!tile || !isInBounds(state.map, tile.x, tile.y)) {
    return 'OUT OF BOUNDS!';
  }
  if (tile.x === active.x && tile.y === active.y) {
    return 'ALREADY HERE!';
  }
  if (getPropAt(state.map, tile.x, tile.y)) {
    return 'BLOCKED!';
  }
  const path = findPath(state.map, active, tile, state.units);
  return path ? describeApShortage(path.apCost) : 'NO PATH!';
}
