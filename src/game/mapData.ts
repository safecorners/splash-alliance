import type { CoverLevel, PropSlotId, TileSlotId } from '../assets/manifest';
import type { Direction } from '../assets/spriteRenderer';
import { isInsideGrid, MAP_SIZE, type GridPoint } from './iso';

export interface MapProp extends GridPoint {
  slotId: PropSlotId;
  cover: CoverLevel;
}

export interface SpawnPoint extends GridPoint {
  facing: Direction;
}

export interface TacticalMap {
  size: number;
  tiles: TileSlotId[][];
  props: MapProp[];
  allySpawns: [SpawnPoint, SpawnPoint];
  rivalSpawns: [SpawnPoint, SpawnPoint];
}

export const TILE_MOVE_COSTS: Readonly<Record<TileSlotId, number>> = {
  tile_nonslip: 1,
  tile_deck: 1,
  tile_water: 2,
};

export const PROP_COVER_LEVELS: Readonly<Record<PropSlotId, CoverLevel>> = {
  prop_sunbed: 'half',
  prop_flamingo: 'half',
  prop_icebox: 'half',
  prop_umbrella: 'full',
  prop_lifeguard: 'full',
};

const TILE_SYMBOLS: Readonly<Record<string, TileSlotId>> = {
  D: 'tile_deck',
  N: 'tile_nonslip',
  W: 'tile_water',
};

const WATERPARK_ROWS = [
  'DDDDDDDDDDDD',
  'DDDDDDDDDDDD',
  'NNNNNNNNNNNN',
  'NNNNNNNNNNNN',
  'NNNNWWWWNNNN',
  'WWNNWWWWNNWW',
  'WWNNWWWWNNWW',
  'NNNNWWWWNNNN',
  'NNNNNNNNNNNN',
  'NNNNNNNNNNNN',
  'DDDDDDDDDDDD',
  'DDDDDDDDDDDD',
] as const;

const ALLY_SIDE_PROPS: readonly (GridPoint & { slotId: PropSlotId })[] = [
  { slotId: 'prop_umbrella', x: 2, y: 8 },
  { slotId: 'prop_sunbed', x: 5, y: 9 },
  { slotId: 'prop_lifeguard', x: 8, y: 8 },
  { slotId: 'prop_icebox', x: 3, y: 6 },
  { slotId: 'prop_flamingo', x: 5, y: 6 },
];

function mirrorPoint(point: Readonly<GridPoint>): GridPoint {
  return { x: MAP_SIZE - 1 - point.x, y: MAP_SIZE - 1 - point.y };
}

function parseTileRow(row: string): TileSlotId[] {
  return Array.from(row, (symbol) => {
    const tile = TILE_SYMBOLS[symbol];
    if (!tile) {
      throw new Error(`Unknown tile symbol ${symbol}.`);
    }
    return tile;
  });
}

export function createWaterparkMap(): TacticalMap {
  const allySpawns: [SpawnPoint, SpawnPoint] = [
    { x: 4, y: 10, facing: 'NE' },
    { x: 7, y: 10, facing: 'NE' },
  ];
  const rivalSpawns: [SpawnPoint, SpawnPoint] = [
    { ...mirrorPoint(allySpawns[0]), facing: 'SW' },
    { ...mirrorPoint(allySpawns[1]), facing: 'SW' },
  ];
  return {
    size: MAP_SIZE,
    tiles: WATERPARK_ROWS.map(parseTileRow),
    props: ALLY_SIDE_PROPS.flatMap((prop) => {
      const cover = PROP_COVER_LEVELS[prop.slotId];
      return [
        { ...prop, cover },
        { ...prop, ...mirrorPoint(prop), cover },
      ];
    }),
    allySpawns,
    rivalSpawns,
  };
}

export function isInBounds(map: TacticalMap, x: number, y: number): boolean {
  return isInsideGrid(x, y, map.size);
}

export function getTileAt(map: TacticalMap, x: number, y: number): TileSlotId | null {
  return map.tiles[y]?.[x] ?? null;
}

export function getPropAt(map: TacticalMap, x: number, y: number): MapProp | null {
  return map.props.find((prop) => prop.x === x && prop.y === y) ?? null;
}

export function isTileBlocked(map: TacticalMap, x: number, y: number): boolean {
  return !isInBounds(map, x, y) || getPropAt(map, x, y) !== null;
}

export function getMoveCost(map: TacticalMap, x: number, y: number): number {
  const tile = getTileAt(map, x, y);
  if (tile === null || isTileBlocked(map, x, y)) {
    return Number.POSITIVE_INFINITY;
  }
  return TILE_MOVE_COSTS[tile];
}
