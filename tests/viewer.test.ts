import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MERC_IDS, parseManifest } from '../src/assets/manifest';
import { isoDiamondOutlinePixels } from '../src/assets/overlays';
import { compareByDepth, sortByDepth } from '../src/assets/depthSort';
import { resolveSubjectSprite } from '../src/viewer/animInspector';
import { buildLineup, LINEUP_STAGE, lineupFootX, pickLineupModel } from '../src/viewer/compareInspector';
import { buildPropScene } from '../src/viewer/propInspector';
import { CARPET_SIZE, isoCarpetCells } from '../src/viewer/tileInspector';
import { parseCandidateIndex } from '../src/viewer/viewerKit';

const PROJECT_ROOT = resolve(import.meta.dirname, '..');

describe('개발자 뷰어 순수 로직', () => {
  it('5×5 카펫 셀이 2:1 아이소메트릭 격자로 배치된다', () => {
    const cells = isoCarpetCells(CARPET_SIZE, 64, 32, 100, 10);
    expect(cells).toHaveLength(25);
    expect(cells[0]).toEqual({ column: 0, row: 0, x: 100, y: 10 });
    expect(cells.find((cell) => cell.column === 1 && cell.row === 0)).toMatchObject({ x: 132, y: 26 });
    expect(cells.find((cell) => cell.column === 0 && cell.row === 1)).toMatchObject({ x: 68, y: 26 });
  });

  it('마름모 링 외곽선은 좌우 대칭이다', () => {
    const pixels = isoDiamondOutlinePixels(20, 10);
    const keys = new Set(pixels.map((pixel) => `${pixel.x},${pixel.y}`));
    for (const pixel of pixels) {
      expect(keys.has(`${-pixel.x - 1},${pixel.y}`)).toBe(true);
    }
  });

  it('뷰어 대상은 SW/NW에서 SE/NE 시트를 반전해 사용한다', () => {
    expect(resolveSubjectSprite('merc_vix', 'NW')).toEqual({ slotId: 'merc_vix_ne', flipX: true });
    expect(resolveSubjectSprite('fx_splash', 'SE')).toEqual({ slotId: 'fx_splash', flipX: false });
  });

  it('후보 인덱스를 파싱하고 잘못된 입력은 빈 인덱스로 처리한다', () => {
    expect(parseCandidateIndex(null)).toEqual({ slots: {} });
    const index = parseCandidateIndex(
      JSON.parse(readFileSync(resolve(PROJECT_ROOT, 'public', 'assets', 'candidates', 'index.json'), 'utf8')),
    );
    expect(index.slots.merc_rex_se?.nb3?.source).toBe('nb3');
    expect(index.slots.merc_vix_se?.['gpt-image']?.audit?.issueCount).toBe(0);
  });

  it('index.html은 개발자 뷰어를 링크하지 않는다', () => {
    const indexHtml = readFileSync(resolve(PROJECT_ROOT, 'index.html'), 'utf8');
    expect(indexHtml).not.toMatch(/viewer/i);
  });

  it('프롭 뒤 용병은 먼저, 프롭 앞 용병은 나중에 그려진다(Y-정렬)', () => {
    expect(buildPropScene('behind').map((item) => item.kind)).toEqual(['merc', 'prop']);
    expect(buildPropScene('front').map((item) => item.kind)).toEqual(['prop', 'merc']);
    expect(buildPropScene('none').map((item) => item.kind)).toEqual(['prop']);
  });

  it('깊이 정렬은 발 Y → 레이어 → 발 X 순으로 비교하며 원본을 변경하지 않는다', () => {
    const items = [
      { footY: 20, footX: 5 },
      { footY: 10, footX: 9 },
      { footY: 10, footX: 1, layer: 1 },
      { footY: 10, footX: 3 },
    ];
    expect(sortByDepth(items)).toEqual([items[3], items[1], items[2], items[0]]);
    expect(items[0]).toEqual({ footY: 20, footX: 5 });
    expect(compareByDepth({ footY: 1, footX: 0 }, { footY: 1, footX: 0 })).toBe(0);
  });

  it('교차 라인업은 용병 6명을 모두 후보와 연결하고 스테이지 안에 배치한다', () => {
    const readJson = (path: string): unknown =>
      JSON.parse(readFileSync(resolve(PROJECT_ROOT, 'public', 'assets', path), 'utf8'));
    const lineup = buildLineup(
      {
        baseUrl: '/',
        manifest: parseManifest(readJson('manifest.json')),
        candidates: parseCandidateIndex(readJson('candidates/index.json')),
      },
      'SE',
      'gpt-image',
    );
    expect(lineup.map(({ mercId }) => mercId)).toEqual([...MERC_IDS]);
    expect(lineup.every(({ model }) => model !== null)).toBe(true);
    expect(lineupFootX(0) - 32).toBeGreaterThanOrEqual(0);
    expect(lineupFootX(MERC_IDS.length - 1) + 32).toBeLessThanOrEqual(LINEUP_STAGE.width);
  });

  it('교차 라인업은 우선 모델 후보가 없으면 다른 모델로 대체한다', () => {
    expect(pickLineupModel({ nb3: {}, 'gpt-image': {} }, 'gpt-image')).toBe('gpt-image');
    expect(pickLineupModel({ 'gpt-image': {} }, 'nb3')).toBe('gpt-image');
    expect(pickLineupModel({}, 'nb3')).toBeNull();
  });
});
