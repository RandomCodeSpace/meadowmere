import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { gameAssets } from './tools/assets.mjs';

/**
 * Writes dist/sw.js after the build: a service worker that stores every built
 * file on the device, so the installed game starts and plays with no network.
 */
function offlineServiceWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'meadowmere-offline',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string): void => {
        for (const name of readdirSync(dir)) {
          const path = join(dir, name);
          if (statSync(path).isDirectory()) walk(path);
          else files.push(relative(outDir, path).split('\\').join('/'));
        }
      };
      walk(outDir);
      // The 1024 px icon is only the master the smaller icons are made from;
      // nothing in the game loads it, so phones should not store it.
      const assets = files.filter((f) => f !== 'sw.js' && f !== 'icons/icon-1024.png' && !f.endsWith('.map')).sort();
      const hash = createHash('sha256');
      for (const file of assets) hash.update(file).update(readFileSync(join(outDir, file)));
      const version = hash.digest('hex').slice(0, 12);
      const coreAssets: string[] = ['./'];
      const ageAssets: Record<string, string[]> = {};
      for (const file of assets) {
        // Age 1 installs with the core so a fresh village starts offline at once;
        // later ages (2..7) are fetched by the worker only after the game has started.
        const match = /^(?:models-a([2-7])\.bin|thumbs\/.+_a([2-7])\.png)$/.exec(file);
        const age = match?.[1] ?? match?.[2];
        if (age) (ageAssets[age] ??= []).push(`./${file}`);
        else coreAssets.push(`./${file}`);
      }
      const source = readFileSync('src/sw.template.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('"__CORE_ASSETS__"', JSON.stringify(coreAssets))
        .replace('"__AGE_ASSETS__"', JSON.stringify(ageAssets));
      writeFileSync(join(outDir, 'sw.js'), source);
    },
  };
}

export default defineConfig({
  // Relative paths, so the game works from any folder (for example GitHub Pages).
  base: './',
  // models.bin and the menu thumbnails are made from art/ on every dev start and build.
  plugins: [gameAssets(), offlineServiceWorker()],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  server: { host: true },
  preview: { host: true },
  // Some tests render every model or play the balance bot: about a second on a
  // laptop, several on a shared CI runner, so give them room past the 5 s default.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30000 },
});
