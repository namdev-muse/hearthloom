// Hearthloom v0.5.0 — size sweep screenshots.
// Serves the game dir over local HTTP and captures the menu + gameplay at
// 1280x720, 2560x1080 and 1080x2340 (portrait), plus mid-play, complete,
// cloth 2, cloth 3, cloth 12 and fail states at 1280x720, a throw motion
// sequence (anticipation -> impact -> aftermath), and the How-to panel at
// 1920x959. Inspect every shot by eye: no clipped or overlapping elements,
// no cut-off text, HUD fits.
// The 1280x720 menu + gameplay shots are also copied to
// docs/screenshots/ for the README.
//
// Run: node tests/screenshots.js (Firefox by default; PW_BROWSER=chromium
// for the headless shell).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'hearthloom-size-sweep');
const DOCS_DIR = path.join(GAME_DIR, 'docs', 'screenshots');
const SIZES = [
  { name: '1280x720', width: 1280, height: 720, deviceScaleFactor: 1 },
  { name: '2560x1080', width: 2560, height: 1080, deviceScaleFactor: 0.5 },
  { name: '1080x2340', width: 1080, height: 2340, deviceScaleFactor: 0.5 },
];

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json',
};
function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}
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
  throw new Error('playwright-core not found (looked in hearthloom, neon-pivot and knight-vigil node_modules)');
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

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'firefox';
const errors = [];
let browser;
try {
  if (PW_BROWSER === 'firefox') {
    browser = await firefox.launch({ args: ['--no-sandbox'] });
  } else {
    const executablePath = findHeadlessShell();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    });
  }
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DIR, { recursive: true });

  // --- size sweep -----------------------------------------------------------
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.deviceScaleFactor,
      timezoneId: 'Asia/Bangkok',
    });
    await context.addInitScript(() => {
      localStorage.setItem('hearthloom-save-v1', JSON.stringify({
        version: 1,
        best: {
          1: { score: 1450, turns: 7, rank: 'S' },
          2: { score: 1500, turns: 8, rank: 'S' },
        },
        unlocked: 3,
        settings: { volume: 0.8, shake: 1, music: true, sfx: true, flash: true, muted: false, textSize: 'normal', contrast: false },
      }));
    });
    const page = await context.newPage();
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`${size.name} console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`${size.name} pageerror: ${String(err)}`));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
    await page.waitForTimeout(5000); // menu pop-in + demo weaving
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `menu-${size.name}.png`) });
    // Mid-play gameplay shot: deep-link cloth 1, raise the shed, weave a row.
    await page.goto(`http://127.0.0.1:${port}/?loom=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
    for (const i of [0, 1, 2, 3]) await page.evaluate((t) => window.__hearthloom.toggle(t), i);
    await page.evaluate(() => window.__hearthloom.throwShuttle('madder'));
    await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
    await page.waitForTimeout(400);
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `gameplay-${size.name}.png`) });
    await page.evaluate(() => window.__hearthloom.quitToMenu());
    await page.waitForFunction(() => window.__hearthloom.state.phase === 'menu', null, { timeout: 5000 });
    await page.click('#btn-cloths');
    await page.waitForFunction(() => !document.getElementById('cloths').classList.contains('hidden'), null, { timeout: 5000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, `cloths-${size.name}.png`) });
    console.log(`size-sweep: ${size.name} captured (menu, gameplay, cloths)`);
    await context.close();
  }

  // --- states at 1280x720 ---------------------------------------------------
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`states console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`states pageerror: ${String(err)}`));

  // Mid-play: cloth 2, two rows woven, shed half-set.
  await page.goto(`http://127.0.0.1:${port}/?loom=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  for (const i of [0, 1, 2, 3]) await page.evaluate((t) => window.__hearthloom.toggle(t), i);
  await page.evaluate(() => window.__hearthloom.throwShuttle('madder'));
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  await page.evaluate(() => window.__hearthloom.selectDye('indigo'));
  await page.evaluate(() => window.__hearthloom.throwShuttle('indigo'));
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  await page.evaluate(() => window.__hearthloom.toggle(0));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'midplay-1280x720.png') });
  console.log('size-sweep: mid-play shot captured');

  // Complete: autopilot clears cloth 1.
  await page.goto(`http://127.0.0.1:${port}/?loom=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  await page.evaluate(() => window.__hearthloom.autopilot(true));
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'complete', null, { timeout: 90000 });
  await page.waitForTimeout(800);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'complete-1280x720.png') });
  console.log('size-sweep: complete shot captured');

  // Cloth 3: the linked pair, mid-solve.
  await page.goto(`http://127.0.0.1:${port}/?loom=3`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  await page.evaluate(() => window.__hearthloom.toggle(2));
  await page.evaluate(() => window.__hearthloom.toggle(3));
  await page.evaluate(() => window.__hearthloom.throwShuttle('madder'));
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'cloth3-1280x720.png') });
  console.log('size-sweep: cloth 3 shot captured');

  // Cloth 12: the master cloth, mid-solve (two treadle pairs, 8 rows).
  await page.goto(`http://127.0.0.1:${port}/?loom=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  await page.evaluate(() => window.__hearthloom.toggle(0));
  await page.evaluate(() => window.__hearthloom.toggle(4));
  await page.evaluate(() => window.__hearthloom.throwShuttle('madder'));
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  // Row 1 wants mask 001100: drop both treadle pairs, raise threads 2-3.
  await page.evaluate(() => window.__hearthloom.toggle(0));
  await page.evaluate(() => window.__hearthloom.toggle(4));
  await page.evaluate(() => window.__hearthloom.toggle(2));
  await page.evaluate(() => window.__hearthloom.toggle(3));
  await page.evaluate(() => window.__hearthloom.throwShuttle('indigo'));
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'cloth12-1280x720.png') });
  console.log('size-sweep: cloth 12 shot captured');

  // Throw motion sequence (M3): anticipation -> impact -> aftermath.
  // Cloth 1, all threads raised, madder throw; catch the shuttle
  // mid-crossing, at the landing frame, and after the row pops in.
  await page.goto(`http://127.0.0.1:${port}/?loom=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  for (const i of [0, 1, 2, 3]) await page.evaluate((t) => window.__hearthloom.toggle(t), i);
  await page.evaluate(() => window.__hearthloom.throwShuttle('madder'));
  await page.waitForTimeout(150);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'throw-mid-1280x720.png') });
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'throw-land-1280x720.png') });
  await page.waitForTimeout(600);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'throw-after-1280x720.png') });
  console.log('size-sweep: throw motion sequence captured');

  // Fail state: waste the whole budget on cloth 1.
  await page.goto(`http://127.0.0.1:${port}/?loom=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  await page.evaluate(() => { for (let i = 0; i < 10; i++) window.__hearthloom.toggle(0); });
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'gameover', null, { timeout: 10000 });
  await page.waitForTimeout(800);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'fail-1280x720.png') });
  console.log('size-sweep: fail shot captured');

  // How-to at 1920x959 (M1 carry-over: text cut off at this size).
  await page.setViewportSize({ width: 1920, height: 959 });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await page.click('#btn-howto');
  await page.waitForFunction(() => !document.getElementById('howto').classList.contains('hidden'), null, { timeout: 5000 });
  await page.waitForTimeout(600);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'howto-1920x959.png') });
  console.log('size-sweep: how-to 1920x959 shot captured');
  await context.close();

  for (const name of ['menu-1280x720.png', 'gameplay-1280x720.png', 'midplay-1280x720.png', 'complete-1280x720.png', 'cloth3-1280x720.png', 'cloth12-1280x720.png', 'fail-1280x720.png']) {
    fs.copyFileSync(path.join(SHOTS_DIR, name), path.join(DOCS_DIR, name));
  }
  console.log(`size-sweep: docs copies written to ${DOCS_DIR}`);
  if (errors.length > 0) {
    console.error('size-sweep: console/page errors:');
    for (const e of errors) console.error('  ' + e);
    throw new Error(`${errors.length} console/page error(s)`);
  }
  console.log(`size-sweep: PASS — shots in ${SHOTS_DIR} — INSPECT BY EYE at all 3 sizes (no clipped/overlapping elements)`);
} catch (err) {
  console.error('size-sweep: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
