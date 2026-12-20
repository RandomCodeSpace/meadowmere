// Run against the local game and local Wrangler only. Never touches a real passkey.
import { chromium, devices, webkit } from '@playwright/test';
import assert from 'node:assert/strict';

const site = 'http://localhost:5186';
const api = 'http://127.0.0.1:8788';
const output = 'test-results/cloud/';
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ ...devices['iPhone 17 landscape'], deviceScaleFactor: 1 });
    page.setDefaultTimeout(20000);
    page.on('pageerror', e => console.error(e.message));
    page.on('response', r => { if (r.url().startsWith(api)) console.log(r.status(), r.url()); });
    const click = act => page.locator('[data-cloud="' + act + '"]').click();
    const settings = () => page.locator('#btn-settings').click();
    const game = () => page.waitForFunction(() => !!window.meadowmere);
    const shot = async name => {
      await page.waitForTimeout(350);
      await page.screenshot({ path: output + name + '.png' });
    };
    await page.goto(site);
    await game();
    await settings();
    await page.locator('[data-cloud="login"]').waitFor();
    if (engine === webkit) {
      await shot('settings');
      await page.setViewportSize(devices['iPhone 17'].viewport);
      await page.locator('[aria-label="Village name"]').fill('Willow');
      await shot('upright');
      continue;
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    } });
    await page.locator('[aria-label="Village name"]').fill('Willow');
    const saved = () => page.getByText(/Saved to the cloud/).waitFor();
    await click('create');
    await saved();
    await shot('connected');
    await page.locator('[data-act="close"]').click();
    await page.locator('#toolbar [data-tool="build"]').click();
    await page.locator('[data-kind="cottage"].card').click();
    const spot = await page.evaluate(() => {
      const g = window.meadowmere;
      for (let y = 32; y < 40; y++) for (let x = 32; x < 40; x++) {
        const s = g.state;
        if ([0, 1, 72, 73].every(d => !s.grid[y * 72 + x + d] && !s.water[y * 72 + x + d])) {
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
    await click('login');
    await page.waitForFunction(seed => window.meadowmere.state.seed === seed && window.meadowmere.state.stats.built === 1, seed);
    console.log('Restored cottage after wiping storage');
    const { remote, local } = await page.evaluate(async api => {
      const { token, base } = JSON.parse(localStorage.getItem('meadowmere.cloud.' + api));
      const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
      const { save } = await (await fetch(api + '/save', { headers })).json();
      save.coins += 1000;
      const result = await fetch(api + '/save', { method: 'PUT', headers, body: JSON.stringify({ base, save }) });
      if (!result.ok) throw Error('Second device write failed');
      window.meadowmere.state.coins += 25;
      document.dispatchEvent(new Event('visibilitychange'));
      return { remote: save.coins, local: window.meadowmere.state.coins };
    }, api);
    await page.locator('[data-cloud="local"]').waitFor();
    await shot('conflict');
    await click('restore');
    await page.waitForFunction(coins => window.meadowmere.state.coins === coins, remote);
    await settings();
    await click('history');
    await page.locator('[data-revision]').first().click();
    await page.waitForFunction(coins => window.meadowmere.state.coins === coins, local);
    await settings();
    await click('signout');
    await click('login');
    await click('local');
    await page.locator('#sheet').waitFor({ state: 'hidden' });
    await settings();
    await click('confirm');
    await click('delete');
    await page.locator('[data-cloud="login"]').waitFor();
    assert.equal(await page.evaluate(() => window.meadowmere.state.seed), seed);
    console.log('Conflict choices, history, sign-out, sign-in and deletion passed');
  } finally {
    await browser.close();
  }
}
