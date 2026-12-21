import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AssetManifest } from '../src/assets/manifest';

const PROJECT_ROOT = resolve(import.meta.dirname, '..');
const DIST_DIR = resolve(PROJECT_ROOT, 'dist');
const DEV_ONLY_REFERENCE = /viewer\.html|candidates/;

function readDistText(relativePath: string): string {
  return readFileSync(resolve(DIST_DIR, relativePath), 'utf8');
}

describe('프로덕션 빌드 격리', () => {
  beforeAll(() => {
    if (!existsSync(resolve(DIST_DIR, 'index.html'))) {
      execFileSync('npm', ['run', 'build'], {
        cwd: PROJECT_ROOT,
        env: { ...process.env, NODE_ENV: 'production' },
        stdio: 'pipe',
      });
    }
  }, 60000);

  it('index.html만 진입점으로 포함하고 개발 전용 경로를 참조하지 않는다', () => {
    const htmlFiles = readdirSync(DIST_DIR, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.html'),
    );
    expect(htmlFiles).toEqual(['index.html']);
    expect(readDistText('index.html')).not.toMatch(DEV_ONLY_REFERENCE);
  });

  it('번들 스크립트와 스타일에 뷰어와 후보 에셋 경로가 없다', () => {
    const bundleFiles = readdirSync(resolve(DIST_DIR, 'bundle'));
    expect(bundleFiles.some((file) => file.endsWith('.js'))).toBe(true);
    const offenders = bundleFiles.filter((file) => DEV_ONLY_REFERENCE.test(readDistText(`bundle/${file}`)));
    expect(offenders).toEqual([]);
  });

  it('viewer.html과 후보 에셋 폴더가 없고 활성 에셋과 매니페스트만 있다', () => {
    expect(existsSync(resolve(DIST_DIR, 'viewer.html'))).toBe(false);
    expect(existsSync(resolve(DIST_DIR, 'assets/candidates'))).toBe(false);
    expect(readdirSync(resolve(DIST_DIR, 'assets')).sort()).toEqual(['active', 'manifest.json']);
  });

  it('매니페스트의 모든 스프라이트가 활성 에셋 폴더에 존재한다', () => {
    const manifest = JSON.parse(readDistText('assets/manifest.json')) as AssetManifest;
    const sources = Object.values(manifest.sprites).map((sprite) => sprite.src);
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.filter((source) => !source.startsWith('assets/active/'))).toEqual([]);
    expect(sources.filter((source) => !existsSync(resolve(DIST_DIR, source)))).toEqual([]);
  });
});
