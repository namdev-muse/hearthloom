// Hearthloom v1.0.0 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless browser, and
// asserts the game, by hook and by eye:
//   - the menu renders over a LIVE demo (the solver weaves cloth 1
//     behind the menu — the shed changes and rows land), with no
//     version/engine text anywhere the player can see, one clear
//     primary Play action, and 12 cloth cards
//   - Play starts cloth 1 with the HUD + dye pots + shuttle button;
//     toggling moves a thread ON SCREEN (screen-space asserted)
//   - the autopilot (decision bot) clears cloth 1, the complete
//     screen shows, the best score + rank are saved, cloth 2 unlocks
//   - pause focuses Resume; Enter resumes; keyboard 1 toggles a thread
//   - ?loom=2 / ?loom=3 / ?loom=12 jump straight into those cloths (the playtest
//     path); cloth 12 is the last cloth
//   - feel bundles fire (toggle/throw/weave/fault/unpick/clear/fail/
//     denied/restart counters); a linked-follower toggle, an empty-pot throw
//     and an unpick with nothing woven name their reasons; the HUD
//     turns/dye/score readouts track the run; feel returns to rest;
//     shake/flash/music toggles work; the FPS guard drops DPR to 1
//   - portrait layout fits with HUD visible
//   - zero console errors and zero page errors
//
// Run: node tests/render-check.js (Firefox by default; PW_BROWSER=chromium
// for the headless shell). Screenshot timeouts are 300s under SwiftShader.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'hearthloom-render-check');

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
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
    res.writeHead(404);
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'firefox';
const errors = [];
const failures = [];
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failures.push(name); console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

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

  // --- menu ---------------------------------------------------------------
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`menu console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`menu pageerror: ${String(err)}`));
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const menuText = await page.evaluate(() => document.body.innerText);
  check('menu shows the game title', /HEARTH\s*LOOM/i.test(menuText));
  check('menu has one clear primary Play action', await page.evaluate(() => {
    const b = document.getElementById('btn-play');
    return b && !b.classList.contains('hidden') && b.textContent.includes('Play');
  }));
  check('no version text on the player-facing menu', !/v0\.4\.0|0\.4\.0/.test(menuText), menuText.slice(0, 200));
  check('no engine text on the player-facing menu', !/three\.js|canvas 2d|webgl/i.test(menuText));
  check('menu lists 12 cloths', await page.evaluate(() => window.__hearthloom.cloths().length === 12));
  check('hook reports version 1.0.0', await page.evaluate(() => window.__hearthloom.version === '1.0.0'));
  const demo1 = await page.evaluate(() => window.__hearthloom.info());
  check('live demo exists behind the menu', demo1.rowsTotal === 3 && demo1.clothId === 1, JSON.stringify(demo1));
  await page.waitForTimeout(4500);
  const demo2 = await page.evaluate(() => window.__hearthloom.info());
  check('live demo plays behind the menu (shed moves / rows land / cloth cycles)',
    demo1.mask !== demo2.mask || demo1.rows !== demo2.rows || demo1.clothId !== demo2.clothId,
    `${JSON.stringify(demo1.mask)}/${demo1.rows} -> ${JSON.stringify(demo2.mask)}/${demo2.rows}`);
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'menu-1280x720.png') });
  console.log('render-check: menu shot captured');

  // --- cloth select -------------------------------------------------------
  await page.click('#btn-cloths');
  await page.waitForFunction(() => !document.getElementById('cloths').classList.contains('hidden'), null, { timeout: 5000 });
  await page.waitForTimeout(2500);
  check('cloth select shows 12 cloth cards', await page.evaluate(() => document.querySelectorAll('#cloth-grid .level-card').length === 12));
  check('cloth 1 unlocked, cloths 2-12 locked on a fresh save', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#cloth-grid .level-card')];
    return !cards[0].disabled && cards.slice(1).every((c) => c.disabled);
  }));
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'cloths-1280x720.png') });
  await page.click('#btn-cloths-back');
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'menu', null, { timeout: 5000 });

  // --- play: screen-space toggle + fault + autopilot clear ----------------
  await page.click('#btn-play');
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  check('Play starts cloth 1', await page.evaluate(() => window.__hearthloom.state.clothId === 1));
  check('HUD is visible while playing', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden')));
  check('HUD rows readout starts at Rows 0/3', await page.evaluate(() =>
    document.getElementById('hud-rows').textContent.includes('Rows 0/3')));
  check('HUD turns readout starts at Turns left 10', await page.evaluate(() =>
    document.getElementById('hud-turns').textContent.includes('Turns left 10')));
  check('dye pots + shuttle + unpick controls are visible while playing', await page.evaluate(() =>
    !document.getElementById('controls').classList.contains('hidden') &&
    !document.getElementById('btn-throw').classList.contains('hidden') &&
    document.getElementById('btn-pot-madder').textContent.includes('3')));
  const audio = await page.evaluate(() => window.__hearthloom.audio());
  check('music loop runs after Play (audio live, scheduler on)', audio.hasAudio && audio.musicOn && audio.musicPlaying, JSON.stringify(audio));
  // Screen-space toggle: the heddle eye must move on screen.
  const eye0 = await page.evaluate(() => window.__hearthloom.info().threadScreen[0]);
  const puff = await page.evaluate(() => { window.__hearthloom.toggle(0); return window.__hearthloom.feel().particlesAlive; });
  check('toggle bundle fires its fibre puff in the same frame', puff >= 3, `particlesAlive=${puff}`);
  const eye1 = await page.evaluate(() => window.__hearthloom.info().threadScreen[0]);
  check('screen space: toggling moves the thread ON SCREEN',
    Math.abs(eye1.y - eye0.y) > 10,
    `eye y ${eye0.y.toFixed(0)} -> ${eye1.y.toFixed(0)}`);
  check('HUD turns counter follows the toggle', await page.evaluate(() =>
    document.getElementById('hud-turns').textContent.includes('Turns left 9')));
  // Fault bundle: throw madder with only thread 0 raised — the row
  // cannot match, so it lands as a fault.
  await page.evaluate(() => window.__hearthloom.throwShuttle('madder'));
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  check('fault bundle fired (fault counter + toast names the fault)',
    await page.evaluate(() => window.__hearthloom.feel().fxCounts.fault >= 1 &&
      document.getElementById('hud-toast').textContent.includes('Fault row')));
  check('HUD rows readout counts the fault row', await page.evaluate(() =>
    document.getElementById('hud-rows').textContent.includes('Rows 1/3')));
  await page.evaluate(() => window.__hearthloom.unpick());
  check('unpick bundle fired (unpick counter)', await page.evaluate(() => window.__hearthloom.feel().fxCounts.unpick >= 1));
  check('unpick returns the loom to Rows 0/3', await page.evaluate(() =>
    document.getElementById('hud-rows').textContent.includes('Rows 0/3')));
  const fx1 = await page.evaluate(() => window.__hearthloom.feel());
  check('toggle + throw bundles fired (counters)',
    fx1.fxCounts.toggle >= 1 && fx1.fxCounts.throw >= 1, JSON.stringify(fx1.fxCounts));
  // Restart fresh, weave two rows by hand, then let the autopilot
  // finish the cloth.
  await page.evaluate(() => window.__hearthloom.startCloth(1));
  for (const i of [0, 1, 2, 3]) await page.evaluate((t) => window.__hearthloom.toggle(t), i);
  await page.evaluate(() => window.__hearthloom.throwShuttle('madder'));
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  await page.evaluate(() => window.__hearthloom.throwShuttle('madder'));
  await page.waitForFunction(() => !window.__hearthloom.feel().throwing, null, { timeout: 10000 });
  check('weave bundle fired (weave counter)', await page.evaluate(() => window.__hearthloom.feel().fxCounts.weave >= 2));
  check('HUD rows readout follows the weaves (Rows 2/3)', await page.evaluate(() =>
    document.getElementById('hud-rows').textContent.includes('Rows 2/3')));
  check('HUD turns readout follows the weaves (Turns left 4)', await page.evaluate(() =>
    document.getElementById('hud-turns').textContent.includes('Turns left 4')));
  check('dye pot readout follows the weaves (Madder 1 dip left)', await page.evaluate(() =>
    document.getElementById('btn-pot-madder').textContent.includes('1')));
  check('music lift is 3 with two rows woven (past half: octave + fifth)', await page.evaluate(() => window.__hearthloom.audio().lift === 3));
  check('HUD score runs live while playing (2 clean rows = Score 200)', await page.evaluate(() =>
    document.getElementById('hud-score').textContent.includes('Score 200')));
  await page.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'gameplay-1280x720.png') });
  console.log('render-check: gameplay shot captured');
  await page.evaluate(() => window.__hearthloom.autopilot(true));
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'complete', null, { timeout: 90000 });
  const final = await page.evaluate(() => window.__hearthloom.state);
  check('autopilot (decision bot) clears cloth 1 in the real browser', final.won === true && final.clothId === 1, JSON.stringify(final));
  check('complete screen shows the score', await page.evaluate(() => /Score \d/.test(document.getElementById('complete-score').textContent)));
  check('clear bundle fired (clear counter)', await page.evaluate(() => window.__hearthloom.feel().fxCounts.clear >= 1));
  check('complete screen names the score parts', await page.evaluate(() =>
    /Clear 1000 \+ Rows \d+ \+ Efficiency \d+ = \d+/.test(document.getElementById('complete-parts').textContent)),
    await page.evaluate(() => document.getElementById('complete-parts').textContent));
  check('complete screen shows the clear rank badge', await page.evaluate(() =>
    /^RANK [SAB]$/.test(document.getElementById('complete-rank').textContent.trim())));
  check('best score is saved after the clear', await page.evaluate(() => {
    const s = window.__hearthloom.save;
    return s.best && s.best[1] && s.best[1].score > 0;
  }));
  check('clearing cloth 1 unlocks cloth 2', await page.evaluate(() => window.__hearthloom.save.unlocked >= 2));
  await page.click('#btn-complete-menu');
  await page.waitForFunction(() => window.__hearthloom.state.phase === 'menu', null, { timeout: 5000 });
  await page.waitForTimeout(2500);
  const feelRest = await page.evaluate(() => window.__hearthloom.feel());
  check('feel state returns to rest (trauma 0, timeScale 1, flash 0, zoom 0, tilt 0)',
    feelRest.trauma === 0 && feelRest.timeScale === 1 && feelRest.flashT === 0 && feelRest.zoomT === 0 && feelRest.tilt === 0,
    JSON.stringify(feelRest));
  await context.close();

  // --- pause + fail bundle --------------------------------------------------
  const context2 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page2 = await context2.newPage();
  page2.on('console', (msg) => { if (msg.type() === 'error') errors.push(`pause console: ${msg.text()}`); });
  page2.on('pageerror', (err) => errors.push(`pause pageerror: ${String(err)}`));
  await page2.goto(`http://127.0.0.1:${port}/?loom=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page2.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await page2.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  check('?loom=1 jumps straight into cloth 1', await page2.evaluate(() => window.__hearthloom.state.clothId === 1));
  await page2.evaluate(() => window.__hearthloom.pause());
  await page2.waitForFunction(() => window.__hearthloom.state.phase === 'pause', null, { timeout: 5000 });
  check('pause shows the pause screen with Resume focused', await page2.evaluate(() => document.activeElement && document.activeElement.id === 'btn-resume'));
  await page2.keyboard.press('Enter');
  await page2.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  check('Enter resumes the run', true);
  // Keyboard toggle works (discrete tap: key 1 toggles thread 0).
  await page2.keyboard.press('1');
  await page2.waitForFunction(() => window.__hearthloom.info().mask === 1, null, { timeout: 5000 });
  check('keyboard 1 toggles thread 0', true);
  // Fail bundle: waste the whole budget on toggles.
  await page2.evaluate(() => window.__hearthloom.startCloth(1));
  await page2.evaluate(() => { for (let i = 0; i < 10; i++) window.__hearthloom.toggle(0); });
  // Toggling during the end-of-run delay is denied WITH a named reason.
  const deniedBefore = await page2.evaluate(() => window.__hearthloom.feel().fxCounts.denied);
  check('post-run toggle names its reason (denied counter + Cloth over toast)',
    await page2.evaluate((before) => {
      window.__hearthloom.toggle(1);
      return window.__hearthloom.feel().fxCounts.denied === before + 1 &&
        document.getElementById('hud-toast').textContent.includes('Cloth over');
    }, deniedBefore));
  await page2.waitForFunction(() => window.__hearthloom.state.phase === 'gameover', null, { timeout: 10000 });
  check('fail bundle fired (fail counter + game-over screen names Out of Turns)',
    await page2.evaluate(() => window.__hearthloom.feel().fxCounts.fail >= 1 &&
      !document.getElementById('gameover').classList.contains('hidden') &&
      document.getElementById('gameover-title').textContent === 'Out of Turns'));
  await context2.close();

  // --- ?loom=2 playtest path -------------------------------------------------
  const context3 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page3 = await context3.newPage();
  page3.on('console', (msg) => { if (msg.type() === 'error') errors.push(`cloth2 console: ${msg.text()}`); });
  page3.on('pageerror', (err) => errors.push(`cloth2 pageerror: ${String(err)}`));
  await page3.goto(`http://127.0.0.1:${port}/?loom=2`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page3.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await page3.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  check('?loom=2 jumps straight into cloth 2', await page3.evaluate(() => window.__hearthloom.state.clothId === 2));
  check('cloth 2 has 4 rows', await page3.evaluate(() => window.__hearthloom.info().rowsTotal === 4));
  await page3.evaluate(() => window.__hearthloom.autopilot(true));
  await page3.waitForFunction(() => window.__hearthloom.state.phase === 'complete', null, { timeout: 120000 });
  check('autopilot clears cloth 2 (two dyes)', await page3.evaluate(() => window.__hearthloom.state.won === true));
  check('mid-game complete screen shows Next, titles Cloth Complete', await page3.evaluate(() =>
    !document.getElementById('btn-next').classList.contains('hidden') &&
    document.getElementById('complete-title').textContent === 'Cloth Complete'));
  await page3.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'cloth2-1280x720.png') });
  console.log('render-check: cloth 2 shot captured');
  await context3.close();

  // --- ?loom=3 playtest path + denials ---------------------------------------
  const context4 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page4 = await context4.newPage();
  page4.on('console', (msg) => { if (msg.type() === 'error') errors.push(`cloth3 console: ${msg.text()}`); });
  page4.on('pageerror', (err) => errors.push(`cloth3 pageerror: ${String(err)}`));
  await page4.goto(`http://127.0.0.1:${port}/?loom=3`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page4.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await page4.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  check('?loom=3 jumps straight into cloth 3', await page4.evaluate(() => window.__hearthloom.state.clothId === 3));
  check('cloth 3 has 4 rows', await page4.evaluate(() => window.__hearthloom.info().rowsTotal === 4));
  // Denials name their reasons, never silence.
  check('unpick with nothing woven names its reason (denied counter + toast)', await page4.evaluate(() => {
    window.__hearthloom.unpick();
    return window.__hearthloom.feel().fxCounts.denied >= 1 &&
      document.getElementById('hud-toast').textContent.includes('Nothing woven');
  }));
  check('toggling the linked follower names its reason (denied counter + treadle toast names the driver)', await page4.evaluate(() => {
    window.__hearthloom.toggle(1);
    return window.__hearthloom.feel().fxCounts.denied >= 2 &&
      document.getElementById('hud-toast').textContent.includes('treadle') &&
      document.getElementById('hud-toast').textContent.includes('pull thread 1 instead');
  }));
  check('throwing an empty dye pot names its reason (denied counter + empty toast)', await page4.evaluate(() => {
    window.__hearthloom.selectDye('ochre');
    window.__hearthloom.throwShuttle('ochre');
    return window.__hearthloom.feel().fxCounts.denied >= 3 &&
      document.getElementById('hud-toast').textContent.includes('empty');
  }));
  // The treadle link: toggling driver 0 flips follower 1 on screen.
  const maskBefore = await page4.evaluate(() => window.__hearthloom.info().mask);
  await page4.evaluate(() => window.__hearthloom.toggle(0));
  check('toggling driver 0 flips follower 1 too (mask 0000 -> 0011)',
    await page4.evaluate(() => window.__hearthloom.info().mask === 0b0011), `mask before=${maskBefore}`);
  await page4.evaluate(() => window.__hearthloom.startCloth(3));
  await page4.evaluate(() => window.__hearthloom.autopilot(true));
  await page4.waitForFunction(() => window.__hearthloom.state.phase === 'complete', null, { timeout: 120000 });
  check('autopilot clears cloth 3 (the linked pair)', await page4.evaluate(() => window.__hearthloom.state.won === true));
  check('mid-game complete screen shows Next, titles Cloth Complete', await page4.evaluate(() =>
    !document.getElementById('btn-next').classList.contains('hidden') &&
    document.getElementById('complete-title').textContent === 'Cloth Complete'));
  await page4.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'cloth3-1280x720.png') });
  console.log('render-check: cloth 3 shot captured');
  await context4.close();

  // --- ?loom=12 playtest path (last cloth) -------------------------------
  const context5 = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const page5 = await context5.newPage();
  page5.on('console', (msg) => { if (msg.type() === 'error') errors.push(`cloth12 console: ${msg.text()}`); });
  page5.on('pageerror', (err) => errors.push(`cloth12 pageerror: ${String(err)}`));
  await page5.goto(`http://127.0.0.1:${port}/?loom=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page5.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await page5.waitForFunction(() => window.__hearthloom.state.phase === 'playing', null, { timeout: 5000 });
  check('?loom=12 jumps straight into cloth 12', await page5.evaluate(() => window.__hearthloom.state.clothId === 12));
  check('cloth 12 has 8 rows', await page5.evaluate(() => {
    const i = window.__hearthloom.info();
    return i.rowsTotal === 8 && i.clothId === 12;
  }));
  check('cloth 12 HUD turns readout starts at Turns left 33', await page5.evaluate(() =>
    document.getElementById('hud-turns').textContent.includes('Turns left 33')));
  check('M4 Treadle & Ledger state: both pairs, 2 choice rows, 8 dips, due in 33', await page5.evaluate(() => {
    const o = window.__hearthloom.info().order;
    return o && o.treadles.length === 2 && o.treadles[1].driver === 4 && o.treadles[1].follower === 5 &&
      o.choiceRows === 2 && o.choiceDetail.length === 2 && o.choiceDetail.every((d) => d.colours.length === 2) && o.dipsLeft === 8 && o.turnsLeft === 33 && o.faults === 0;
  }));
  await page5.evaluate(() => window.__hearthloom.autopilot(true));
  await page5.waitForFunction(() => window.__hearthloom.state.phase === 'complete', null, { timeout: 180000 });
  check('autopilot clears cloth 12 (the master cloth, par 30)', await page5.evaluate(() => window.__hearthloom.state.won === true));
  check('last-cloth complete screen hides Next, titles All Cloths Woven', await page5.evaluate(() =>
    document.getElementById('btn-next').classList.contains('hidden') &&
    document.getElementById('complete-title').textContent === 'All Cloths Woven'));
  await page5.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'cloth12-1280x720.png') });
  console.log('render-check: cloth 12 shot captured');
  await context5.close();

  // --- toggles + FPS guard ----------------------------------------------------
  const contextG = await browser.newContext({ viewport: { width: 1280, height: 720 }, timezoneId: 'Asia/Bangkok' });
  const pageG = await contextG.newPage();
  pageG.on('console', (msg) => { if (msg.type() === 'error') errors.push(`fps-guard console: ${msg.text()}`); });
  pageG.on('pageerror', (err) => errors.push(`fps-guard pageerror: ${String(err)}`));
  await pageG.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageG.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await pageG.evaluate(() => window.__hearthloom.setFlash(false));
  check('flash toggle turns flashing off (persisted)', await pageG.evaluate(() => window.__hearthloom.feel().flashEnabled === false && window.__hearthloom.save.settings.flash === false));
  await pageG.evaluate(() => window.__hearthloom.setFlash(true));
  await pageG.evaluate(() => window.__hearthloom.setMusic(false));
  check('music toggle stops the loop', await pageG.evaluate(() => window.__hearthloom.audio().musicPlaying === false));
  await pageG.evaluate(() => window.__hearthloom.setMusic(true));
  const shakeLive = await pageG.evaluate(() => { window.__hearthloom.startCloth(1); window.__hearthloom.toggle(0); return window.__hearthloom.feel(); });
  check('toggle leaves live trauma for the shake-gate probe', shakeLive.trauma > 0, JSON.stringify(shakeLive));
  const noShake = await pageG.evaluate(() => { window.__hearthloom.setShake(0); window.__hearthloom.toggle(1); return window.__hearthloom.feel(); });
  check('shake slider at 0 gates the shake (amplitude 0 while trauma is live)',
    noShake.shakeSetting === 0 && noShake.shakeAmp === 0 && noShake.trauma > 0, JSON.stringify(noShake));
  await pageG.evaluate(() => window.__hearthloom.setTextSize('large'));
  check('large text applies the text-large body class and persists',
    await pageG.evaluate(() => document.body.classList.contains('text-large') && window.__hearthloom.save.settings.textSize === 'large'));
  await pageG.evaluate(() => window.__hearthloom.setContrast(true));
  check('high contrast applies the high-contrast body class and persists',
    await pageG.evaluate(() => document.body.classList.contains('high-contrast') && window.__hearthloom.save.settings.contrast === true));
  await pageG.evaluate(() => { window.__hearthloom.setTextSize('normal'); window.__hearthloom.setContrast(false); window.__hearthloom.setShake(1); });
  check('accessibility toggles switch back off',
    await pageG.evaluate(() => !document.body.classList.contains('text-large') && !document.body.classList.contains('high-contrast')));
  await pageG.evaluate(() => window.__hearthloom.startCloth(1));
  check('HUD resets to full turns + zeroed rows on restart (no stale state)',
    await pageG.evaluate(() => document.getElementById('hud-turns').textContent.includes('Turns left 10') &&
      document.getElementById('hud-rows').textContent.includes('Rows 0/3') &&
      document.getElementById('hud-score').textContent.includes('Score 0')));
  check('restart bundle fires (restart counter + Fresh warp toast)', await pageG.evaluate(() => {
    window.__hearthloom.toggle(0);
    window.__hearthloom.restart();
    return window.__hearthloom.feel().fxCounts.restart >= 1 &&
      document.getElementById('hud-toast').textContent.includes('Fresh warp') &&
      document.getElementById('hud-rows').textContent.includes('Rows 0/3') &&
      document.getElementById('hud-turns').textContent.includes('Turns left 10');
  }));
  await pageG.waitForTimeout(1200);
  check('perf readout names fps and render scale',
    await pageG.evaluate(() => /\d+ fps · render scale [12]x/.test(document.getElementById('perf-readout').textContent)),
    await pageG.evaluate(() => document.getElementById('perf-readout').textContent));
  const backingBefore = await pageG.evaluate(() => {
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    window.dispatchEvent(new Event('resize'));
    return document.getElementById('game').width;
  });
  check('high-DPI backing store starts at 2x', backingBefore === 2560, `canvas width=${backingBefore}`);
  await pageG.evaluate(() => window.__hearthloom.triggerFpsGuard());
  check('FPS guard drops the DPR cap to 1', await pageG.evaluate(() => window.__hearthloom.dprCap === 1));
  const backingAfter = await pageG.evaluate(() => document.getElementById('game').width);
  check('canvas backing store shrinks to 1x after the guard', backingAfter === 1280, `canvas width=${backingAfter}`);
  await contextG.close();

  // --- portrait framing ----------------------------------------------------
  const contextP = await browser.newContext({ viewport: { width: 540, height: 1170 }, timezoneId: 'Asia/Bangkok' });
  const pageP = await contextP.newPage();
  pageP.on('console', (msg) => { if (msg.type() === 'error') errors.push(`portrait console: ${msg.text()}`); });
  pageP.on('pageerror', (err) => errors.push(`portrait pageerror: ${String(err)}`));
  await pageP.goto(`http://127.0.0.1:${port}/?loom=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageP.waitForFunction(() => window.__hearthloom && window.__hearthloom.state.phase === 'playing', null, { timeout: 30000 });
  const portrait = await pageP.evaluate(() => window.__hearthloom.info().layout);
  check('portrait layout is portrait-aware and the loom fits the width',
    portrait.portrait === true && portrait.ox >= 0 && portrait.ox + portrait.gw <= portrait.W + 2 && portrait.cell >= 30,
    JSON.stringify(portrait));
  check('portrait HUD pills are visible (no clipped HUD)',
    await pageP.evaluate(() => {
      const hud = document.getElementById('hud');
      const r = hud.getBoundingClientRect();
      return !hud.classList.contains('hidden') && r.width > 0 && r.top >= 0;
    }));
  await pageP.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'portrait-gameplay.png') });
  console.log('render-check: portrait shot captured');
  await contextP.close();

  // --- how-to at 1920x959 (M1 carry-over: text cut off at this size) -------
  const contextH = await browser.newContext({ viewport: { width: 1920, height: 959 }, timezoneId: 'Asia/Bangkok' });
  const pageH = await contextH.newPage();
  pageH.on('console', (msg) => { if (msg.type() === 'error') errors.push(`howto console: ${msg.text()}`); });
  pageH.on('pageerror', (err) => errors.push(`howto pageerror: ${String(err)}`));
  await pageH.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pageH.waitForFunction(() => window.__hearthloom, null, { timeout: 30000 });
  await pageH.click('#btn-howto');
  await pageH.waitForFunction(() => !document.getElementById('howto').classList.contains('hidden'), null, { timeout: 5000 });
  await pageH.waitForTimeout(600);
  check('how-to panel fits at 1920x959 (no scroll needed, Back button in view)',
    await pageH.evaluate(() => {
      const panel = document.querySelector('#howto .panel');
      const back = document.getElementById('btn-howto-back').getBoundingClientRect();
      return panel.scrollHeight <= panel.clientHeight + 2 && back.bottom <= window.innerHeight && back.top >= 0;
    }), await pageH.evaluate(() => {
      const panel = document.querySelector('#howto .panel');
      return `scrollHeight=${panel.scrollHeight} clientHeight=${panel.clientHeight}`;
    }));
  await pageH.screenshot({ timeout: 300000, path: path.join(SHOTS_DIR, 'howto-1920x959.png') });
  console.log('render-check: how-to shot captured');
  await contextH.close();

  if (errors.length > 0) {
    console.error('render-check: console/page errors:');
    for (const e of errors) console.error('  ' + e);
    failures.push(`${errors.length} console/page error(s)`);
  }
} catch (err) {
  console.error('render-check: FAIL —', err.message);
  failures.push(err.message);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}

if (failures.length > 0) { console.error(`render-check: ${failures.length} failure(s)`); process.exit(1); }
console.log(`render-check: PASS — shots in ${SHOTS_DIR} — INSPECT BY EYE (menu, cloths, gameplay, cloths 2 + 3 + 12)`);
