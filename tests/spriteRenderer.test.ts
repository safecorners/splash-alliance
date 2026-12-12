import { describe, expect, it } from 'vitest';
import type { SpriteEntry } from '../src/assets/manifest';
import {
  DIRECTIONS,
  computeDrawPlacement,
  drawSpriteFrame,
  frameIndexAtTime,
  frameSourceRect,
  mapFramePixelToScreen,
  mercSpriteFor,
  resolveDirectionRender,
  resolveFrameIndex,
  type SpriteDrawingContext,
} from '../src/assets/spriteRenderer';

const MERC_SPRITE: SpriteEntry = {
  id: 'merc_rex_se',
  kind: 'merc',
  src: 'assets/active/merc_rex_se.png',
  source: 'placeholder',
  frameWidth: 64,
  frameHeight: 64,
  anchorX: 32,
  anchorY: 56,
  columns: 4,
  rows: 5,
  animations: {
    idle: { row: 0, frames: 2 },
    walk: { row: 1, frames: 4 },
    crouch: { row: 2, frames: 2 },
    shoot: { row: 3, frames: 3 },
    soaked: { row: 4, frames: 2 },
  },
  mercId: 'merc_rex',
  direction: 'SE',
};

const ASYMMETRIC_SPRITE: SpriteEntry = { ...MERC_SPRITE, id: 'fx_test', kind: 'fx', frameWidth: 48, anchorX: 20 };

type Matrix = [number, number, number, number, number, number];

function createRecordingContext() {
  const stack: Matrix[] = [];
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const draws: { sx: number; sy: number; sw: number; sh: number; corners: { x: number; y: number }[] }[] = [];
  const apply = (m: Matrix, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  const context: SpriteDrawingContext = {
    imageSmoothingEnabled: true,
    globalAlpha: 1,
    save: () => stack.push([...matrix]),
    restore: () => {
      matrix = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    },
    translate: (x, y) => {
      matrix = [matrix[0], matrix[1], matrix[2], matrix[3], matrix[4] + matrix[0] * x + matrix[2] * y, matrix[5] + matrix[1] * x + matrix[3] * y];
    },
    scale: (x, y) => {
      matrix = [matrix[0] * x, matrix[1] * x, matrix[2] * y, matrix[3] * y, matrix[4], matrix[5]];
    },
    drawImage: (_image, sx, sy, sw, sh, dx, dy, dw, dh) => {
      draws.push({ sx, sy, sw, sh, corners: [apply(matrix, dx, dy), apply(matrix, dx + dw, dy + dh)] });
    },
  };
  return { context, draws, stackDepth: () => stack.length };
}

function screenOfFramePixel(
  draw: { corners: { x: number; y: number }[] },
  frameWidth: number,
  frameHeight: number,
  frameX: number,
  frameY: number,
) {
  const [start, end] = draw.corners as [{ x: number; y: number }, { x: number; y: number }];
  return {
    x: start.x + ((end.x - start.x) * frameX) / frameWidth,
    y: start.y + ((end.y - start.y) * frameY) / frameHeight,
  };
}

const FAKE_IMAGE = {} as CanvasImageSource;

describe('대각선 4방향 = 2방향 + 좌우반전 불변식', () => {
  it('SW는 SE 반전, NW는 NE 반전으로 매핑된다', () => {
    expect(resolveDirectionRender('SE')).toEqual({ sourceDir: 'SE', flipX: false });
    expect(resolveDirectionRender('SW')).toEqual({ sourceDir: 'SE', flipX: true });
    expect(resolveDirectionRender('NE')).toEqual({ sourceDir: 'NE', flipX: false });
    expect(resolveDirectionRender('NW')).toEqual({ sourceDir: 'NE', flipX: true });
  });

  it('모든 방향이 생성된 SE/NE 시트만 참조한다', () => {
    const slots = DIRECTIONS.map((direction) => mercSpriteFor('merc_kai', direction).slotId);
    expect(new Set(slots)).toEqual(new Set(['merc_kai_se', 'merc_kai_ne']));
  });
});

describe('프레임 인덱스 루프/클램프', () => {
  it('루프는 순환하고 음수도 양의 인덱스로 감싼다', () => {
    expect([0, 1, 2, 3, 4, 5, -1].map((step) => resolveFrameIndex(4, step, 'loop'))).toEqual([0, 1, 2, 3, 0, 1, 3]);
  });

  it('클램프는 마지막 프레임에서 멈추고 0 미만은 0이다', () => {
    expect([-2, 0, 1, 2, 9].map((step) => resolveFrameIndex(3, step, 'clamp'))).toEqual([0, 0, 1, 2, 2]);
  });

  it('시간 기반 프레임 계산은 FPS를 따른다', () => {
    expect(frameIndexAtTime(0, 8, 4, 'loop')).toBe(0);
    expect(frameIndexAtTime(250, 8, 4, 'loop')).toBe(2);
    expect(frameIndexAtTime(600, 8, 4, 'loop')).toBe(0);
    expect(frameIndexAtTime(5000, 8, 2, 'clamp')).toBe(1);
  });

  it('소스 사각형이 동작 행과 프레임 열을 가리키고 범위를 넘으면 클램프한다', () => {
    expect(frameSourceRect(MERC_SPRITE, 'shoot', 2)).toEqual({ sx: 128, sy: 192, sw: 64, sh: 64 });
    expect(frameSourceRect(MERC_SPRITE, 'idle', 7)).toEqual({ sx: 64, sy: 0, sw: 64, sh: 64 });
    expect(() => frameSourceRect(MERC_SPRITE, 'dance', 0)).toThrow();
  });
});

describe('앵커 좌표 정렬', () => {
  const targets = [
    [100, 200],
    [0, 0],
    [321.4, 87.6],
  ] as const;

  it.each([1, 2, 3])('배율 %i×에서 반전/비반전 모두 앵커가 목표 좌표에 놓인다', (scale) => {
    for (const sprite of [MERC_SPRITE, ASYMMETRIC_SPRITE]) {
      for (const [x, y] of targets) {
        for (const flipX of [false, true]) {
          const placement = computeDrawPlacement(sprite, x, y, flipX, scale);
          expect(Number.isInteger(placement.dx) && Number.isInteger(placement.dy)).toBe(true);
          const anchor = mapFramePixelToScreen(sprite, placement, sprite.anchorX, sprite.anchorY, flipX);
          expect(anchor).toEqual({ x: Math.round(x), y: Math.round(y) });
        }
      }
    }
  });

  it('실제 그리기 변환에서도 앵커가 목표 좌표에 일치하고 반전 시 좌우가 뒤집힌다', () => {
    for (const sprite of [MERC_SPRITE, ASYMMETRIC_SPRITE]) {
      for (const flipX of [false, true]) {
        const { context, draws, stackDepth } = createRecordingContext();
        drawSpriteFrame(context, FAKE_IMAGE, sprite, { animation: 'walk', frameIndex: 1, x: 150, y: 90, flipX, scale: 2 });
        expect(context.imageSmoothingEnabled).toBe(false);
        expect(stackDepth()).toBe(0);
        const draw = draws[0];
        expect(draw).toBeDefined();
        if (!draw) {
          return;
        }
        expect([draw.sx, draw.sy]).toEqual([sprite.frameWidth, sprite.frameHeight]);
        const anchor = screenOfFramePixel(draw, sprite.frameWidth, sprite.frameHeight, sprite.anchorX, sprite.anchorY);
        expect(anchor).toEqual({ x: 150, y: 90 });
        const leftEdge = screenOfFramePixel(draw, sprite.frameWidth, sprite.frameHeight, 0, 0);
        expect(leftEdge.x < anchor.x).toBe(!flipX);
      }
    }
  });
});
