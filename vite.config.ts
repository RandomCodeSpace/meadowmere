import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { menuThumbKeys } from './src/render/pack.ts';
import { LAST_AGE } from './src/sim/looks.ts';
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
      const fileHash = new Map<string, string>();
      for (const file of assets) {
        const data = readFileSync(join(outDir, file));
        hash.update(file).update(data);
        fileHash.set(file, createHash('sha256').update(data).digest('hex').slice(0, 8));
      }
      const version = hash.digest('hex').slice(0, 12);
      const coreAssets: string[] = ['./index.html'];
      const coreSet = new Set<string>(coreAssets);
      const ageAssets: Record<string, string[]> = {};
      const staticHashes: Record<string, string> = {};
      const thumbUrlByKey = new Map<string, string>();
      const hashedRe = /^(?:assets\/.+-[A-Za-z0-9_-]{6,}\.(?:js|css)|(?:models-(?:base|a[1-7]|festivals|landmarks|tower_of_light|wind_garden|sky_lift)|land)\.[0-9a-f]{8}\.bin|thumbs\/.+\.[0-9a-f]{8}\.png)$/;
      const deferredExtraRe = /^(?:probe\.html|icons\/(?:research\.webp|emblems\.webp|icon-(?:192|512|maskable-512)\.png|apple-touch-icon\.png))$/;
      for (const file of assets) {
        if (file === 'index.html') continue;
        // Age 1 installs with the core so a fresh village starts offline at once;
        // later ages (2..7), festival prizes, landmarks, Great Works, and non-boot icons
        // are fetched right after the game starts (or migrated on update).
        const match = /^(?:models-a([2-7])(?:\.[0-9a-f]+)?\.bin|thumbs\/.+_a([2-7])(?:\.[0-9a-f]+)?\.png)$/.exec(file);
        const festival = /^(?:models-festivals(?:\.[0-9a-f]+)?\.bin|thumbs\/festival_(?!tent\b)[^/]+(?:\.[0-9a-f]+)?\.png)$/.test(file);
        const landmark = /^(?:models-landmarks|thumbs\/[a-z_]+_[0-3])(?:\.[0-9a-f]+)?\.(?:bin|png)$/.test(file);
        // So do the Great Works, each with its own pictures (`<name>_<1..8>`).
        const work = /^(?:models-|thumbs\/)(tower_of_light|wind_garden|sky_lift)(?:_[1-8])?(?:\.[0-9a-f]+)?\.(?:bin|png)$/.exec(file);
        const extra = deferredExtraRe.test(file);
        const age = match?.[1] ?? match?.[2] ?? work?.[1] ?? (festival ? 'festivals' : landmark ? 'landmarks' : extra ? 'extra' : undefined);
        const url = `./${file}`;
        const thumbMatch = /^thumbs\/([a-z0-9_]+)\.[0-9a-f]{8}\.png$/.exec(file);
        if (thumbMatch) thumbUrlByKey.set(thumbMatch[1]!, url);
        if (age) (ageAssets[age] ??= []).push(url);
        else {
          coreAssets.push(url);
          coreSet.add(url);
        }
        // Unhashed static assets (icons, fonts, manifest) carry their content hash so
        // future releases can copy them from the previous cache instead of downloading again.
        // ./ and index.html are always fetched fresh on every release.
        if (!hashedRe.test(file)) {
          staticHashes[url] = fileHash.get(file)!;
        }
      }
      // Menu pictures needed in Build for each age that are not already in CORE_ASSETS
      // (e.g. locked opening-age cards in age 1 such as tavern_a2/bakery_a2, and age N cards in age N).
      const menuThumbs: Record<string, string[]> = {};
      for (let age = 1; age <= LAST_AGE; age++) {
        menuThumbs[String(age)] = menuThumbKeys(age)
          .map((key) => thumbUrlByKey.get(key))
          .filter((url): url is string => !!url && !coreSet.has(url));
      }
      // Store index.html and the deferred audio/panels chunks in the first SW install batch,
      // followed by the remaining scripts/CSS and the age-1 menu pictures before fonts/models.
      const priority = (url: string): number =>
        url === './index.html' ? 0
          : /^\.\/assets\/(?:audio|panels)-/.test(url) ? 1
          : url.startsWith('./assets/') ? 2
          : url.startsWith('./thumbs/') ? 3
          : 4;
      coreAssets.sort((a, b) => priority(a) - priority(b));
      const source = readFileSync('src/sw.template.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('"__CORE_ASSETS__"', JSON.stringify(coreAssets))
        .replace('"__AGE_ASSETS__"', JSON.stringify(ageAssets))
        .replace('"__MENU_THUMBS__"', JSON.stringify(menuThumbs))
        .replace('"__STATIC_HASHES__"', JSON.stringify(staticHashes));
      writeFileSync(join(outDir, 'sw.js'), source);
    },
  };
}

export default defineConfig({
  // Relative paths, so the game works from any folder (for example GitHub Pages).
  base: './',
  // models.bin and the menu thumbnails are made from art/ on every dev start and build.
  plugins: [gameAssets(), offlineServiceWorker()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ },
          ],
        },
      },
    },
  },
  server: { host: true },
  preview: { host: true },
  // Some tests render every model or play the balance bot: about a second on a
  // laptop, several on a shared CI runner, so give them room past the 5 s default.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30000 },
});
