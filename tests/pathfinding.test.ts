import { describe, expect, it } from 'vitest';
import type { PropSlotId } from '../src/assets/manifest';
import type { GridPoint } from '../src/game/iso';
import { createWaterparkMap, getMoveCost, PROP_COVER_LEVELS, type TacticalMap } from '../src/game/mapData';
import { findPath, findReachableTiles } from '../src/game/pathfinding';

function createOpenMap(water: GridPoint[] = [], props: (GridPoint & { slotId: PropSlotId })[] = []): TacticalMap {
  const map = createWaterparkMap();
  return {
    ...map,
    tiles: map.tiles.map((row, y) =>
      row.map((_, x) => {
        if (water.some((point) => point.x === x && point.y === y)) {
          return 'tile_water';
        }
        return x % 2 === 0 ? 'tile_deck' : 'tile_nonslip';
      }),
    ),
    props: props.map((prop) => ({ ...prop, cover: PROP_COVER_LEVELS[prop.slotId] })),
  };
}

function columnPoints(x: number, fromY: number, toY: number): GridPoint[] {
  return Array.from({ length: toY - fromY + 1 }, (_, index) => ({ x, y: fromY + index }));
}

const CENTER = { x: 5, y: 5 };

describe('이동 가능 타일', () => {
  it('1 AP로는 4방향 이웃만 도달하고 대각 이동은 없다', () => {
    const tiles = findReachableTiles(createOpenMap(), CENTER, 1);
    expect(tiles).toHaveLength(4);
    expect(tiles).toEqual(
      expect.arrayContaining([
        { x: 6, y: 5, apCost: 1 },
        { x: 4, y: 5, apCost: 1 },
        { x: 5, y: 6, apCost: 1 },
        { x: 5, y: 4, apCost: 1 },
      ]),
    );
  });

  it('AP 한도 안의 마름모 영역만 반환하고 시작 타일은 제외한다', () => {
    const tiles = findReachableTiles(createOpenMap(), CENTER, 3);
    expect(tiles).toHaveLength(24);
    expect(Math.max(...tiles.map((tile) => tile.apCost))).toBe(3);
    expect(tiles).not.toContainEqual(expect.objectContaining(CENTER));
  });

  it('0 AP이거나 시작점이 맵 밖이면 빈 목록이다', () => {
    expect(findReachableTiles(createOpenMap(), CENTER, 0)).toEqual([]);
    expect(findReachableTiles(createOpenMap(), { x: -1, y: 0 }, 5)).toEqual([]);
  });

  it('맵 모서리에서 경계를 벗어나지 않는다', () => {
    expect(findReachableTiles(createOpenMap(), { x: 0, y: 0 }, 1)).toHaveLength(2);
  });

  it('물 타일은 2 AP가 있어야 진입한다', () => {
    const map = createOpenMap([{ x: 6, y: 5 }]);
    expect(findReachableTiles(map, CENTER, 1)).not.toContainEqual(expect.objectContaining({ x: 6, y: 5 }));
    expect(findReachableTiles(map, CENTER, 2)).toContainEqual({ x: 6, y: 5, apCost: 2 });
  });
});

describe('최단 AP 경로', () => {
  it('데크와 논슬립은 1 AP씩 누적되고 단계는 시작점을 제외한다', () => {
    expect(findPath(createOpenMap(), CENTER, { x: 8, y: 5 })).toEqual({
      steps: [
        { x: 6, y: 5 },
        { x: 7, y: 5 },
        { x: 8, y: 5 },
      ],
      apCost: 3,
    });
  });

  it('더 싼 우회로가 있으면 물을 피한다', () => {
    const map = createOpenMap([6, 7, 8].map((x) => ({ x, y: 5 })));
    const path = findPath(map, CENTER, { x: 9, y: 5 });
    expect(path?.apCost).toBe(6);
    expect(path?.steps.some((step) => step.y !== 5)).toBe(true);
  });

  it('물을 반드시 건너야 하면 2 AP를 계산한다', () => {
    const map = createOpenMap(columnPoints(6, 0, 11));
    expect(findPath(map, CENTER, { x: 7, y: 5 })?.apCost).toBe(3);
  });

  it('프롭을 우회하고 프롭 타일 자체는 목적지가 될 수 없다', () => {
    const map = createOpenMap([], [{ slotId: 'prop_sunbed', x: 6, y: 5 }]);
    expect(findPath(map, CENTER, { x: 7, y: 5 })?.apCost).toBe(4);
    expect(findPath(map, CENTER, { x: 6, y: 5 })).toBeNull();
  });

  it('생존 유닛은 막고 젖은 유닛은 막지 않는다', () => {
    const map = createOpenMap();
    const destination = { x: 7, y: 5 };
    expect(findPath(map, CENTER, destination, [{ x: 6, y: 5, soaked: false }])?.apCost).toBe(4);
    expect(findPath(map, CENTER, { x: 6, y: 5 }, [{ x: 6, y: 5, soaked: false }])).toBeNull();
    expect(findPath(map, CENTER, destination, [{ x: 6, y: 5, soaked: true }])?.apCost).toBe(2);
  });

  it('완전히 막혔거나 맵 밖이거나 AP가 모자라면 null이다', () => {
    const wall = columnPoints(6, 0, 11).map((point) => ({ ...point, slotId: 'prop_icebox' as const }));
    expect(findPath(createOpenMap([], wall), CENTER, { x: 8, y: 5 })).toBeNull();
    expect(findPath(createOpenMap(), CENTER, { x: 12, y: 5 })).toBeNull();
    expect(findPath(createOpenMap(), CENTER, { x: 8, y: 5 }, [], 2)).toBeNull();
  });

  it('제자리 경로는 비용 0이다', () => {
    expect(findPath(createOpenMap(), CENTER, CENTER)).toEqual({ steps: [], apCost: 0 });
  });

  it('실제 맵에서 모든 도달 타일 비용이 경로 단계 비용 합과 일치한다', () => {
    const map = createWaterparkMap();
    const start = map.allySpawns[0];
    for (const tile of findReachableTiles(map, start, 12)) {
      const path = findPath(map, start, tile);
      expect(path?.apCost).toBe(tile.apCost);
      expect(path?.steps.reduce((total, step) => total + getMoveCost(map, step.x, step.y), 0)).toBe(tile.apCost);
      [start, ...(path?.steps ?? [])].reduce((previous, step) => {
        expect(Math.abs(step.x - previous.x) + Math.abs(step.y - previous.y)).toBe(1);
        return step;
      });
    }
  });
});
