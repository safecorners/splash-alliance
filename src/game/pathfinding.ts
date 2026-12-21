import type { GridPoint } from './iso';
import { getMoveCost, isInBounds, type TacticalMap } from './mapData';

export interface GridOccupant extends GridPoint {
  soaked: boolean;
}

export interface ReachableTile extends GridPoint {
  apCost: number;
}

export interface GridPath {
  steps: GridPoint[];
  apCost: number;
}

interface SearchNode {
  point: GridPoint;
  apCost: number;
  previous: SearchNode | null;
}

const MOVE_OFFSETS: readonly Readonly<GridPoint>[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

function pointKey(point: Readonly<GridPoint>): string {
  return `${point.x},${point.y}`;
}

function takeCheapestNode(frontier: SearchNode[]): SearchNode | undefined {
  let cheapestIndex = 0;
  frontier.forEach((node, index) => {
    if (node.apCost < (frontier[cheapestIndex]?.apCost ?? Number.POSITIVE_INFINITY)) {
      cheapestIndex = index;
    }
  });
  return frontier.splice(cheapestIndex, 1)[0];
}

function exploreFrom(
  map: TacticalMap,
  start: Readonly<GridPoint>,
  apBudget: number,
  occupants: readonly GridOccupant[],
): Map<string, SearchNode> {
  const settled = new Map<string, SearchNode>();
  if (!isInBounds(map, start.x, start.y)) {
    return settled;
  }
  const occupiedKeys = new Set(occupants.filter((unit) => !unit.soaked).map(pointKey));
  const frontier: SearchNode[] = [{ point: { x: start.x, y: start.y }, apCost: 0, previous: null }];
  let current = takeCheapestNode(frontier);
  while (current) {
    const node = current;
    const key = pointKey(node.point);
    if (!settled.has(key)) {
      settled.set(key, node);
      for (const offset of MOVE_OFFSETS) {
        const point = { x: node.point.x + offset.x, y: node.point.y + offset.y };
        const apCost = node.apCost + getMoveCost(map, point.x, point.y);
        const neighborKey = pointKey(point);
        if (Number.isFinite(apCost) && apCost <= apBudget && !occupiedKeys.has(neighborKey) && !settled.has(neighborKey)) {
          frontier.push({ point, apCost, previous: node });
        }
      }
    }
    current = takeCheapestNode(frontier);
  }
  return settled;
}

function toGridPath(destination: SearchNode): GridPath {
  const steps: GridPoint[] = [];
  for (let node = destination; node.previous !== null; node = node.previous) {
    steps.unshift(node.point);
  }
  return { steps, apCost: destination.apCost };
}

export function findReachablePaths(
  map: TacticalMap,
  start: Readonly<GridPoint>,
  apBudget: number,
  occupants: readonly GridOccupant[] = [],
): GridPath[] {
  return Array.from(exploreFrom(map, start, apBudget, occupants).values())
    .filter((node) => node.previous !== null)
    .map(toGridPath);
}

export function findReachableTiles(
  map: TacticalMap,
  start: Readonly<GridPoint>,
  apBudget: number,
  occupants: readonly GridOccupant[] = [],
): ReachableTile[] {
  return Array.from(exploreFrom(map, start, apBudget, occupants).values())
    .filter((node) => node.previous !== null)
    .map((node) => ({ ...node.point, apCost: node.apCost }));
}

export function findPath(
  map: TacticalMap,
  start: Readonly<GridPoint>,
  destination: Readonly<GridPoint>,
  occupants: readonly GridOccupant[] = [],
  apBudget: number = Number.POSITIVE_INFINITY,
): GridPath | null {
  const destinationNode = exploreFrom(map, start, apBudget, occupants).get(pointKey(destination));
  return destinationNode ? toGridPath(destinationNode) : null;
}
