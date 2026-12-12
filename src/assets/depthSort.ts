export interface DepthSortable {
  footY: number;
  footX: number;
  layer?: number;
}

export function compareByDepth(a: DepthSortable, b: DepthSortable): number {
  if (a.footY !== b.footY) {
    return a.footY - b.footY;
  }
  if ((a.layer ?? 0) !== (b.layer ?? 0)) {
    return (a.layer ?? 0) - (b.layer ?? 0);
  }
  return a.footX - b.footX;
}

export function sortByDepth<T extends DepthSortable>(items: readonly T[]): T[] {
  return [...items].sort(compareByDepth);
}
