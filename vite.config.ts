import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const PROJECT_ROOT = resolve(import.meta.dirname);
const DEV_ONLY_DIST_PATHS = ['assets/candidates', 'viewer.html'] as const;

function stripDevOnlyOutput(): Plugin {
  let outDir = resolve(PROJECT_ROOT, 'dist');
  return {
    name: 'splash-alliance-strip-dev-only-output',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      await Promise.all(
        DEV_ONLY_DIST_PATHS.map((relativePath) =>
          rm(resolve(outDir, relativePath), { recursive: true, force: true }),
        ),
      );
    },
  };
}

export default defineConfig({
  root: PROJECT_ROOT,
  plugins: [stripDevOnlyOutput()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'bundle',
    rollupOptions: {
      input: {
        main: resolve(PROJECT_ROOT, 'index.html'),
      },
    },
  },
});
