import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});

try {
  const mod = await server.ssrLoadModule('/tools/balance/main.ts');
  await mod.main(process.argv.slice(2));
} finally {
  await server.close();
}
