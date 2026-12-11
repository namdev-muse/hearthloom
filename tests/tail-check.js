// Hearthloom v0.5.0 — tail check: deep links, accessibility toggles,
// portrait framing and HUD overflow. Complements render-check.js with
// the long-tail assertions (unlock path, mute, settings persistence
// across reload, no horizontal overflow at 1280x720).
// Run: node tests/tail-check.js (Firefox by default).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'hearthloom-tail-check');

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json',
};
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../neon-pivot/node_modules/playwright-core',
    '../../knight-vigil/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found');
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { firefox } = loadPlaywright();
const errors = [];
const failures = [];
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failures.push(name); console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

let browser;
try {
  browser = await firefox.launch({ args: ['--no-sandbox'] });
  fs.mkdirSync(SHOTS_DIR, { recursive: true });

  // --- ?unlock=1 opens every cloth ----------------------------------------
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`unlock console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`unlock pageerror: ${String(err)}`));
  await page.goto(`http://127.0.0.1:${port}/?unlock=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  check('?unlock=1 lands on the menu (no forced start)', await page.evaluate(() => window.__hearthloom.state.phase === 'menu'));
  await page.click('#btn-cloths');
  await page.waitForTimeout(300); // let the click's audio tick settle before the next step
  await page.waitForFunction(() => !document.getElementById('cloths').classList.contains('hidden'), null, { timeout: 5000 });
  check('?unlock=1 unlocks all 12 cloth cards', await page.evaluate(() =>
    [...document.querySelectorAll('#cloth-grid .level-card')].every((c) => !c.disabled)));
  // The unlock is session-only: a plain reload locks cloths 2-12 again.
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await page.click('#btn-cloths');
  await page.waitForTimeout(300); // let the click's audio tick settle before the next step
  await page.waitForFunction(() => !document.getElementById('cloths').classList.contains('hidden'), null, { timeout: 5000 });
  check('plain reload re-locks cloths 2-12 (unlock is session-only)', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#cloth-grid .level-card')];
    return !cards[0].disabled && cards.slice(1).every((c) => c.disabled);
  }));
  // Out-of-range deep link falls back to the menu.
  await page.goto(`http://127.0.0.1:${port}/?loom=99`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  check('?loom=99 falls back to the menu', await page.evaluate(() => window.__hearthloom.state.phase === 'menu'));

  // --- mute + settings persistence across reload ---------------------------
  await page.goto(`http://127.0.0.1:${port}/?loom=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  await page.keyboard.press('m');
  check('M mutes (persisted)', await page.evaluate(() => window.__hearthloom.save.settings.muted === true));
  await page.keyboard.press('m');
  await page.waitForTimeout(300); // let the mute toggle's audio settle before navigating
  check('M unmutes (persisted)', await page.evaluate(() => window.__hearthloom.save.settings.muted === false));
  await page.evaluate(() => { window.__hearthloom.setShake(0.5); window.__hearthloom.setTextSize('large'); });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  check('settings persist across reload (shake 0.5, large text)',
    await page.evaluate(() => window.__hearthloom.save.settings.shake === 0.5 &&
      window.__hearthloom.save.settings.textSize === 'large' &&
      document.body.classList.contains('text-large')));
  await page.evaluate(() => { window.__hearthloom.setShake(1); window.__hearthloom.setTextSize('normal'); });

  // --- HUD overflow at 1280x720 ---------------------------------------------
  await page.goto(`http://127.0.0.1:${port}/?loom=3`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  check('no horizontal overflow while playing (1280x720)', await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('HUD + controls fit the viewport (no element wider than the window)', await page.evaluate(() => {
    for (const el of [document.getElementById('hud'), document.getElementById('controls')]) {
      const r = el.getBoundingClientRect();
      if (r.width > window.innerWidth + 1 || r.right > window.innerWidth + 1) return false;
    }
    return true;
  }));
  check('pattern book stays inside the canvas (no overlap with the loom)', await page.evaluate(() => {
    const l = window.__hearthloom.info().layout;
    return l.ox + l.gw < l.W - 300; // loom ends before the book begins
  }));
  await context.close();

  // --- portrait: HUD + controls + book all fit ------------------------------
  const contextP = await browser.newContext({ viewport: { width: 540, height: 1170 }, timezoneId: 'Asia/Bangkok' });
  const pageP = await contextP.newPage();
  pageP.on('console', (msg) => { if (msg.type() === 'error') errors.push(`portrait console: ${msg.text()}`); });
  pageP.on('pageerror', (err) => errors.push(`portrait pageerror: ${String(err)}`));
  await pageP.goto(`http://127.0.0.1:${port}/?loom=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageP.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  check('portrait: no horizontal overflow', await pageP.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('portrait: controls fit the viewport', await pageP.evaluate(() => {
    const r = document.getElementById('controls').getBoundingClientRect();
    return r.width <= window.innerWidth + 1 && r.right <= window.innerWidth + 1;
  }));
  check('portrait: pattern book strip fits below the loom', await pageP.evaluate(() => {
    const l = window.__hearthloom.info().layout;
    return l.bookY > l.clothBottom && l.bookY + l.bookH <= l.H;
  }));
  await pageP.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'portrait-cloth2.png') });
  await contextP.close();

  if (errors.length > 0) {
    console.error('tail-check: console/page errors:');
    for (const e of errors) console.error('  ' + e);
    failures.push(`${errors.length} console/page error(s)`);
  }
} catch (err) {
  console.error('tail-check: FAIL —', err.message);
  failures.push(err.message);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}

if (failures.length > 0) { console.error(`tail-check: ${failures.length} failure(s)`); process.exit(1); }
console.log('tail-check: PASS');
