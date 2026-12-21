import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  MERC_ACTIONS,
  MERC_IDS,
  PROP_SLOT_IDS,
  REQUIRED_SLOT_IDS,
  TILE_SLOT_IDS,
  parseManifest,
  resolveAssetUrl,
} from '../src/assets/manifest';

const PROJECT_ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_ROOT = resolve(PROJECT_ROOT, 'public');
const MANIFEST_PATH = resolve(PUBLIC_ROOT, 'assets', 'manifest.json');

function readManifestJson(): unknown {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
}

const EXPECTED_FRAME_SIZES: Record<string, [number, number]> = {
  merc: [64, 64],
  portrait: [64, 64],
  tile: [64, 32],
  prop: [64, 64],
  propTall: [64, 96],
  fx: [48, 48],
};

describe('에셋 매니페스트 계약', () => {
  it('필수 슬롯 27종(용병 12시트·초상화 6·타일 3·프롭 5·FX 1)을 정의한다', () => {
    expect(REQUIRED_SLOT_IDS).toHaveLength(27);
    expect(new Set(REQUIRED_SLOT_IDS).size).toBe(27);
  });

  it('public/assets/manifest.json이 스키마를 통과한다', () => {
    const manifest = parseManifest(readManifestJson());
    expect(manifest.tile).toEqual({ width: 64, height: 32 });
    expect(Object.keys(manifest.sprites).sort()).toEqual([...REQUIRED_SLOT_IDS].sort());
  });

  it('공용 풀은 용병 6명으로 구성된다', () => {
    expect(MERC_IDS).toEqual(['merc_rex', 'merc_vix', 'merc_kai', 'merc_bruno', 'merc_maya', 'merc_otto']);
  });

  it('용병 6명 모두 SE/NE 시트와 5동작, 64×64 프레임, (32, 56) 앵커를 가진다', () => {
    const manifest = parseManifest(readManifestJson());
    for (const mercId of MERC_IDS) {
      for (const direction of ['se', 'ne']) {
        const sprite = manifest.sprites[`${mercId}_${direction}`];
        expect(sprite?.mercId).toBe(mercId);
        expect(sprite?.direction).toBe(direction.toUpperCase());
        expect([sprite?.anchorX, sprite?.anchorY]).toEqual([32, 56]);
        expect(Object.keys(sprite?.animations ?? {})).toEqual([...MERC_ACTIONS]);
      }
    }
  });

  it('슬롯 분류별 프레임 크기와 엄폐 등급이 스펙과 일치한다', () => {
    const manifest = parseManifest(readManifestJson());
    for (const sprite of Object.values(manifest.sprites)) {
      expect([sprite.frameWidth, sprite.frameHeight]).toEqual(EXPECTED_FRAME_SIZES[sprite.kind]);
    }
    expect(manifest.sprites.tile_water?.animations.default?.frames).toBe(3);
    expect(manifest.sprites.fx_splash?.animations.default?.frames).toBe(4);
    for (const propId of PROP_SLOT_IDS) {
      expect(manifest.sprites[propId]?.cover).toBeDefined();
    }
    expect(manifest.sprites.prop_umbrella?.cover).toBe('full');
    expect(manifest.sprites.prop_lifeguard?.cover).toBe('full');
    expect(TILE_SLOT_IDS.every((tileId) => manifest.sprites[tileId]?.kind === 'tile')).toBe(true);
  });

  it('모든 참조 PNG가 존재하고 시트 크기가 열·행 × 프레임 크기와 일치한다', async () => {
    const manifest = parseManifest(readManifestJson());
    for (const sprite of Object.values(manifest.sprites)) {
      const filePath = resolve(PUBLIC_ROOT, sprite.src);
      expect(existsSync(filePath), sprite.src).toBe(true);
      const metadata = await sharp(filePath).metadata();
      expect([metadata.width, metadata.height], sprite.id).toEqual([
        sprite.columns * sprite.frameWidth,
        sprite.rows * sprite.frameHeight,
      ]);
      expect(metadata.hasAlpha, sprite.id).toBe(true);
    }
  });

  it('잘못된 매니페스트를 거부한다', () => {
    expect(() => parseManifest({})).toThrow();
    const broken = structuredClone(readManifestJson()) as { sprites: Record<string, unknown> };
    delete broken.sprites.merc_rex_se;
    expect(() => parseManifest(broken)).toThrow(/merc_rex_se/);
  });

  it('베이스 URL과 상대 경로를 결합한다', () => {
    expect(resolveAssetUrl('/', 'assets/a.png')).toBe('/assets/a.png');
    expect(resolveAssetUrl('/demo', '/assets/a.png')).toBe('/demo/assets/a.png');
  });
});
