import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';

const outDir = mkdtempSync(join(tmpdir(), 'meadowmere-balance-'));
// The hand (src/ui/guide.ts, for --followers) knows the pictures of the menus by name: here there are none.
const manifest = { name: 'no-manifest', resolveId: (id) => (id === 'virtual:asset-manifest' ? `\0${id}` : null), load: (id) => (id === '\0virtual:asset-manifest' ? 'export const PACK_FILES = {}, THUMB_FILES = {};' : null) };

try {
  await build({
    configFile: false,
    logLevel: 'error',
    plugins: [manifest],
    build: {
      ssr: 'tools/balance/main.ts',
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
  await mod.main(process.argv.slice(2), entry);
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
