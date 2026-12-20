import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'vite';

const outDir = mkdtempSync(join(tmpdir(), 'meadowmere-perf-'));

try {
  await build({
    configFile: false,
    logLevel: 'error',
    build: {
      ssr: 'tools/perf/main.ts',
      outDir,
      emptyOutDir: true,
      minify: false,
      rollupOptions: {
        output: { format: 'es', entryFileNames: 'main.mjs' },
      },
    },
  });
  const entry = join(outDir, 'main.mjs');
  const mod = await import(pathToFileURL(entry).href);
  await mod.main(process.argv.slice(2), chromium);
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
