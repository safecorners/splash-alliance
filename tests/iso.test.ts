import { describe, expect, it } from 'vitest';
import { PROP_SLOT_IDS, TILE_SLOT_IDS } from '../src/assets/manifest';
import {
  depthKey,
  getFacingDirection,
  getTileScreenBounds,
  gridToScreen,
  isInsideGrid,
  isPointInTile,
  MAP_SIZE,
  screenToGrid,
  TILE_H,
  TILE_W,
  type GridPoint,
} from '../src/game/iso';
import {
  createWaterparkMap,
  getMoveCost,
  getPropAt,
  getTileAt,
  isInBounds,
  isTileBlocked,
  type TacticalMap,
} from '../src/game/mapData';

const ALL_CELLS: GridPoint[] = Array.from({ length: MAP_SIZE * MAP_SIZE }, (_value, index) => ({
  x: index % MAP_SIZE,
  y: Math.floor(index / MAP_SIZE),
}));
const ORIGINS = [
  { x: 0, y: 0 },
  { x: 320, y: 24 },
  { x: -37, y: 113 },
];
const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function listDiamondInteriorOffsets(): GridPoint[] {
  const offsets: GridPoint[] = [];
  for (let y = -TILE_H / 2; y <= TILE_H / 2; y += 1) {
    for (let x = -TILE_W / 2; x <= TILE_W / 2; x += 1) {
      if (Math.abs(x) / (TILE_W / 2) + Math.abs(y) / (TILE_H / 2) < 1) {
        offsets.push({ x, y });
      }
    }
  }
  return offsets;
}

function canReach(
  map: TacticalMap,
  start: GridPoint,
  goal: GridPoint,
  isAllowed: (x: number, y: number) => boolean,
): boolean {
  const visited = new Set([`${start.x},${start.y}`]);
  const queue = [start];
  for (const cell of queue) {
    if (cell.x === goal.x && cell.y === goal.y) {
      return true;
    }
    for (const [stepX, stepY] of STEPS) {
      const next = { x: cell.x + stepX, y: cell.y + stepY };
      const key = `${next.x},${next.y}`;
      if (!visited.has(key) && !isTileBlocked(map, next.x, next.y) && isAllowed(next.x, next.y)) {
        visited.add(key);
        queue.push(next);
      }
    }
  }
  return false;
}

describe('2:1 아이소메트릭 투영', () => {
  it('타일 중심 좌표가 64×32 투영식을 따른다', () => {
    expect([TILE_W, TILE_H, MAP_SIZE]).toEqual([64, 32, 12]);
    expect(gridToScreen(0, 0)).toEqual({ x: 0, y: 0 });
    expect(gridToScreen(1, 0)).toEqual({ x: 32, y: 16 });
    expect(gridToScreen(0, 1)).toEqual({ x: -32, y: 16 });
    expect(gridToScreen(11, 11, { x: 320, y: 20 })).toEqual({ x: 320, y: 372 });
  });

  it.each(ORIGINS)('원점 $x,$y에서 144개 타일 중심과 마름모 내부 전 픽셀이 왕복 일치한다', (origin) => {
    const offsets = listDiamondInteriorOffsets();
    const mismatches = ALL_CELLS.flatMap((cell) => {
      const center = gridToScreen(cell.x, cell.y, origin);
      return offsets.filter((offset) => {
        const picked = screenToGrid(center.x + offset.x, center.y + offset.y, origin);
        return picked.x !== cell.x || picked.y !== cell.y;
      });
    });
    expect(ALL_CELLS).toHaveLength(144);
    expect(offsets).toContainEqual({ x: 0, y: 0 });
    expect(mismatches).toEqual([]);
  });

  it('마름모 경계 픽셀은 정확히 한 타일에만 속한다', () => {
    const center = gridToScreen(5, 5);
    for (const [offsetX, offsetY] of [[16, 8], [-16, 8], [16, -8], [-16, -8], [0, 16], [32, 0]] as const) {
      const owners = ALL_CELLS.filter((cell) =>
        isPointInTile(center.x + offsetX, center.y + offsetY, cell.x, cell.y),
      );
      expect(owners).toHaveLength(1);
    }
  });

  it('타일 사각 경계 안이라도 마름모 밖 모서리는 제외한다', () => {
    const bounds = getTileScreenBounds(3, 4);
    expect(bounds).toEqual({ left: -64, top: 96, width: 64, height: 32 });
    expect(isPointInTile(bounds.left + 32, bounds.top + 16, 3, 4)).toBe(true);
    expect(isPointInTile(bounds.left + 1, bounds.top + 1, 3, 4)).toBe(false);
    expect(isPointInTile(bounds.left + 63, bounds.top + 31, 3, 4)).toBe(false);
  });

  it('맵 밖 픽킹 좌표를 격자 밖으로 판정한다', () => {
    const above = screenToGrid(0, -TILE_H);
    expect(above).toEqual({ x: -1, y: -1 });
    expect(isInsideGrid(above.x, above.y)).toBe(false);
    expect(isInsideGrid(11, 11)).toBe(true);
    expect(isInsideGrid(12, 0)).toBe(false);
    expect(isInsideGrid(0.5, 0)).toBe(false);
  });

  it('깊이 키 순서가 화면 Y 순서와 일치한다', () => {
    const sorted = [...ALL_CELLS].sort((a, b) => depthKey(a.x, a.y) - depthKey(b.x, b.y));
    const screenYs = sorted.map((cell) => gridToScreen(cell.x, cell.y).y);
    expect(screenYs).toEqual([...screenYs].sort((a, b) => a - b));
    expect(depthKey(3, 4)).toBe(7);
  });

  it('격자 이동을 대각선 4방향으로 변환한다', () => {
    const from = { x: 5, y: 5 };
    expect(getFacingDirection(from, { x: 6, y: 5 })).toBe('SE');
    expect(getFacingDirection(from, { x: 4, y: 5 })).toBe('NW');
    expect(getFacingDirection(from, { x: 5, y: 6 })).toBe('SW');
    expect(getFacingDirection(from, { x: 5, y: 4 })).toBe('NE');
    expect(getFacingDirection(from, { x: 7, y: 1 })).toBe('NE');
    expect(getFacingDirection(from, { x: 1, y: 7 })).toBe('NW');
    expect(getFacingDirection(from, from)).toBeNull();
  });
});

describe('12×12 워터파크 전장', () => {
  const map = createWaterparkMap();
  const spawns = [...map.allySpawns, ...map.rivalSpawns];

  it('12×12 크기에 바닥 타일 3종을 모두 포함한다', () => {
    expect(map.size).toBe(12);
    expect(map.tiles).toHaveLength(12);
    expect(map.tiles.every((row) => row.length === 12)).toBe(true);
    expect(new Set(map.tiles.flat())).toEqual(new Set(TILE_SLOT_IDS));
  });

  it('겹치지 않는 엄폐물 8~10개가 종류별 엄폐 등급을 가진다', () => {
    const fullCoverSlots = ['prop_umbrella', 'prop_lifeguard'];
    expect(map.props.length).toBeGreaterThanOrEqual(8);
    expect(map.props.length).toBeLessThanOrEqual(10);
    expect(new Set(map.props.map((prop) => `${prop.x},${prop.y}`)).size).toBe(map.props.length);
    expect(new Set(map.props.map((prop) => prop.slotId))).toEqual(new Set(PROP_SLOT_IDS));
    for (const prop of map.props) {
      expect(isInBounds(map, prop.x, prop.y)).toBe(true);
      expect(prop.cover).toBe(fullCoverSlots.includes(prop.slotId) ? 'full' : 'half');
    }
  });

  it('막히지 않은 2vs2 스폰이 남서·북동 데크에 놓인다', () => {
    expect(map.allySpawns).toHaveLength(2);
    expect(map.rivalSpawns).toHaveLength(2);
    expect(new Set(spawns.map((spawn) => `${spawn.x},${spawn.y}`)).size).toBe(4);
    for (const spawn of spawns) {
      expect(isTileBlocked(map, spawn.x, spawn.y)).toBe(false);
      expect(getTileAt(map, spawn.x, spawn.y)).toBe('tile_deck');
    }
    expect(map.allySpawns.every((spawn) => spawn.y >= 10 && spawn.facing === 'NE')).toBe(true);
    expect(map.rivalSpawns.every((spawn) => spawn.y <= 1 && spawn.facing === 'SW')).toBe(true);
  });

  it('타일·엄폐물·스폰이 180도 회전 대칭이다', () => {
    for (const cell of ALL_CELLS) {
      const mirrored = { x: 11 - cell.x, y: 11 - cell.y };
      expect(getTileAt(map, cell.x, cell.y)).toBe(getTileAt(map, mirrored.x, mirrored.y));
      expect(getPropAt(map, cell.x, cell.y)?.slotId).toBe(getPropAt(map, mirrored.x, mirrored.y)?.slotId);
    }
    expect(map.rivalSpawns.map(({ x, y }) => ({ x, y }))).toEqual(
      map.allySpawns.map(({ x, y }) => ({ x: 11 - x, y: 11 - y })),
    );
  });

  it('풀장에 들어가지 않는 좌우 우회로와 중앙 풀장 경로가 모두 연결된다', () => {
    const isDryLane = (x: number, y: number) => getTileAt(map, x, y) !== 'tile_water';
    const routes = [
      (x: number, y: number) => isDryLane(x, y) && (x <= 3 || y <= 1 || y >= 10),
      (x: number, y: number) => isDryLane(x, y) && (x >= 8 || y <= 1 || y >= 10),
      (x: number) => x >= 4 && x <= 7,
    ];
    for (const isAllowed of routes) {
      for (const ally of map.allySpawns) {
        for (const rival of map.rivalSpawns) {
          expect(canReach(map, ally, rival, isAllowed)).toBe(true);
        }
      }
    }
  });

  it('갇힌 타일 없이 모든 빈 타일에 도달할 수 있다', () => {
    const openCells = ALL_CELLS.filter((cell) => !isTileBlocked(map, cell.x, cell.y));
    expect(openCells.filter((cell) => !canReach(map, map.allySpawns[0], cell, () => true))).toEqual([]);
  });

  it('이동 비용이 바닥 종류와 차단 여부를 반영한다', () => {
    expect(getMoveCost(map, 4, 10)).toBe(1);
    expect(getMoveCost(map, 0, 2)).toBe(1);
    expect(getMoveCost(map, 4, 4)).toBe(2);
    for (const prop of map.props) {
      expect(isTileBlocked(map, prop.x, prop.y)).toBe(true);
      expect(getMoveCost(map, prop.x, prop.y)).toBe(Number.POSITIVE_INFINITY);
    }
    for (const [x, y] of [[-1, 0], [0, -1], [12, 0], [0, 12]] as const) {
      expect(isInBounds(map, x, y)).toBe(false);
      expect(getTileAt(map, x, y)).toBeNull();
      expect(isTileBlocked(map, x, y)).toBe(true);
      expect(getMoveCost(map, x, y)).toBe(Number.POSITIVE_INFINITY);
    }
  });

  it('호출마다 독립된 맵을 반환한다', () => {
    const mutated = createWaterparkMap();
    mutated.props.pop();
    mutated.tiles[0]?.fill('tile_water');
    expect(createWaterparkMap()).toEqual(map);
  });
});
