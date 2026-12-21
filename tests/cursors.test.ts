import { describe, expect, it } from 'vitest';
import {
  CURSOR_PULSE_MS,
  CURSOR_SIZE,
  getCursorCss,
  resolveBattleCursor,
  type BattleCursor,
  type BattleCursorContext,
  type CursorHover,
} from '../src/game/cursors';

const READY_RIVAL: CursorHover = { kind: 'rival', canShoot: true };
const BLOCKED_RIVAL: CursorHover = { kind: 'rival', canShoot: false };
const ALLY: CursorHover = { kind: 'ally' };
const REACHABLE: CursorHover = { kind: 'ground', reachable: true };
const UNREACHABLE: CursorHover = { kind: 'ground', reachable: false };
const HOVERS = [READY_RIVAL, BLOCKED_RIVAL, ALLY, REACHABLE, UNREACHABLE];
const MODES = ['move', 'shoot'] as const;
const ALL_MODES = [...MODES, 'turn'] as const;
const CURSORS: readonly BattleCursor[] = [
  'aim_ready',
  'aim_locked',
  'aim_blocked',
  'move_ok',
  'move_blocked',
  'select_ally',
  'turn_face',
  'pan_grab',
  'busy',
];

function resolve(patch: Partial<BattleCursorContext>): BattleCursor {
  return resolveBattleCursor({
    mode: 'move',
    locked: false,
    dragging: false,
    canAffordShot: true,
    hover: UNREACHABLE,
    ...patch,
  });
}

describe('전투 커서 판정', () => {
  it('라이벌 위에서는 모드와 무관하게 조준 잠금 또는 차단 커서를 쓴다', () => {
    for (const mode of MODES) {
      expect(resolve({ mode, hover: READY_RIVAL })).toBe('aim_locked');
      expect(resolve({ mode, hover: BLOCKED_RIVAL })).toBe('aim_blocked');
    }
  });

  it('다른 아군 위에서는 모드와 무관하게 선택 커서를 쓴다', () => {
    for (const mode of MODES) {
      expect(resolve({ mode, hover: ALLY })).toBe('select_ally');
    }
  });

  it('이동 모드의 지면은 도달 가능 여부로 갈린다', () => {
    expect(resolve({ hover: REACHABLE })).toBe('move_ok');
    expect(resolve({ hover: UNREACHABLE })).toBe('move_blocked');
  });

  it('사격 모드의 지면은 사격 AP 보유 여부로 갈린다', () => {
    for (const hover of [REACHABLE, UNREACHABLE]) {
      expect(resolve({ mode: 'shoot', hover })).toBe('aim_ready');
      expect(resolve({ mode: 'shoot', hover, canAffordShot: false })).toBe('aim_blocked');
    }
  });

  it('방향 전환 모드에서는 무엇을 가리키든 나침반 커서를 쓴다', () => {
    for (const hover of HOVERS) {
      expect(resolve({ mode: 'turn', hover })).toBe('turn_face');
      expect(resolve({ mode: 'turn', hover, canAffordShot: false })).toBe('turn_face');
    }
  });

  it('드래그가 최우선이고 연출·라이벌 턴 잠금이 그다음이다', () => {
    for (const mode of ALL_MODES) {
      for (const hover of HOVERS) {
        expect(resolve({ mode, hover, locked: true })).toBe('busy');
        expect(resolve({ mode, hover, dragging: true })).toBe('pan_grab');
        expect(resolve({ mode, hover, dragging: true, locked: true })).toBe('pan_grab');
      }
    }
  });
});

describe('픽셀 커서 이미지', () => {
  it('모든 상태가 핫스팟과 대체 키워드를 갖춘 서로 다른 32×32 SVG 커서다', () => {
    const images = CURSORS.map((cursor) => getCursorCss(cursor));
    expect(new Set(images).size).toBe(CURSORS.length);
    for (const css of images) {
      const match = /^url\("data:image\/svg\+xml,([^"]+)"\) (\d+) (\d+), [a-z-]+$/.exec(css);
      const svg = decodeURIComponent(match?.[1] ?? '');
      expect(svg).toContain(`width="${CURSOR_SIZE}" height="${CURSOR_SIZE}"`);
      expect(svg).toContain('shape-rendering="crispEdges"');
      expect(svg).toContain('fill="#0a0f12"');
      expect(Number(match?.[2])).toBeLessThan(CURSOR_SIZE);
      expect(Number(match?.[3])).toBeLessThan(CURSOR_SIZE);
    }
  });

  it('조준 잠금 커서만 두 프레임으로 맥동한다', () => {
    for (const cursor of CURSORS) {
      const pulses = getCursorCss(cursor, 0) !== getCursorCss(cursor, CURSOR_PULSE_MS);
      expect(pulses).toBe(cursor === 'aim_locked');
      expect(getCursorCss(cursor, CURSOR_PULSE_MS * 2)).toBe(getCursorCss(cursor, 0));
    }
  });
});
