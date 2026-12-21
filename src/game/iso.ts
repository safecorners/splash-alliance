import type { Direction } from '../assets/spriteRenderer';

export const TILE_W = 64;
export const TILE_H = 32;
export const MAP_SIZE = 12;

const HALF_TILE_W = TILE_W / 2;
const HALF_TILE_H = TILE_H / 2;

export interface GridPoint {
  x: number;
  y: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface ScreenBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

const DEFAULT_ORIGIN: Readonly<ScreenPoint> = { x: 0, y: 0 };

export function gridToScreen(x: number, y: number, origin: Readonly<ScreenPoint> = DEFAULT_ORIGIN): ScreenPoint {
  return {
    x: origin.x + (x - y) * HALF_TILE_W,
    y: origin.y + (x + y) * HALF_TILE_H,
  };
}

export function screenToGrid(
  screenX: number,
  screenY: number,
  origin: Readonly<ScreenPoint> = DEFAULT_ORIGIN,
): GridPoint {
  const horizontal = (screenX - origin.x) / HALF_TILE_W;
  const vertical = (screenY - origin.y) / HALF_TILE_H;
  return {
    x: Math.floor((vertical + horizontal + 1) / 2),
    y: Math.floor((vertical - horizontal + 1) / 2),
  };
}

export function isInsideGrid(x: number, y: number, size: number = MAP_SIZE): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < size && y < size;
}

export function getTileScreenBounds(
  x: number,
  y: number,
  origin: Readonly<ScreenPoint> = DEFAULT_ORIGIN,
): ScreenBounds {
  const center = gridToScreen(x, y, origin);
  return { left: center.x - HALF_TILE_W, top: center.y - HALF_TILE_H, width: TILE_W, height: TILE_H };
}

export function isPointInTile(
  screenX: number,
  screenY: number,
  x: number,
  y: number,
  origin: Readonly<ScreenPoint> = DEFAULT_ORIGIN,
): boolean {
  const picked = screenToGrid(screenX, screenY, origin);
  return picked.x === x && picked.y === y;
}

export function depthKey(x: number, y: number): number {
  return x + y;
}

export function getFacingDirection(from: Readonly<GridPoint>, to: Readonly<GridPoint>): Direction | null {
  const deltaX = to.x - from.x;
  const deltaY = to.y - from.y;
  if (deltaX === 0 && deltaY === 0) {
    return null;
  }
  if (Math.abs(deltaX) >= Math.abs(deltaY)) {
    return deltaX > 0 ? 'SE' : 'NW';
  }
  return deltaY > 0 ? 'SW' : 'NE';
}
