import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isoDiamondOutlinePixels } from '../src/assets/overlays';
import { resolveSubjectSprite } from '../src/viewer/animInspector';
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
});
