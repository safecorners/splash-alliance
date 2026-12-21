import { describe, expect, it } from 'vitest';
import { drawPixelText, measurePixelText } from '../src/assets/pixelFont';
import { calculateShotPreview } from '../src/game/combat';
import { gridToScreen, MAP_SIZE, screenToGrid, TILE_H, TILE_W } from '../src/game/iso';
import {
  clampCameraCenter,
  clientToLogical,
  describeMoveCost,
  describePathSteps,
  describeShotBadge,
  getCameraOrigin,
  getChestPoint,
  getFacingPipPixels,
  getFireLine,
  getMuzzlePoint,
  getUnitPose,
  getWatchTag,
  pickUnitAt,
  VIEW_HEIGHT,
  VIEW_WIDTH,
} from '../src/game/renderer';
import { MERC_IDS } from '../src/assets/manifest';
import { buildSquadDraft, getMercProfile } from '../src/game/roster';
import { createBattleState, endTurn, type BattleState, type BattleUnit } from '../src/game/state';

const PICK_FIRST_RIVALS = () => 0;

function createState(): BattleState {
  return createBattleState(buildSquadDraft(['merc_rex', 'merc_vix'], MERC_IDS, PICK_FIRST_RIVALS));
}

function requireUnitAt(state: BattleState, index: number): Readonly<BattleUnit> {
  const unit = state.units[index];
  if (!unit) {
    throw new Error(`Missing unit ${index}.`);
  }
  return unit;
}

describe('전투 카메라와 픽킹', () => {
  it('모든 타일에 초점을 맞추면 타일 전체가 640×360 화면 안에 들어온다', () => {
    for (let y = 0; y < MAP_SIZE; y += 1) {
      for (let x = 0; x < MAP_SIZE; x += 1) {
        const origin = getCameraOrigin(clampCameraCenter(gridToScreen(x, y)));
        const center = gridToScreen(x, y, origin);
        expect(center.x - TILE_W / 2).toBeGreaterThanOrEqual(0);
        expect(center.x + TILE_W / 2).toBeLessThanOrEqual(VIEW_WIDTH);
        expect(center.y - TILE_H / 2).toBeGreaterThanOrEqual(0);
        expect(center.y + TILE_H / 2).toBeLessThanOrEqual(VIEW_HEIGHT);
      }
    }
  });

  it('CSS 배율과 카메라 이동이 적용된 클라이언트 좌표를 같은 타일로 역변환한다', () => {
    const bounds = { left: 37, top: 81, width: 960, height: 540 };
    const origin = getCameraOrigin(clampCameraCenter({ x: 61.3, y: 141.8 }));
    const target = gridToScreen(5, 7, origin);
    const point = clientToLogical(
      bounds.left + (target.x * bounds.width) / VIEW_WIDTH,
      bounds.top + (target.y * bounds.height) / VIEW_HEIGHT,
      bounds,
    );
    expect(screenToGrid(point.x, point.y, origin)).toEqual({ x: 5, y: 7 });
  });

  it('유닛 몸통과 발밑 타일을 집고 젖은 유닛은 무시한다', () => {
    const state = createState();
    const rival = requireUnitAt(state, 2);
    const origin = getCameraOrigin(clampCameraCenter(gridToScreen(rival.x, rival.y)));
    const foot = gridToScreen(rival.x, rival.y, origin);
    expect(pickUnitAt(state, { x: foot.x, y: foot.y - 30 }, origin)?.id).toBe(rival.id);
    expect(pickUnitAt(state, { x: foot.x + 24, y: foot.y }, origin)?.id).toBe(rival.id);
    const soakedState = { ...state, units: state.units.map((unit) => ({ ...unit, soaked: true })) };
    expect(pickUnitAt(soakedState, { x: foot.x, y: foot.y - 30 }, origin)).toBeNull();
  });
});

describe('유닛 포즈', () => {
  it('걷기 구간마다 위치를 보간하고 방향을 전환한다', () => {
    const unit = requireUnitAt(createState(), 0);
    const route = [
      { x: 4, y: 10 },
      { x: 5, y: 10 },
      { x: 5, y: 9 },
    ];
    const motion = { kind: 'walk', route, startedAt: 100, stepMs: 200 } as const;
    expect(getUnitPose(unit, motion, 200)).toMatchObject({ x: 4.5, y: 10, facing: 'SE', animation: 'walk' });
    expect(getUnitPose(unit, motion, 400)).toMatchObject({ x: 5, y: 9.5, facing: 'NE' });
    expect(getUnitPose(unit, motion, 5000)).toMatchObject({ x: 5, y: 9 });
  });

  it('정지 상태는 자세와 젖음 여부로 애니메이션을 결정한다', () => {
    const unit = requireUnitAt(createState(), 0);
    expect(getUnitPose(unit, undefined, 0).animation).toBe('idle');
    expect(getUnitPose({ ...unit, stance: 'crouch' }, undefined, 0).animation).toBe('crouch');
    expect(getUnitPose({ ...unit, soaked: true }, undefined, 0).animation).toBe('soaked');
  });
});

describe('전술 미리보기', () => {
  it('사선은 라이벌을 향한 총구에서 라이벌 가슴까지 이어진다', () => {
    const attacker = requireUnitAt(createState(), 0);
    const target = { x: attacker.x + 3, y: attacker.y };
    expect(getFireLine(attacker, target)).toEqual({ from: getMuzzlePoint(attacker, 'SE'), to: getChestPoint(target) });
  });

  it('경로의 물 타일 2 AP를 구분하고 이동 후 남는 AP를 표시한다', () => {
    const { map } = createState();
    const path = {
      steps: [
        { x: 4, y: 8 },
        { x: 4, y: 7 },
      ],
      apCost: 3,
    };
    expect(describePathSteps(map, path)).toEqual([
      { x: 4, y: 8, apCost: 1, water: false },
      { x: 4, y: 7, apCost: 2, water: true },
    ]);
    expect(describeMoveCost(path.apCost, 8)).toBe('3 AP / 5 LEFT');
  });
});

describe('전장 WATCH 표시', () => {
  it('대기 팀에서 사격 AP가 남은 유닛에만 팀별 색상 태그를 단다', () => {
    const playerTurn = createState();
    expect(getWatchTag(playerTurn, 'merc_rex')).toBeNull();
    const rivalTag = getWatchTag(playerTurn, 'merc_kai');
    const allyTag = getWatchTag(endTurn(playerTurn).state, 'merc_rex');
    expect(rivalTag?.label).toBe('WATCH');
    expect(allyTag?.label).toBe('WATCH');
    expect(rivalTag?.color).not.toBe(allyTag?.color);
    const spent = { ...playerTurn, units: playerTurn.units.map((unit) => ({ ...unit, ap: 2 })) };
    expect(getWatchTag(spent, 'merc_kai')).toBeNull();
  });
});

describe('전술 배지와 픽셀 글꼴', () => {
  it('사격 가능 여부에 따라 명중률 또는 차단 사유를 표시한다', () => {
    const state = createState();
    const attacker = requireUnitAt(state, 0);
    const rival = requireUnitAt(state, 2);
    const { maxRange } = getMercProfile(attacker.id);
    const near = { ...rival, x: attacker.x + 1, y: attacker.y };
    const nearBadge = describeShotBadge({ ...near, maxRange, preview: calculateShotPreview(state.map, attacker, near) });
    const farBadge = describeShotBadge({ ...rival, maxRange, preview: calculateShotPreview(state.map, attacker, rival) });
    expect(nearBadge.headline).toBe('85%');
    expect(nearBadge.lines[0]).toBe('COVER NONE');
    expect(farBadge.headline).toBe('OUT OF RANGE');
  });

  it('전투 문구를 정수 좌표의 픽셀로 그린다', () => {
    const rectangles: number[][] = [];
    const context = { fillStyle: '', fillRect: (...rectangle: number[]) => rectangles.push(rectangle) };
    for (const text of ['SPLASH -38', 'MISS!', 'SOAKED!', 'NO LINE OF SIGHT!', 'WATCH', 'INTERRUPT!', '2 AP / 6 LEFT']) {
      drawPixelText(context, text, 10.4, 20.6, { color: '#ffffff', scale: 2 });
    }
    expect(rectangles.length).toBeGreaterThan(0);
    expect(rectangles.flat().every(Number.isInteger)).toBe(true);
    expect(measurePixelText('MISS!', 2)).toEqual({ width: 58, height: 14 });
  });
});

describe('방향 표시', () => {
  it('화살표 핍은 네 방향의 모서리를 각각 가리킨다', () => {
    const corners = { SE: { x: 4, y: 4 }, SW: { x: 0, y: 4 }, NE: { x: 4, y: 0 }, NW: { x: 0, y: 0 } } as const;
    for (const facing of ['SE', 'SW', 'NE', 'NW'] as const) {
      const pixels = getFacingPipPixels(facing);
      const neighbors = pixels.filter(
        ({ x, y }) => Math.abs(x - corners[facing].x) <= 1 && Math.abs(y - corners[facing].y) <= 1,
      );
      expect(neighbors).toHaveLength(4);
      expect(pixels.every(({ x, y }) => x >= 0 && x < 5 && y >= 0 && y < 5)).toBe(true);
    }
  });
});
