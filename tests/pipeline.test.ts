import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { alignFrameToAnchor, computeAnchorOffset } from '../scripts/lib/anchor.mjs';
import { resolveActiveSource } from '../scripts/lib/assemble.mjs';
import { loadPipelineConfig, resolveSlotSpec } from '../scripts/lib/asset-config.mjs';
import { auditSheet } from '../scripts/lib/audit.mjs';
import {
  applyDiamondMask,
  buildIsoCarpet,
  createDiamondMask,
  despillFringe,
  detectBackgroundKey,
  floodFillBackground,
  measureCarpetGaps,
  measureDiamondMask,
  measureTileSeam,
  removeBackground,
  resizeNearest,
  sliceAdaptiveGrid,
} from '../scripts/lib/pipeline-core.mjs';
import { readRaster } from '../scripts/lib/png-io.mjs';
import {
  blit,
  countOpaquePixels,
  createRaster,
  fillRect,
  getAlpha,
  getPixel,
  opaqueBounds,
  setPixel,
} from '../scripts/lib/raster.mjs';
import { assembleMercSheet } from '../scripts/process-assets.mjs';

type Raster = ReturnType<typeof createRaster>;
type Rgba = [number, number, number, number];

const PROJECT_ROOT = resolve(import.meta.dirname, '..');
const REPORT_PATH = resolve(PROJECT_ROOT, 'reports', 'asset-audit.json');
const MAGENTA: Rgba = [255, 0, 255, 255];
const RED: Rgba = [200, 30, 30, 255];
const CONFIG = loadPipelineConfig();

const CLEANUP_OPTIONS = {
  chromaKey: '#FF00FF',
  keyTolerance: 38,
  despillThreshold: 24,
  smartAlphaTransparentRatio: 0.05,
  alphaThreshold: 128,
  minComponentPixels: 1,
  fringePasses: 2,
};

function filledRaster(width: number, height: number, rgba: Rgba): Raster {
  const raster = createRaster(width, height);
  fillRect(raster, 0, 0, width, height, rgba);
  return raster;
}

function colorSet(raster: Raster): Set<string> {
  const colors = new Set<string>();
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      colors.add(getPixel(raster, x, y).join(','));
    }
  }
  return colors;
}

interface SlotAudit {
  kind: string;
  frameCount: number;
  validFrameCount: number;
  emptyFrames: string[];
  maxHeightDeltaPx: number;
  heightJumps: unknown[];
  medianCoverage: number;
  coverageOutliers: unknown[];
  anchorMisaligned: unknown[];
  issues: unknown[];
  active?: string;
  diamondMask?: { outsideOpaque: number; insideTransparent: number };
  seam?: { continuityScore: number; carpetGapPixels: number };
  frames: { action: string; index: number; opaquePixels: number; height: number; bottomY: number | null }[];
}

interface AuditReport {
  thresholds: { minTileSeamScore: number };
  summary: { issueCount: number; activeSources: Record<string, string> };
  issues: unknown[];
  candidates: Record<string, Record<string, SlotAudit>>;
  active: Record<string, SlotAudit>;
}

function readReport(): AuditReport {
  return JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as AuditReport;
}

describe('스마트 배경 제거', () => {
  it('경계 시드 플러드필이 마젠타 배경을 지우고 내부 불투명 픽셀을 보존한다', () => {
    const raster = filledRaster(20, 20, MAGENTA);
    fillRect(raster, 6, 6, 8, 8, RED);
    const key = detectBackgroundKey(raster, '#FF00FF', 38);
    expect(key.isChroma).toBe(true);
    const { raster: cleaned, removed } = floodFillBackground(raster, key, 38);
    expect(removed).toBe(400 - 64);
    expect(countOpaquePixels(cleaned)).toBe(64);
    expect(getPixel(cleaned, 10, 10)).toEqual(RED);
    expect(getAlpha(cleaned, 0, 0)).toBe(0);
  });

  it('허용 오차 안의 노이즈 낀 크로마키도 제거하고 모서리 샘플 단색 배경도 처리한다', () => {
    const noisy = filledRaster(16, 16, [240, 20, 236, 255]);
    fillRect(noisy, 5, 5, 6, 6, RED);
    expect(countOpaquePixels(removeBackground(noisy, CLEANUP_OPTIONS).raster)).toBe(36);
    const white = filledRaster(16, 16, [250, 250, 250, 255]);
    fillRect(white, 4, 4, 4, 4, RED);
    const result = removeBackground(white, CLEANUP_OPTIONS);
    expect(result.stats.mode).toBe('cornerSample');
    expect(countOpaquePixels(result.raster)).toBe(16);
  });

  it('윤곽선으로 둘러싸인 내부 마젠타 구멍도 제거한다', () => {
    const raster = filledRaster(20, 20, MAGENTA);
    fillRect(raster, 4, 4, 12, 12, RED);
    fillRect(raster, 8, 8, 4, 4, MAGENTA);
    const cleaned = removeBackground(raster, CLEANUP_OPTIONS).raster;
    expect(getAlpha(cleaned, 9, 9)).toBe(0);
    expect(countOpaquePixels(cleaned)).toBe(144 - 16);
  });

  it('기존 알파 PNG는 플러드필 없이 알파를 보존하고 이진화한다', () => {
    const raster = createRaster(10, 10);
    fillRect(raster, 2, 2, 6, 6, [255, 0, 255, 255]);
    setPixel(raster, 1, 1, [10, 10, 10, 100]);
    setPixel(raster, 8, 8, [10, 10, 10, 200]);
    const result = removeBackground(raster, CLEANUP_OPTIONS);
    expect(result.stats.mode).toBe('existingAlpha');
    expect(getPixel(result.raster, 4, 4)).toEqual([255, 0, 255, 255]);
    expect(getAlpha(result.raster, 1, 1)).toBe(0);
    expect(getAlpha(result.raster, 8, 8)).toBe(255);
  });

  it('마젠타 프린지만 보정하고 네온 핑크 같은 고유 색은 유지한다', () => {
    const raster = createRaster(5, 1);
    setPixel(raster, 1, 0, [200, 60, 190, 255]);
    setPixel(raster, 3, 0, [255, 63, 164, 255]);
    const key = { color: MAGENTA, isChroma: true, sampled: MAGENTA };
    const { raster: corrected, corrected: count } = despillFringe(raster, key, 38, 24);
    expect(count).toBe(1);
    const [red, green, blue] = getPixel(corrected, 1, 0);
    expect(Math.min(red, blue) - green).toBeLessThanOrEqual(0);
    expect(getPixel(corrected, 3, 0)).toEqual([255, 63, 164, 255]);
  });
});

describe('최근접 이웃 축소', () => {
  it('새로운 중간 색을 만들지 않는다', () => {
    const raster = createRaster(9, 9);
    fillRect(raster, 0, 0, 9, 4, RED);
    fillRect(raster, 0, 4, 9, 5, [20, 200, 90, 255]);
    const resized = resizeNearest(raster, 4, 4);
    const sourceColors = colorSet(raster);
    for (const color of colorSet(resized)) {
      expect(sourceColors.has(color)).toBe(true);
    }
  });

  it('정수 배 확대 후 축소하면 원본으로 돌아온다', () => {
    const raster = createRaster(4, 3);
    setPixel(raster, 0, 0, RED);
    setPixel(raster, 3, 2, [1, 2, 3, 255]);
    const roundTrip = resizeNearest(resizeNearest(raster, 12, 9), 4, 3);
    expect(Array.from(roundTrip.data)).toEqual(Array.from(raster.data));
  });
});

describe('적응형 그리드 슬라이싱', () => {
  it('행 간격이 균등하지 않은 시트도 투명 여백을 찾아 잘림 없이 분할한다', () => {
    const sheet = createRaster(120, 150);
    const rowTops = [6, 36, 62, 86, 114];
    const spriteWidth = 20;
    const spriteHeight = 22;
    for (const top of rowTops) {
      for (let column = 0; column < 3; column += 1) {
        fillRect(sheet, 10 + column * 38, top, spriteWidth, spriteHeight, RED);
      }
    }
    const grid = sliceAdaptiveGrid(sheet, 3, 5, 2);
    expect(grid).toHaveLength(5);
    for (let row = 0; row < 5; row += 1) {
      const rowCells = grid[row];
      expect(rowCells).toHaveLength(3);
      for (let column = 0; column < 3; column += 1) {
        const cell = rowCells?.[column];
        expect(cell).toBeDefined();
        const bounds = cell ? opaqueBounds(cell) : null;
        expect(bounds).not.toBeNull();
        expect(bounds?.width).toBe(spriteWidth);
        expect(bounds?.height).toBe(spriteHeight);
      }
    }
  });
});

describe('발 앵커 정규화', () => {
  it('최하단 불투명 행을 anchorY에, 발 중심을 anchorX에 맞춘다', () => {
    const placements: [number, number][] = [
      [0, 0],
      [13, 5],
      [30, 40],
    ];
    for (const [left, top] of placements) {
      const source = createRaster(80, 80);
      fillRect(source, left + 4, top, 10, 20, RED);
      fillRect(source, left, top + 20, 18, 6, RED);
      fillRect(source, left + 18, top + 8, 20, 3, RED);
      const { frame } = alignFrameToAnchor(source, {
        frameWidth: 64,
        frameHeight: 64,
        anchorX: 32,
        anchorY: 56,
        mode: 'foot',
        footBandRatio: 0.12,
      });
      const bounds = opaqueBounds(frame);
      expect(bounds && bounds.y + bounds.height - 1).toBe(56);
      expect(computeAnchorOffset(frame, 32, 56, 'foot', 0.12)).toEqual({ offsetX: 0, offsetY: 0 });
    }
  });

  it('용병 시트 조립 시 높이가 다른 모든 프레임의 발이 같은 앵커에 놓인다', () => {
    const spec = resolveSlotSpec(CONFIG, 'merc_rex_se');
    const makeCell = (height: number, width: number) => {
      const cell = createRaster(width, height);
      fillRect(cell, 0, 0, width, height, RED);
      return cell;
    };
    const cells = Object.fromEntries(
      spec.actions.map((action: { name: string; columns: number[] }) => [
        action.name,
        action.columns.map((_, index) => makeCell(150 + index * 7, 60 + index * 9)),
      ]),
    );
    const { sheet, scale } = assembleMercSheet(cells, spec);
    expect(scale).toBeGreaterThan(0);
    const audit = auditSheet(sheet, spec, CONFIG.audit);
    expect(audit.anchorMisaligned).toEqual([]);
    for (const frame of audit.frames) {
      expect(frame.bottomY).toBe(spec.anchorY);
    }
  });
});

describe('2:1 아이소메트릭 마름모 마스크', () => {
  const mask = createDiamondMask(64, 32);
  const inside = (x: number, y: number) => mask[y * 64 + x] === 1;

  it('좌우·상하 대칭이며 모서리는 투명, 중심은 불투명이다', () => {
    for (let y = 0; y < 32; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        expect(inside(x, y)).toBe(inside(63 - x, y));
        expect(inside(x, y)).toBe(inside(x, 31 - y));
      }
    }
    expect(inside(0, 0) || inside(63, 0) || inside(0, 31) || inside(63, 31)).toBe(false);
    expect(inside(31, 15) && inside(32, 16)).toBe(true);
  });

  it('행 폭이 2:1 기울기로 4px씩 증가한다', () => {
    const rowWidths = Array.from({ length: 16 }, (_, y) =>
      Array.from({ length: 64 }, (_, x) => (inside(x, y) ? 1 : 0)).reduce((sum: number, value) => sum + value, 0),
    );
    expect(rowWidths).toEqual(Array.from({ length: 16 }, (_, y) => 2 + y * 4));
  });

  it('타일링 시 빈틈과 겹침 없이 평면을 정확히 분할한다', () => {
    const tile = applyDiamondMask(filledRaster(64, 32, RED));
    const maskPixels = measureDiamondMask(tile).maskPixels;
    const { owner } = buildIsoCarpet(tile, 3);
    const ownedPixels = owner.reduce((sum: number, value: number) => sum + (value >= 0 ? 1 : 0), 0);
    expect(ownedPixels).toBe(maskPixels * 9);
    expect(measureCarpetGaps(tile, 3)).toBe(0);
    expect(measureTileSeam(tile).continuityScore).toBe(1);
  });

  it('외곽선이 있는 타일은 이음새 점수가 떨어진다', () => {
    const tile = applyDiamondMask(filledRaster(64, 32, [40, 180, 220, 255]));
    for (let y = 0; y < 32; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        const onEdge = inside(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1));
        if (onEdge) {
          setPixel(tile, x, y, [180, 140, 250, 255]);
        }
      }
    }
    expect(measureTileSeam(tile).continuityScore).toBeLessThan(CONFIG.audit.minTileSeamScore);
  });
});

describe('감사 지표가 결함을 감지한다', () => {
  const spec = resolveSlotSpec(CONFIG, 'merc_kai_se');

  function sheetWithFrames(heights: Record<string, number[]>) {
    const sheet = createRaster(spec.sheetColumns * 64, spec.sheetRows * 64);
    spec.actions.forEach((action: { name: string; columns: number[] }, row: number) => {
      action.columns.forEach((_, index) => {
        const height = heights[action.name]?.[index] ?? 40;
        if (height === 0) {
          return;
        }
        const frame = createRaster(64, 64);
        fillRect(frame, 26, 57 - height, 12, height, RED);
        blit(frame, sheet, index * 64, row * 64);
      });
    });
    return sheet;
  }

  it('정상 시트는 이슈가 없다', () => {
    expect(auditSheet(sheetWithFrames({}), spec, CONFIG.audit).issues).toEqual([]);
  });

  it('빈 프레임, 높이 급변, 알파 커버리지 이상치를 보고한다', () => {
    const audit = auditSheet(sheetWithFrames({ idle: [40, 0], walk: [40, 40, 52, 40], shoot: [40, 40, 5] }), spec, CONFIG.audit);
    expect(audit.emptyFrames).toEqual(['idle:1']);
    expect(audit.heightJumps.map((jump: { action: string }) => jump.action)).toEqual(['walk', 'walk', 'shoot']);
    expect(audit.coverageOutliers.map((outlier: { frame: string }) => outlier.frame)).toContain('shoot:2');
  });

  it('마름모 밖 불투명 픽셀을 마스크 위반으로 보고한다', () => {
    const tileSpec = resolveSlotSpec(CONFIG, 'tile_deck');
    const audit = auditSheet(filledRaster(64, 32, RED), tileSpec, CONFIG.audit);
    expect(audit.diamondMask?.outsideOpaque).toBeGreaterThan(0);
    expect(audit.issues.some((issue: { type: string }) => issue.type === 'diamondMaskViolation')).toBe(true);
  });
});

describe('reports/asset-audit.json 자동 검증', () => {
  it('npm run assets:process 산출 리포트가 존재한다', () => {
    expect(existsSync(REPORT_PATH)).toBe(true);
  });

  const report = existsSync(REPORT_PATH) ? readReport() : null;
  const scopes = report
    ? [
        ...Object.entries(report.candidates).flatMap(([model, slots]) =>
          Object.entries(slots).map(([slotId, audit]) => [`${model}/${slotId}`, audit] as const),
        ),
        ...Object.entries(report.active).map(([slotId, audit]) => [`active/${slotId}`, audit] as const),
      ]
    : [];

  it('선택한 모델 후보가 없으면 플레이스홀더로 안전 폴백한다', () => {
    expect(resolveActiveSource('nb3', 'merc_vix_se')).toMatchObject({ source: 'placeholder', fellBack: true });
    expect(resolveActiveSource('placeholder', 'tile_deck')).toMatchObject({ source: 'placeholder', fellBack: false });
  });

  it('리포트 전체 이슈가 0건이다', () => {
    expect(report?.issues).toEqual([]);
    expect(report?.summary.issueCount).toBe(0);
  });

  it.each(scopes)('%s: 빈 프레임·높이 급변·커버리지 이상치·앵커 어긋남이 없다', (_, audit) => {
    expect(audit.emptyFrames).toEqual([]);
    expect(audit.validFrameCount).toBe(audit.frameCount);
    expect(audit.heightJumps).toEqual([]);
    expect(audit.coverageOutliers).toEqual([]);
    expect(audit.anchorMisaligned).toEqual([]);
  });

  it.each(scopes.filter(([, audit]) => audit.kind === 'tile'))('%s: 마름모 마스크와 이음새 기준을 통과한다', (_, audit) => {
    expect(audit.diamondMask).toEqual({ outsideOpaque: 0, insideTransparent: 0 });
    expect(audit.seam?.carpetGapPixels).toBe(0);
    expect(audit.seam?.continuityScore).toBeGreaterThanOrEqual(report?.thresholds.minTileSeamScore ?? 1);
  });

  it('활성 PNG에서 재계산한 지표가 리포트와 일치한다(리포트 최신 여부)', async () => {
    const manifest = JSON.parse(readFileSync(resolve(PROJECT_ROOT, 'public', 'assets', 'manifest.json'), 'utf8')) as {
      sprites: Record<string, { source: string }>;
    };
    for (const [slotId, reported] of Object.entries(report?.active ?? {})) {
      const sheet = await readRaster(resolve(PROJECT_ROOT, 'public', 'assets', 'active', `${slotId}.png`));
      const recomputed = auditSheet(sheet, resolveSlotSpec(CONFIG, slotId), CONFIG.audit);
      expect(recomputed.frames.map((frame: { opaquePixels: number }) => frame.opaquePixels), slotId).toEqual(
        reported.frames.map((frame) => frame.opaquePixels),
      );
      expect(recomputed.issues, slotId).toEqual([]);
      expect(manifest.sprites[slotId]?.source, slotId).toBe(reported.active);
    }
  });
});
