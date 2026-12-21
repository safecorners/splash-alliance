import type { InteractionMode } from './renderer';

export type BattleCursor =
  | 'aim_ready'
  | 'aim_locked'
  | 'aim_blocked'
  | 'move_ok'
  | 'move_blocked'
  | 'select_ally'
  | 'turn_face'
  | 'pan_grab'
  | 'busy';

export type CursorHover =
  | { kind: 'rival'; canShoot: boolean }
  | { kind: 'ally' }
  | { kind: 'ground'; reachable: boolean };

export interface BattleCursorContext {
  mode: InteractionMode;
  locked: boolean;
  dragging: boolean;
  canAffordShot: boolean;
  hover: CursorHover;
}

interface CursorArt {
  hotspot: readonly [number, number];
  fallback: string;
  frames: readonly CursorPainter[];
}

type CursorPainter = (canvas: PixelCanvas) => void;

interface PixelCanvas {
  rect(x: number, y: number, width: number, height: number, color: string): void;
  ring(outerRadius: number, innerRadius: number, color: string): void;
  arms(innerRadius: number, outerRadius: number, color: string): void;
  slash(reach: number, direction: 1 | -1, color: string): void;
  corners(reach: number, length: number, color: string): void;
}

export const CURSOR_SIZE = 32;
export const CURSOR_PULSE_MS = 220;

const CENTER = CURSOR_SIZE / 2;
const INK = '#0a0f12';
const RED = '#ff2f3f';
const AMBER = '#ffb52e';
const GOLD = '#ffe14d';
const WHITE = '#ffffff';
const GRAY = '#a9b4b8';
const EMERALD = '#3dff9a';
const CYAN = '#3ff0ff';
const SAND = '#c97a12';

export function resolveBattleCursor(context: BattleCursorContext): BattleCursor {
  const { mode, locked, dragging, canAffordShot, hover } = context;
  if (dragging) {
    return 'pan_grab';
  }
  if (locked) {
    return 'busy';
  }
  if (mode === 'turn') {
    return 'turn_face';
  }
  if (hover.kind === 'rival') {
    return hover.canShoot ? 'aim_locked' : 'aim_blocked';
  }
  if (hover.kind === 'ally') {
    return 'select_ally';
  }
  if (mode === 'shoot') {
    return canAffordShot ? 'aim_ready' : 'aim_blocked';
  }
  return hover.reachable ? 'move_ok' : 'move_blocked';
}

function createPixelCanvas(pixels: Map<number, string>): PixelCanvas {
  const rect: PixelCanvas['rect'] = (x, y, width, height, color) => {
    for (let row = y; row < y + height; row += 1) {
      for (let column = x; column < x + width; column += 1) {
        pixels.set(row * CURSOR_SIZE + column, color);
      }
    }
  };
  return {
    rect,
    ring: (outerRadius, innerRadius, color) => {
      for (let y = 0; y < CURSOR_SIZE; y += 1) {
        for (let x = 0; x < CURSOR_SIZE; x += 1) {
          const distance = Math.hypot(x + 0.5 - CENTER, y + 0.5 - CENTER);
          if (distance <= outerRadius && distance > innerRadius) {
            rect(x, y, 1, 1, color);
          }
        }
      }
    },
    arms: (innerRadius, outerRadius, color) => {
      const length = outerRadius - innerRadius;
      rect(CENTER - outerRadius, CENTER - 1, length, 2, color);
      rect(CENTER + innerRadius, CENTER - 1, length, 2, color);
      rect(CENTER - 1, CENTER - outerRadius, 2, length, color);
      rect(CENTER - 1, CENTER + innerRadius, 2, length, color);
    },
    slash: (reach, direction, color) => {
      for (let step = -reach; step < reach; step += 1) {
        const y = direction === 1 ? CENTER + step : CENTER - step - 1;
        rect(CENTER + step - 1, y, 3, 1, color);
      }
    },
    corners: (reach, length, color) => {
      const near = CENTER - reach;
      const far = CENTER + reach;
      for (const y of [near, far - 2]) {
        rect(near, y, length, 2, color);
        rect(far - length, y, length, 2, color);
      }
      for (const x of [near, far - 2]) {
        rect(x, near, 2, length, color);
        rect(x, far - length, 2, length, color);
      }
    },
  };
}

function paintLockedReticle(canvas: PixelCanvas, frame: { ring: string; arms: string; core: string; reach: number }): void {
  canvas.corners(frame.reach, 6, frame.arms);
  canvas.ring(10, 7, frame.ring);
  canvas.arms(5, 13, frame.arms);
  canvas.ring(3.2, 0, frame.core);
}

function paintMoveMarker(canvas: PixelCanvas): void {
  for (let row = 0; row < 6; row += 1) {
    const span = 2 + row * 2;
    for (const y of [17 + row, 28 - row]) {
      canvas.rect(CENTER - span, y, 3, 1, GOLD);
      canvas.rect(CENTER + span - 3, y, 3, 1, GOLD);
    }
  }
  canvas.rect(CENTER - 3, 2, 6, 9, EMERALD);
  for (let row = 0; row < 8; row += 1) {
    canvas.rect(CENTER - 8 + row, 11 + row, 16 - row * 2, 1, EMERALD);
  }
  canvas.rect(CENTER - 1, 4, 2, 11, WHITE);
}

function paintAllyBracket(canvas: PixelCanvas): void {
  canvas.corners(13, 8, CYAN);
  for (let row = 0; row < 5; row += 1) {
    const span = row + 1;
    canvas.rect(CENTER - span, CENTER - 5 + row, span * 2, 1, GOLD);
    canvas.rect(CENTER - span, CENTER + 4 - row, span * 2, 1, GOLD);
  }
}

function paintCompassEye(canvas: PixelCanvas): void {
  for (let row = 0; row < 5; row += 1) {
    const span = (row + 1) * 2;
    canvas.rect(CENTER - row - 1, 1 + row, span, 1, GOLD);
    canvas.rect(CENTER - row - 1, 30 - row, span, 1, GOLD);
    canvas.rect(1 + row, CENTER - row - 1, 1, span, GOLD);
    canvas.rect(30 - row, CENTER - row - 1, 1, span, GOLD);
  }
  for (const [offset, span] of [
    [4, 3],
    [3, 5],
    [2, 7],
    [1, 8],
  ] as const) {
    canvas.rect(CENTER - span, CENTER - offset, span * 2, 1, WHITE);
    canvas.rect(CENTER - span, CENTER + offset - 1, span * 2, 1, WHITE);
  }
  canvas.ring(3.6, 0, CYAN);
  canvas.rect(CENTER - 1, CENTER - 1, 2, 2, INK);
}

function paintGrabbingHand(canvas: PixelCanvas): void {
  for (const [column, top] of [
    [8, 9],
    [13, 7],
    [18, 8],
    [23, 10],
  ] as const) {
    canvas.rect(column, top, 4, 9, WHITE);
  }
  canvas.rect(8, 15, 19, 8, WHITE);
  canvas.rect(4, 15, 4, 6, WHITE);
  canvas.rect(6, 19, 4, 3, WHITE);
  canvas.rect(10, 23, 15, 3, WHITE);
  canvas.rect(11, 26, 13, 2, CYAN);
  for (const column of [12, 17, 22]) {
    canvas.rect(column, 11, 1, 5, INK);
  }
}

function paintHourglass(canvas: PixelCanvas): void {
  canvas.rect(7, 3, 18, 3, AMBER);
  canvas.rect(7, 26, 18, 3, AMBER);
  for (let row = 0; row < 10; row += 1) {
    const span = Math.max(2, 7 - Math.floor(row * 0.6));
    for (const y of [6 + row, 25 - row]) {
      canvas.rect(CENTER - span, y, span * 2, 1, WHITE);
    }
  }
  for (let row = 0; row < 5; row += 1) {
    canvas.rect(CENTER - 4 + Math.floor(row / 2), 9 + row, 8 - Math.floor(row / 2) * 2, 1, SAND);
    canvas.rect(CENTER - 1 - row, 20 + row, 2 + row * 2, 1, SAND);
  }
  canvas.rect(CENTER - 1, 14, 2, 6, SAND);
}

const CURSOR_ART: Readonly<Record<BattleCursor, CursorArt>> = {
  aim_ready: {
    hotspot: [CENTER, CENTER],
    fallback: 'crosshair',
    frames: [
      (canvas) => {
        canvas.ring(10, 8, RED);
        canvas.arms(5, 14, AMBER);
        canvas.rect(CENTER - 1, CENTER - 1, 2, 2, GOLD);
      },
    ],
  },
  aim_locked: {
    hotspot: [CENTER, CENTER],
    fallback: 'crosshair',
    frames: [
      (canvas) => paintLockedReticle(canvas, { ring: RED, arms: GOLD, core: RED, reach: 15 }),
      (canvas) => paintLockedReticle(canvas, { ring: GOLD, arms: RED, core: WHITE, reach: 13 }),
    ],
  },
  aim_blocked: {
    hotspot: [CENTER, CENTER],
    fallback: 'not-allowed',
    frames: [
      (canvas) => {
        canvas.ring(10, 8, GRAY);
        canvas.arms(8, 14, GRAY);
        canvas.slash(9, 1, RED);
        canvas.slash(9, -1, RED);
      },
    ],
  },
  move_ok: { hotspot: [CENTER, 22], fallback: 'pointer', frames: [paintMoveMarker] },
  move_blocked: {
    hotspot: [CENTER, CENTER],
    fallback: 'not-allowed',
    frames: [
      (canvas) => {
        canvas.ring(11, 8, GRAY);
        canvas.slash(7, 1, RED);
      },
    ],
  },
  select_ally: { hotspot: [CENTER, CENTER], fallback: 'pointer', frames: [paintAllyBracket] },
  turn_face: { hotspot: [CENTER, CENTER], fallback: 'crosshair', frames: [paintCompassEye] },
  pan_grab: { hotspot: [CENTER, CENTER], fallback: 'grabbing', frames: [paintGrabbingHand] },
  busy: { hotspot: [CENTER, CENTER], fallback: 'wait', frames: [paintHourglass] },
};

function outlinePixels(pixels: ReadonlyMap<number, string>): Map<number, string> {
  const outlined = new Map<number, string>();
  for (const key of pixels.keys()) {
    const x = key % CURSOR_SIZE;
    const y = Math.floor(key / CURSOR_SIZE);
    for (let row = Math.max(0, y - 1); row <= Math.min(CURSOR_SIZE - 1, y + 1); row += 1) {
      for (let column = Math.max(0, x - 1); column <= Math.min(CURSOR_SIZE - 1, x + 1); column += 1) {
        outlined.set(row * CURSOR_SIZE + column, INK);
      }
    }
  }
  pixels.forEach((color, key) => outlined.set(key, color));
  return outlined;
}

function tracePixelRuns(pixels: ReadonlyMap<number, string>): Map<string, string> {
  const paths = new Map<string, string>();
  for (let y = 0; y < CURSOR_SIZE; y += 1) {
    let x = 0;
    while (x < CURSOR_SIZE) {
      const color = pixels.get(y * CURSOR_SIZE + x);
      const start = x;
      do {
        x += 1;
      } while (x < CURSOR_SIZE && pixels.get(y * CURSOR_SIZE + x) === color);
      if (color) {
        paths.set(color, `${paths.get(color) ?? ''}M${start} ${y}h${x - start}v1h${start - x}z`);
      }
    }
  }
  return paths;
}

function renderCursorSvg(paint: CursorPainter): string {
  const pixels = new Map<number, string>();
  paint(createPixelCanvas(pixels));
  const shapes = Array.from(tracePixelRuns(outlinePixels(pixels)), ([color, path]) => `<path fill="${color}" d="${path}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CURSOR_SIZE}" height="${CURSOR_SIZE}" viewBox="0 0 ${CURSOR_SIZE} ${CURSOR_SIZE}" shape-rendering="crispEdges">${shapes.join('')}</svg>`;
}

function buildCursorFrames({ hotspot, fallback, frames }: CursorArt): string[] {
  return frames.map(
    (paint) =>
      `url("data:image/svg+xml,${encodeURIComponent(renderCursorSvg(paint))}") ${hotspot[0]} ${hotspot[1]}, ${fallback}`,
  );
}

const CURSOR_FRAMES: Readonly<Record<BattleCursor, readonly string[]>> = {
  aim_ready: buildCursorFrames(CURSOR_ART.aim_ready),
  aim_locked: buildCursorFrames(CURSOR_ART.aim_locked),
  aim_blocked: buildCursorFrames(CURSOR_ART.aim_blocked),
  move_ok: buildCursorFrames(CURSOR_ART.move_ok),
  move_blocked: buildCursorFrames(CURSOR_ART.move_blocked),
  select_ally: buildCursorFrames(CURSOR_ART.select_ally),
  turn_face: buildCursorFrames(CURSOR_ART.turn_face),
  pan_grab: buildCursorFrames(CURSOR_ART.pan_grab),
  busy: buildCursorFrames(CURSOR_ART.busy),
};

export function getCursorCss(cursor: BattleCursor, now = 0): string {
  const frames = CURSOR_FRAMES[cursor];
  return frames[Math.floor(now / CURSOR_PULSE_MS) % frames.length] ?? CURSOR_ART[cursor].fallback;
}
