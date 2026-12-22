// Run after worker/pnpm test. Use an in-memory Worker and a test Google identity.
import { chromium, devices, webkit } from '@playwright/test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const worker = createRequire(new URL('../worker/package.json', import.meta.url));
const { Miniflare, convertV4MiniflareOptions } = worker('miniflare');
const { SignJWT } = worker('jose');
const clientId = 'test.apps.googleusercontent.com';
const key = generateKeyPairSync('rsa', { modulusLength: 2048 });
const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true, scriptPath: 'worker/dist/index.js', compatibilityDate: '2026-12-01',
  compatibilityFlags: ['nodejs_compat'], d1Databases: ['DB'],
  bindings: { SESSION_KEY: 'x'.repeat(32), GOOGLE_CLIENT_ID: clientId, LOCAL_DEV: 'true' },
  outboundService: () => Response.json({ keys: [{ ...key.publicKey.export({ format: 'jwk' }), kid: 'test' }] }),
}));
const db = await mf.getD1Database('DB');
for (const sql of readFileSync('worker/migrations/0001_cloud.sql', 'utf8').split(';')) {
  if (sql.trim()) await db.prepare(sql).run();
}

const site = 'http://localhost:5186';
const api = 'http://127.0.0.1:8788';
const output = 'test-results/cloud/';
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ ...devices['iPhone 17 landscape'], deviceScaleFactor: 1 });
    await page.route(api + '/**', async route => {
      const r = route.request();
      const res = await mf.dispatchFetch(r.url(), { method: r.method(), headers: { ...r.headers(), origin: site },
        body: r.postDataBuffer() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    });
    await page.exposeFunction('testCredential', nonce => new SignJWT({
      iss: 'https://accounts.google.com', sub: '123', aud: clientId, nonce,
    }).setExpirationTime('5m').setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(key.privateKey));
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
      contentType: 'text/javascript', body: `window.google = { accounts: { id: {
        initialize(options) { this.options = options; },
        renderButton(parent) {
          const button = document.createElement('button');
          button.textContent = 'Continue with Google';
          button.onclick = async () => this.options.callback({ credential: await testCredential(this.options.nonce) });
          parent.append(button);
        }
      } } };`,
    }));
    page.setDefaultTimeout(20000);
    page.on('pageerror', e => console.error(e.message));
    page.on('response', r => { if (r.url().startsWith(api)) console.log(r.status(), r.url()); });
    const click = act => page.locator('[data-cloud="' + act + '"]').click();
    const settings = async () => {
      await page.locator('#btn-settings').click();
      await page.locator('#panel [data-tab="cloud"]').click();
    };
    const game = () => page.waitForFunction(() => !!window.meadowmere);
    const shot = async name => {
      await page.waitForTimeout(350);
      await page.screenshot({ path: output + name + '.png' });
    };
    await page.goto(site);
    await game();
    await settings();
    const google = page.locator('[data-google] button');
    await google.waitFor();
    assert.equal(await page.locator('#panel').getByText(/passkey/i).count(), 0);
    if (engine === webkit) {
      await shot('settings');
      await page.setViewportSize(devices['iPhone 17'].viewport);
      await shot('upright');
      continue;
    }
    const cdp = await page.context().newCDPSession(page);
    const saved = () => page.getByText(/Saved to the cloud/).waitFor();
    await google.click();
    await page.locator('[data-cloud="local"]').waitFor();
    assert.equal(await page.locator('[data-cloud="restore"]').count(), 0);
    await click('local');
    await saved();
    const speedPut = page.waitForResponse(r => r.url() === api + '/save' && r.request().method() === 'PUT' && r.ok());
    await page.locator('#panel [data-tab="play"]').click();
    await page.getByLabel('Game speed').selectOption('10');
    assert.equal((await speedPut).request().postDataJSON().save.speed, 10);
    await page.locator('#panel [data-tab="cloud"]').click();
    await shot('connected');
    await page.locator('#panel .close').click();
    await page.locator('#toolbar [data-tool="build"]').click();
    await page.locator('[data-kind="cottage"].card').click();
    const spot = await page.evaluate(() => {
      const g = window.meadowmere;
      for (let y = 42; y < 54; y++) for (let x = 42; x < 54; x++) {
        const s = g.state;
        if ([0, 1, 96, 97].every(d => !s.grid[y * 96 + x + d] && !s.water[y * 96 + x + d])) {
          const p = g.pagePoint(x + 1, y + 1);
          if (p.y > 85 && p.y < 230) return p;
        }
      }
    });
    assert.ok(spot);
    await page.touchscreen.tap(spot.x, spot.y);
    await page.waitForFunction(() => window.meadowmere.state.stats.built === 1 && window.meadowmere.state.quest > 0);
    const seed = await page.evaluate(() => window.meadowmere.state.seed);
    const put = page.waitForResponse(r => r.url() === api + '/save' && r.request().method() === 'PUT' && r.ok());
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await put;
    await page.goto('about:blank');
    await cdp.send('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
    await page.goto(site);
    await game();
    assert.notEqual(await page.evaluate(() => window.meadowmere.state.seed), seed);
    await settings();
    await google.click();
    await page.locator('[data-cloud="restore"]').waitFor();
    assert.notEqual(await page.evaluate(() => window.meadowmere.state.seed), seed);
    await click('restore');
    await page.waitForFunction(seed => window.meadowmere.state.seed === seed && window.meadowmere.state.stats.built === 1, seed);
    assert.equal(await page.evaluate(() => window.meadowmere.state.speed), 10);
    console.log('Restored cottage and speed after wiping storage');
    // Leave a confirmed save, then change the speed on the other device.
    await page.evaluate(() => {
      window.meadowmere.advance(2);
      window.dispatchEvent(new Event('pagehide'));
    });
    await page.waitForFunction(api => {
      const session = JSON.parse(localStorage.getItem('meadowmere.cloud.' + api));
      return session.syncedAt === JSON.parse(localStorage.getItem('meadowmere.save.v1')).savedAt;
    }, api);
    await page.evaluate(async api => {
      const { token, base } = JSON.parse(localStorage.getItem('meadowmere.cloud.' + api));
      const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
      const { save } = await (await fetch(api + '/save', { headers })).json();
      save.speed = 2;
      const result = await fetch(api + '/save', { method: 'PUT', headers, body: JSON.stringify({ base, save }) });
      if (!result.ok) throw Error('Second device speed change failed');
      document.dispatchEvent(new Event('visibilitychange'));
    }, api);
    await page.waitForFunction(() => window.meadowmere.state.speed === 2);
    assert.equal(await page.locator('[data-cloud="restore"]').isVisible(), false);
    const { remote, local } = await page.evaluate(async api => {
      const { token, base } = JSON.parse(localStorage.getItem('meadowmere.cloud.' + api));
      const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
      const { save } = await (await fetch(api + '/save', { headers })).json();
      save.coins += 1000;
      save.speed = 3;
      save.savedAt = Date.now();
      const result = await fetch(api + '/save', { method: 'PUT', headers, body: JSON.stringify({ base, save }) });
      if (!result.ok) throw Error('Second device write failed');
      window.meadowmere.state.coins += 25;
      document.dispatchEvent(new Event('visibilitychange'));
      return { remote: save.coins, local: window.meadowmere.state.coins };
    }, api);
    await page.locator('[data-cloud="local"]').waitFor();
    await shot('conflict');
    await click('restore');
    // Taxes continue accruing during catch-up. The saved speeds identify the two revisions exactly.
    await page.waitForFunction(() => window.meadowmere.state.speed === 3);
    assert.ok(await page.evaluate(() => window.meadowmere.state.coins) >= remote);
    await settings();
    await click('history');
    await page.locator('[data-revision]').first().click();
    await page.waitForFunction(() => window.meadowmere.state.speed === 2);
    const restored = await page.evaluate(() => window.meadowmere.state.coins);
    assert.ok(restored >= local && restored < remote);
    await settings();
    await click('signout');
    await google.click();
    await click('local');
    await saved();
    await page.locator('[data-act="cloud-delete"]').click();
    // The question takes no yes in its first moment, against a double tap.
    await page.waitForTimeout(400);
    await page.locator('[data-act="yes"]').click();
    await google.waitFor();
    assert.equal(await page.evaluate(() => window.meadowmere.state.seed), seed);
    console.log('Conflict choices, history, sign-out, sign-in and deletion passed');
  } finally {
    await browser.close();
  }
}
await mf.dispose();
