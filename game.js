// Hearthloom v1.0.0 — game shell (Canvas 2D rendering, screens, feel).
// Pure sim lives in physics.js; this file owns presentation + input.
import {
  VERSION, COLOURS, WEFTS, CLOTHS, clothById, startRun, createRun,
  toggle, throwShuttle, unpick, solveFrom, rankFor, rowsWoven, rowsOk,
  faultsPending, wovenRow, driverOf, orderStatus,
} from './physics.js';

const SAVE_KEY = 'hearthloom-save-v1';
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function defaultSave() {
  return {
    version: 1,
    best: {},
    unlocked: 1,
    settings: { volume: 0.8, shake: 1, music: true, sfx: true, flash: true, muted: false, textSize: 'normal', contrast: false },
  };
}
function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const s = JSON.parse(raw);
    const d = defaultSave();
    return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
  } catch { return defaultSave(); }
}
const save = loadSave();
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}

// ------------------------------------------------------------------ audio
let audioCtx = null;
let masterGain = null;
let musicTimer = null;
let musicStep = 0;
const audioState = { hasAudio: false, musicOn: false, musicPlaying: false };

function ensureAudio() {
  if (audioCtx) {
    // resume() returns a promise that can reject if the page
    // navigates mid-resume — swallow it so it never surfaces as
    // an unhandled console error (tail-check caught this race).
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = save.settings.muted ? 0 : save.settings.volume;
    masterGain.connect(audioCtx.destination);
    audioState.hasAudio = true;
  } catch { audioCtx = null; }
}
function tone(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo = null) {
  if (!audioCtx || !save.settings.sfx || save.settings.muted) return;
  const t = audioCtx.currentTime + when;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + dur + 0.05);
}
const sfx = {
  tick() { tone(1200, 0.05, 'square', 0.05); },
  toggle() { tone(340, 0.07, 'square', 0.14); tone(180, 0.06, 'triangle', 0.12, 0.03); }, // wooden clack
  throwSfx() { tone(520, 0.22, 'sine', 0.12, 0, 180); tone(900, 0.12, 'triangle', 0.06, 0.02, 1400); }, // shuttle whoosh
  weave() { tone(260, 0.1, 'triangle', 0.16); tone(392, 0.14, 'sine', 0.14, 0.05); },
  fault() { tone(140, 0.25, 'sawtooth', 0.2, 0, 70); tone(90, 0.3, 'square', 0.14, 0.05, 50); }, // low thud
  unpick() { tone(420, 0.16, 'triangle', 0.14, 0, 160); },
  denied() { tone(160, 0.16, 'sawtooth', 0.14); },
  restart() { tone(300, 0.18, 'triangle', 0.14, 0, 520); tone(520, 0.14, 'sine', 0.1, 0.08); }, // fresh warp sweep
  win() { [392, 494, 587, 784].forEach((f, i) => tone(f, 0.24, 'triangle', 0.18, i * 0.09)); },
  lose() { tone(220, 0.3, 'sawtooth', 0.16); tone(147, 0.4, 'sawtooth', 0.14, 0.12); },
};
// Warm hearth-side chords; the lift rises as rows are woven:
// 1 = no rows yet, 2 = under half woven, 3 = past half (octave up +
// a quiet fifth joins), 4 = cloth complete (a third joins too).
const CHORDS = [[196, 246.9, 293.7], [174.6, 220, 261.6], [146.8, 196, 246.9], [164.8, 220, 261.6]];
function musicLift() {
  const run = state.run || state.demoRun;
  const rows = run ? rowsWoven(run) : 0;
  if (rows === 0) return 1;
  const frac = rows / run.cloth.rows;
  if (frac >= 1) return 4;
  if (frac >= 0.5) return 3;
  return 2;
}
function musicNote(freq, vol, dur = 0.5) {
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + dur + 0.05);
}
function musicTick() {
  if (!audioCtx || !save.settings.music || save.settings.muted) return;
  const chord = CHORDS[Math.floor(musicStep / 4) % CHORDS.length];
  const lift = musicLift();
  const note = chord[musicStep % chord.length] * (lift >= 3 ? 2 : 1);
  musicNote(note, 0.05);
  if (lift >= 3) musicNote(note * 1.5, 0.025); // the fifth joins past half
  if (lift >= 4) musicNote(note * 1.25, 0.02); // the third joins on the last row
  musicStep++;
}
function setMusic(on) {
  save.settings.music = on;
  audioState.musicOn = on;
  if (on && audioCtx && !musicTimer) {
    musicTimer = setInterval(musicTick, 280);
    audioState.musicPlaying = true;
  } else if (!on && musicTimer) {
    clearInterval(musicTimer);
    musicTimer = null;
    audioState.musicPlaying = false;
  }
  persist();
}

// ------------------------------------------------------------------ state
const state = {
  phase: 'menu', // menu | cloths | howto | settings | playing | pause | complete | gameover
  clothId: 1,
  run: null,
  demoRun: null,
  demoCloth: 1,
  demoTimer: 0,
  demoWeft: 'madder',
  selectedWeft: 'madder',
  shuttleSide: -1, // -1: shuttle rests left, 1: rests right (alternates per throw)
  autopilot: false,
  autopilotTimer: 0,
  autopilotPath: [],
  done: false,
  won: false,
  sessionUnlock: false,
};
const feel = {
  trauma: 0, timeScale: 1, slowMoT: 0, hitStopT: 0,
  flashT: 0, flashMax: 0, flashColor: '255,255,255', zoomT: 0,
  particles: [], pops: [], shockwaves: [],
  throwAnim: null, // { t, dur, dir, weft, row } — shuttle crossing the fell line
  hoverThread: -1,
  // Cumulative feedback-bundle counters: every game event fires its
  // bundle within the same frame as the input (or, for weave/fault,
  // the frame the shuttle finishes crossing); the render check
  // asserts these move so no event can silently go dead.
  fxCounts: { toggle: 0, throw: 0, weave: 0, fault: 0, unpick: 0, clear: 0, fail: 0, denied: 0, restart: 0 },
};
let dprCap = 2;
let fpsLowT = 0;
let fpsFrames = 0;
let fpsTime = 0;
let fpsShown = 0;

const $ = (id) => document.getElementById(id);
const screens = ['menu', 'cloths', 'howto', 'settings', 'pause', 'complete', 'gameover'];
function showScreen(name) {
  for (const s of screens) $(s).classList.toggle('hidden', s !== name);
  const inRun = state.phase === 'playing' || state.phase === 'pause';
  $('hud').classList.toggle('hidden', !inRun);
  $('controls').classList.toggle('hidden', !(name === null || state.phase === 'playing'));
  if (name === 'menu') refreshMenu();
  if (name === 'cloths') refreshCloths();
  const focusMap = { menu: 'btn-play', cloths: null, howto: 'btn-howto-back', settings: 'btn-settings-back', pause: 'btn-resume', complete: 'btn-next', gameover: 'btn-retry' };
  const f = focusMap[name];
  if (f) { const el = $(f); if (el) el.focus(); }
  if (name === 'cloths') {
    const first = document.querySelector('#cloth-grid .level-card:not(:disabled)');
    if (first) first.focus();
    const panel = document.querySelector('#cloths .panel');
    if (panel) panel.scrollTop = 0;
  }
}

function toast(msg, ms = 2200) {
  const el = $('hud-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}
function clearTransient() {
  $('hud-toast').classList.add('hidden');
  clearTimeout(toast._t);
  feel.pops.length = 0;
  feel.throwAnim = null;
}

function refreshMenu() {
  const cleared = Object.keys(save.best).length;
  $('menu-best').textContent = cleared > 0 ? `${cleared} cloth${cleared === 1 ? '' : 's'} woven` : 'No cloths woven yet — Play starts Cloth 1.';
}
function refreshCloths() {
  const grid = $('cloth-grid');
  grid.innerHTML = '';
  for (const c of CLOTHS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'level-card';
    const locked = c.id > save.unlocked && !state.sessionUnlock;
    b.disabled = locked;
    const best = save.best[c.id];
    // Woven stripe header: the cloth's own first pattern row.
    const stripe = c.pattern[0].map((cell) =>
      COLOURS[Array.isArray(cell) ? cell[0] : cell]).join(',');
    b.innerHTML = `<span class="card-stripe" style="background:linear-gradient(90deg,${stripe.split(',').map((col, i, a) =>
      `${col} ${(i / a.length) * 100}% ${((i + 1) / a.length) * 100}%`).join(',')})"></span>` +
      `<span class="card-name">${c.id}. ${c.name}</span>` +
      (locked ? '<span class="card-best">Locked</span>' :
        best ? `<span class="card-best">Best ${best.score}</span><span class="card-rank rank-${best.rank}">RANK ${best.rank}</span>` :
        '<span class="card-best">Not woven</span>');
    b.addEventListener('click', () => { sfx.tick(); startCloth(c.id); });
    b.addEventListener('mouseenter', () => sfx.tick());
    grid.appendChild(b);
  }
}

// ------------------------------------------------------------------ run control
function beginRun(run) {
  state.run = run;
  state.clothId = run.cloth.id;
  state.phase = 'playing';
  state.done = false;
  state.won = false;
  state.autopilotPath = [];
  state.autopilotTimer = 0;
  state.selectedWeft = 'madder';
  state.shuttleSide = -1;
  clearTransient();
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('controls').classList.remove('hidden');
  updateHud();
  toast(run.cloth.hint, 3400);
  if (save.settings.music) setMusic(true);
}

function startCloth(id) {
  ensureAudio();
  const run = startRun(id);
  if (!run) return;
  beginRun(run);
}

function restartCurrent() {
  startCloth(state.clothId);
  // Restart bundle: a fresh-warp sweep + toast, so restarting reads
  // as an action, not a silent reset.
  feel.fxCounts.restart++;
  sfx.restart();
  feel.trauma = Math.min(1, feel.trauma + 0.05);
  toast(`Fresh warp — ${state.run.cloth.name} again.`, 2200);
}

const FAIL_TITLES = { budget: 'Out of Turns' };
function fireFailBundle(run) {
  feel.fxCounts.fail++;
  sfx.lose();
  feel.trauma = Math.min(1, feel.trauma + 0.6);
  feel.flashColor = '166,58,46';
  feel.flashT = save.settings.flash ? 0.35 : 0;
  feel.flashMax = 0.35;
  const layout = computeLayout(run.cloth);
  burst(layout.loomCx, layout.fellY + layout.rowH, '#a63a2e', 24);
  feel.pops.push({ x: layout.loomCx, y: layout.fellY - layout.rowH, text: 'OUT OF TURNS', t: 0 });
  if (run.score > 0) feel.pops.push({ x: layout.loomCx, y: layout.fellY - layout.rowH * 2, text: '+' + run.score, t: 0 });
}
function endRun() {
  const run = state.run;
  if (!run) return;
  state.done = true;
  state.won = run.phase === 'won';
  if (run.phase === 'won') {
    const rank = rankFor(run);
    const prev = save.best[run.cloth.id];
    if (!prev || run.score > prev.score) {
      save.best[run.cloth.id] = { score: run.score, turns: run.turns, rank };
    }
    if (run.cloth.id >= save.unlocked) save.unlocked = Math.min(CLOTHS.length, run.cloth.id + 1);
    persist();
    // Clear bundle: hit-stop + slow-mo + flash + zoom + shockwave
    // ring + ember bursts on every woven row + the score as a pop.
    feel.fxCounts.clear++;
    sfx.win();
    feel.hitStopT = 0.12;
    feel.slowMoT = 0.5;
    feel.flashColor = '255,255,255';
    feel.flashT = save.settings.flash ? 0.4 : 0;
    feel.flashMax = 0.4;
    feel.zoomT = 0.4;
    const layout = computeLayout(run.cloth);
    feel.shockwaves.push({ x: layout.loomCx, y: layout.fellY + layout.rowH * 1.5, t: 0, life: 0.6 });
    for (let r = 0; r < run.rows.length; r++) {
      burst(layout.loomCx, layout.fellY + r * layout.rowH, '#c08a2d', 10);
    }
    feel.pops.push({ x: layout.loomCx, y: layout.fellY - layout.rowH, text: '+' + run.score, t: 0 });
    setTimeout(() => {
      if (state.phase !== 'playing' || state.run !== run) return;
      state.phase = 'complete';
      const isLast = run.cloth.id >= CLOTHS.length;
      $('complete-title').textContent = isLast ? 'All Cloths Woven' : 'Cloth Complete';
      $('complete-rank').textContent = 'RANK ' + rank;
      $('complete-rank').className = 'rank-' + rank;
      $('complete-score').textContent = 'Score ' + run.score;
      $('complete-detail').textContent = `${run.cloth.name} woven in ${run.turns} turns (par ${run.cloth.par})`;
      const parts = run.scoreParts;
      $('complete-parts').textContent = parts
        ? `Clear ${parts.clear} + Rows ${parts.rows} + Efficiency ${parts.efficiency} = ${run.score}`
        : '';
      $('btn-next').classList.toggle('hidden', isLast);
      $('btn-next').disabled = isLast;
      $('btn-next').textContent = 'Next Cloth';
      showScreen('complete');
      if (isLast) $('btn-complete-menu').focus();
    }, 1500);
  } else {
    fireFailBundle(run);
    setTimeout(() => {
      if (state.phase !== 'playing' || state.run !== run) return;
      state.phase = 'gameover';
      $('gameover-title').textContent = FAIL_TITLES[run.failReason] || 'Cloth Failed';
      $('gameover-detail').textContent = `${run.cloth.name}: no turns left — ${rowsOk(run)}/${run.cloth.rows} rows woven clean. Score ${run.score}.`;
      $('btn-retry').textContent = 'Try Again';
      showScreen('gameover');
    }, 1200);
  }
}

function quitToMenu() {
  state.phase = 'menu';
  state.run = null;
  state.autopilot = false;
  clearTransient();
  showScreen('menu');
}

function formatWeft(c) {
  return c.charAt(0).toUpperCase() + c.slice(1);
}
function updateHud() {
  const run = state.run;
  if (!run) return;
  // HUD shows current cloth state only (Tide lesson).
  $('hud-cloth').textContent = `Cloth ${run.cloth.id}: ${run.cloth.name}`;
  $('hud-rows').textContent = `Rows ${rowsWoven(run)}/${run.cloth.rows}`;
  const left = run.cloth.budget - run.turns;
  $('hud-turns').textContent = `Turns left ${left}`;
  const fill = $('hud-turns-fill');
  fill.style.width = `${Math.max(0, (left / run.cloth.budget) * 100)}%`;
  fill.classList.toggle('low', left <= 2);
  $('hud-weft').textContent = `Weft: ${formatWeft(state.selectedWeft)}`;
  // Running score: clean rows are worth 100 each, so the HUD tally
  // tracks the Rows part of the final score while the cloth is live;
  // the final Clear + Efficiency parts land at the win.
  $('hud-score').textContent = `Score ${run.phase === 'playing' ? rowsOk(run) * 100 : run.score}`;
  for (const c of WEFTS) {
    const btn = $('btn-pot-' + c);
    const dips = run.dye[c] || 0;
    btn.querySelector('.pot-dips').textContent = dips;
    btn.classList.toggle('selected', state.selectedWeft === c);
    btn.classList.toggle('empty', dips <= 0);
    // Dye level in the pot: dips left against the cloth's starting dips.
    const start = run.cloth.dye[c] || 0;
    btn.style.setProperty('--fill', start > 0 ? `${Math.round((dips / start) * 100)}%` : '0%');
  }
}

// ------------------------------------------------------------------ input
function selectDye(colour) {
  if (!WEFTS.includes(colour)) return;
  state.selectedWeft = colour;
  sfx.tick();
  updateHud();
}

function tryToggle(i) {
  const run = state.run;
  if (!run || state.phase !== 'playing') return false;
  const ok = toggle(run, i);
  if (!ok) {
    feel.fxCounts.denied++;
    sfx.denied();
    feel.trauma = Math.min(1, feel.trauma + 0.05); // denied inputs thud, never vanish
    // Every denied toggle names its reason — never silence
    // (Tide lesson). Covers the end-of-run delay too. A linked
    // follower names the driver to pull instead.
    if (run.deniedReason === 'linked') {
      const d = driverOf(run.cloth, i);
      toast(d >= 0 ? `Thread ${i + 1} is tied to its treadle — pull thread ${d + 1} instead.`
        : `Thread ${i + 1} is tied to its treadle.`);
    }
    else if (run.deniedReason === 'budget') toast('No turns left.');
    else if (run.phase !== 'playing') toast('Cloth over.');
    else toast('That thread is not on the loom.');
    return false;
  }
  // Toggle bundle: wooden clack + micro-shake + a fibre puff at
  // the thread's heddle eye, all in the same frame as input.
  feel.fxCounts.toggle++;
  sfx.toggle();
  feel.trauma = Math.min(1, feel.trauma + 0.08);
  const layout = computeLayout(run.cloth);
  const eye = threadEye(layout, i, run.mask);
  burst(eye.x, eye.y, '#e8dcc3', 5);
  for (const [driver, follower] of run.cloth.links) {
    if (run.lastToggle && run.lastToggle.thread === driver) {
      const fEye = threadEye(layout, follower, run.mask);
      burst(fEye.x, fEye.y, '#c08a2d', 4);
    }
  }
  updateHud();
  if (run.phase !== 'playing') endRun();
  return true;
}

function tryThrow(colour) {
  const run = state.run;
  if (!run || state.phase !== 'playing') return false;
  const weft = colour || state.selectedWeft;
  const ok = throwShuttle(run, weft);
  if (!ok) {
    feel.fxCounts.denied++;
    sfx.denied();
    feel.trauma = Math.min(1, feel.trauma + 0.05); // denied inputs thud, never vanish
    if (run.deniedReason === 'dye') toast(`The ${weft} pot is empty.`);
    else if (run.deniedReason === 'budget') toast('No turns left.');
    else if (run.rows.length >= run.cloth.rows) toast('Cloth fully woven — unpick the fault row to fix it.');
    else if (run.phase !== 'playing') toast('Cloth over.');
    else toast('Cannot throw the shuttle now.');
    return false;
  }
  // Throw bundle: whoosh + shuttle crossing the fell line + a
  // fibre puff at the shed. The weave/fault bundle fires when the
  // shuttle finishes crossing (see the frame loop).
  feel.fxCounts.throw++;
  sfx.throwSfx();
  feel.trauma = Math.min(1, feel.trauma + 0.08);
  const dir = state.shuttleSide;
  state.shuttleSide = -state.shuttleSide;
  feel.throwAnim = { t: 0, dur: 0.45, dir, weft, row: run.lastThrow.row, ok: run.lastThrow.ok };
  const layout = computeLayout(run.cloth);
  burst(layout.loomCx, layout.fellY, COLOURS[weft], 6);
  updateHud();
  if (run.phase !== 'playing') endRun();
  return true;
}

// The weave/fault bundle: fired the frame the shuttle finishes
// crossing, so the burst/pop lands exactly where the row lands.
function fireWeaveBundle(run, row) {
  const layout = computeLayout(run.cloth);
  const y = layout.fellY + row * layout.rowH + layout.rowH / 2;
  if (run.rows[row] && run.rows[row].ok) {
    feel.fxCounts.weave++;
    sfx.weave();
    feel.trauma = Math.min(1, feel.trauma + 0.06);
    burst(layout.loomCx, y, '#c08a2d', 10);
    feel.pops.push({ x: layout.loomCx, y: y - layout.rowH, text: '+100', t: 0 });
  } else {
    feel.fxCounts.fault++;
    sfx.fault();
    feel.trauma = Math.min(1, feel.trauma + 0.5);
    feel.flashColor = '166,58,46';
    feel.flashT = save.settings.flash ? 0.3 : 0;
    feel.flashMax = 0.3;
    burst(layout.loomCx, y, '#a63a2e', 18);
    feel.pops.push({ x: layout.loomCx, y: y - layout.rowH, text: 'FAULT', t: 0 });
    toast('Fault row — unpick it to fix the cloth.');
  }
}

function tryUnpick() {
  const run = state.run;
  if (!run || state.phase !== 'playing') return false;
  const ok = unpick(run);
  if (!ok) {
    feel.fxCounts.denied++;
    sfx.denied();
    feel.trauma = Math.min(1, feel.trauma + 0.05); // denied inputs thud, never vanish
    if (run.deniedReason === 'unpick') toast('Nothing woven to unpick yet.');
    else if (run.deniedReason === 'budget') toast('No turns left.');
    else if (run.phase !== 'playing') toast('Cloth over.');
    else toast('Cannot unpick now.');
    return false;
  }
  // Unpick bundle: rip-down sound + loose-fibre puff + small shake.
  feel.fxCounts.unpick++;
  sfx.unpick();
  feel.trauma = Math.min(1, feel.trauma + 0.1);
  const layout = computeLayout(run.cloth);
  burst(layout.loomCx, layout.fellY + (run.lastUnpick.row) * layout.rowH, '#e8dcc3', 8);
  feel.pops.push({ x: layout.loomCx, y: layout.fellY - layout.rowH, text: 'UNPICKED', t: 0 });
  updateHud();
  if (run.phase !== 'playing') endRun();
  return true;
}

window.addEventListener('keydown', (ev) => {
  ensureAudio();
  const k = ev.key;
  if (k === 'm' || k === 'M') {
    save.settings.muted = !save.settings.muted;
    if (masterGain) masterGain.gain.value = save.settings.muted ? 0 : save.settings.volume;
    persist();
    return;
  }
  if (state.phase === 'playing') {
    if (k === 'p' || k === 'P' || k === 'Escape') { pauseGame(); return; }
    if (k === 'r' || k === 'R') { restartCurrent(); return; }
    if (k === 'u' || k === 'U') { tryUnpick(); return; }
    if (k === ' ') { ev.preventDefault(); tryThrow(); return; }
    if (k === 'q' || k === 'Q') { selectDye('madder'); return; }
    if (k === 'w' || k === 'W') { selectDye('indigo'); return; }
    if (k === 'e' || k === 'E') { selectDye('ochre'); return; }
    if (ev.repeat) return; // discrete taps only — never a hold
    const n = parseInt(k, 10);
    if (n >= 1 && n <= 6) { tryToggle(n - 1); return; }
  } else if (state.phase === 'pause' && (k === 'p' || k === 'P' || k === 'Escape' || k === 'Enter')) {
    resumeGame();
  }
});

function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'pause';
  showScreen('pause');
}
function resumeGame() {
  if (state.phase !== 'pause') return;
  state.phase = 'playing';
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('controls').classList.remove('hidden');
}

// Canvas clicks toggle threads (discrete taps, never holds).
canvas.addEventListener('click', (ev) => {
  ensureAudio();
  if (state.phase !== 'playing' || !state.run) return;
  const layout = computeLayout(state.run.cloth);
  const x = ev.clientX * (canvas.width / window.innerWidth);
  const y = ev.clientY * (canvas.height / window.innerHeight);
  for (let i = 0; i < state.run.cloth.cols; i++) {
    const tx = layout.threadX(i);
    // Tap target spans the full half-gap either side, so the whole
    // thread column is tappable (M3: small targets were a carry-over).
    if (Math.abs(x - tx) <= layout.threadGap * 0.5 &&
        y >= layout.topBeamY - 30 && y <= layout.clothBottom + 10) {
      tryToggle(i);
      return;
    }
  }
});
canvas.addEventListener('mousemove', (ev) => {
  if (state.phase !== 'playing' || !state.run) { feel.hoverThread = -1; return; }
  const layout = computeLayout(state.run.cloth);
  const x = ev.clientX * (canvas.width / window.innerWidth);
  const y = ev.clientY * (canvas.height / window.innerHeight);
  feel.hoverThread = -1;
  for (let i = 0; i < state.run.cloth.cols; i++) {
    const tx = layout.threadX(i);
    if (Math.abs(x - tx) <= layout.threadGap * 0.5 &&
        y >= layout.topBeamY - 30 && y <= layout.clothBottom + 10) {
      feel.hoverThread = i;
      return;
    }
  }
});

// Buttons (hover tick + press feedback via CSS).
function bind(id, fn) {
  const el = $(id);
  el.addEventListener('click', () => { ensureAudio(); sfx.tick(); fn(); });
  el.addEventListener('mouseenter', () => sfx.tick());
}
bind('btn-play', () => startCloth(Math.min(save.unlocked, CLOTHS.length)));
bind('btn-cloths', () => { state.phase = 'cloths'; showScreen('cloths'); });
bind('btn-howto', () => { state.phase = 'howto'; showScreen('howto'); });
bind('btn-settings', () => { state.phase = 'settings'; showScreen('settings'); });
bind('btn-cloths-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-howto-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-settings-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-pause', () => pauseGame());
bind('btn-resume', () => resumeGame());
bind('btn-restart', () => restartCurrent());
bind('btn-quit', () => quitToMenu());
bind('btn-next', () => startCloth(Math.min(state.clothId + 1, CLOTHS.length)));
bind('btn-complete-menu', () => quitToMenu());
bind('btn-retry', () => startCloth(state.clothId));
bind('btn-gameover-menu', () => quitToMenu());
// Dye pots: choosing a pot is free.
for (const c of WEFTS) {
  $('btn-pot-' + c).addEventListener('click', () => { ensureAudio(); selectDye(c); });
}
// Shuttle + unpick: discrete taps (click), never holds.
$('btn-throw').addEventListener('click', () => { ensureAudio(); tryThrow(); });
$('btn-unpick').addEventListener('click', () => { ensureAudio(); tryUnpick(); });
$('btn-throw').addEventListener('mouseenter', () => sfx.tick());
$('btn-unpick').addEventListener('mouseenter', () => sfx.tick());

// Settings wiring.
function applySettings() {
  const s = save.settings;
  $('set-volume').value = Math.round(s.volume * 100);
  $('set-shake').value = Math.round(s.shake * 100);
  $('set-music').checked = s.music;
  $('set-sfx').checked = s.sfx;
  $('set-flash').checked = s.flash;
  $('set-textlarge').checked = s.textSize === 'large';
  $('set-contrast').checked = s.contrast;
  document.body.classList.toggle('text-large', s.textSize === 'large');
  document.body.classList.toggle('high-contrast', s.contrast);
  if (masterGain) masterGain.gain.value = s.muted ? 0 : s.volume;
}
$('set-volume').addEventListener('input', (e) => { save.settings.volume = e.target.value / 100; applySettings(); persist(); });
$('set-shake').addEventListener('input', (e) => { save.settings.shake = e.target.value / 100; persist(); });
$('set-music').addEventListener('change', (e) => setMusic(e.target.checked));
$('set-sfx').addEventListener('change', (e) => { save.settings.sfx = e.target.checked; persist(); });
$('set-flash').addEventListener('change', (e) => { save.settings.flash = e.target.checked; persist(); });
$('set-textlarge').addEventListener('change', (e) => { save.settings.textSize = e.target.checked ? 'large' : 'normal'; applySettings(); persist(); });
$('set-contrast').addEventListener('change', (e) => { save.settings.contrast = !!e.target.checked; applySettings(); persist(); });

// ------------------------------------------------------------------ particles
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 20 + Math.random() * 110;
    feel.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20,
      t: 0, life: 0.4 + Math.random() * 0.4, color,
    });
  }
  if (feel.particles.length > 400) feel.particles.splice(0, feel.particles.length - 400);
}

// ------------------------------------------------------------------ layout + render
function computeLayout(cloth) {
  const W = canvas.width;
  const H = canvas.height;
  const portrait = H > W;
  const menuMode = state.phase === 'menu' || state.phase === 'cloths' || state.phase === 'howto' || state.phase === 'settings';
  if (!portrait) {
    const bookW = Math.min(464, Math.floor(W * 0.285));
    const bookX = W - bookW - 24;
    const bookY = Math.round(H * 0.105);
    const bookH = Math.round(H * 0.70);
    const loomW = bookX - 48;
    const loomCx = 24 + loomW / 2;
    const threadGap = Math.min(Math.round(H * 0.17), Math.floor(loomW / (cloth.cols + 1.2)));
    const topBeamY = Math.round(H * 0.25);
    const fellY = Math.round(H * 0.485);
    const rowH = Math.min(Math.round(H * 0.075), Math.floor((H * 0.30) / cloth.rows));
    const clothBottom = fellY + cloth.rows * rowH;
    return {
      W, H, portrait, menuMode, bookW, bookX, bookY, bookH,
      loomCx, threadGap, topBeamY, fellY, rowH, clothBottom,
      threadX: (i) => loomCx + (i - (cloth.cols - 1) / 2) * threadGap,
      cell: threadGap, ox: loomCx - (threadGap * cloth.cols) / 2, oy: topBeamY,
      gw: threadGap * cloth.cols, gh: clothBottom - topBeamY,
    };
  }
  // Portrait: loom on top, pattern book as a strip below it.
  const loomCx = W / 2;
  const threadGap = Math.min(84, Math.floor(W / (cloth.cols + 1.2)));
  const topBeamY = Math.round(H * 0.30);
  const fellY = Math.round(H * 0.46);
  const rowH = Math.min(48, Math.floor((H * 0.14) / cloth.rows));
  const clothBottom = fellY + cloth.rows * rowH;
  const bookW = W - 32;
  const bookX = 16;
  const bookY = clothBottom + 40;
  const bookH = Math.min(360, Math.max(150, H - bookY - 190));
  return {
    W, H, portrait, menuMode, bookW, bookX, bookY, bookH,
    loomCx, threadGap, topBeamY, fellY, rowH, clothBottom,
    threadX: (i) => loomCx + (i - (cloth.cols - 1) / 2) * threadGap,
    cell: threadGap, ox: loomCx - (threadGap * cloth.cols) / 2, oy: topBeamY,
    gw: threadGap * cloth.cols, gh: clothBottom - topBeamY,
  };
}

// The heddle eye of a thread: raised threads sit higher on the loom
// (and brighter) — toggling moves the eye on screen by 28px.
function threadEye(layout, i, mask) {
  const raised = (mask & (1 << i)) !== 0;
  return { x: layout.threadX(i), y: raised ? layout.fellY - 46 : layout.fellY - 18, raised };
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);

function drawMiniCloth(x, y, w, h, cloth, rank) {
  const cw = w / cloth.cols;
  const ch = h / cloth.rows;
  // Hanging string + peg, then the cloth with a woven checker.
  ctx.strokeStyle = 'rgba(232,220,195,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x + 3, y); ctx.lineTo(x + w / 2, y - 7); ctx.lineTo(x + w - 3, y); ctx.stroke();
  ctx.fillStyle = '#c08a2d';
  ctx.beginPath(); ctx.arc(x + w / 2, y - 7, 2.6, 0, Math.PI * 2); ctx.fill();
  for (let r = 0; r < cloth.rows; r++) {
    for (let c = 0; c < cloth.cols; c++) {
      const cell = cloth.pattern[r][c];
      ctx.fillStyle = Array.isArray(cell) ? COLOURS[cell[0]] : COLOURS[cell];
      ctx.fillRect(x + c * cw, y + r * ch, cw - 1, ch - 1);
      if ((r + c) % 2 === 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(x + c * cw, y + r * ch + ch / 2, cw - 1, ch / 2 - 1);
      }
    }
  }
  ctx.strokeStyle = '#6b4a2f';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  // Fringe along the bottom edge.
  ctx.strokeStyle = 'rgba(232,220,195,0.7)';
  ctx.lineWidth = 1;
  for (let fx = x + 2; fx < x + w - 1; fx += 4) {
    ctx.beginPath(); ctx.moveTo(fx, y + h); ctx.lineTo(fx, y + h + 4); ctx.stroke();
  }
  if (rank) {
    // Rank badge INSIDE the tile (M4: labels below were clipped).
    const bs = Math.max(13, Math.round(h * 0.34));
    ctx.fillStyle = 'rgba(36,26,18,0.88)';
    ctx.beginPath(); ctx.arc(x + w - bs / 2 - 1, y + h - bs / 2 - 1, bs / 2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c08a2d'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = '#e8b64c';
    ctx.font = `900 ${Math.round(bs * 0.72)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText(rank, x + w - bs / 2 - 1, y + h - bs / 2 - 1 + bs * 0.26);
  }
}

// Deterministic speckle hash for procedural texture (no Math.random
// in a render path that must look identical frame to frame).
function hash01(n) {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// Warp-vs-weft marks (M5 readability): a cell where the WARP shows
// carries vertical thread stripes; a cell where the WEFT shows
// carries horizontal ones — dyed warp can never be misread as weft
// of the same colour again, at any size.
function warpStripes(x, y, w, h) {
  ctx.strokeStyle = 'rgba(20,12,6,0.45)';
  ctx.lineWidth = Math.max(1, w * 0.09);
  for (const f of [0.28, 0.5, 0.72]) {
    ctx.beginPath(); ctx.moveTo(x + w * f, y + 1); ctx.lineTo(x + w * f, y + h - 1); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,244,214,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x + w * 0.39, y + 1); ctx.lineTo(x + w * 0.39, y + h - 1); ctx.stroke();
}
function weftStripes(x, y, w, h) {
  ctx.strokeStyle = 'rgba(20,12,6,0.28)';
  ctx.lineWidth = Math.max(1, h * 0.08);
  for (const f of [0.33, 0.66]) {
    ctx.beginPath(); ctx.moveTo(x + 1, y + h * f); ctx.lineTo(x + w - 1, y + h * f); ctx.stroke();
  }
}

function drawPatternBook(layout, run) {
  const { bookX, bookY, bookW, bookH, portrait } = layout;
  const cloth = run.cloth;
  const u = portrait ? Math.min(bookW, 580) : bookW; // font scale cap (portrait book is wide)
  // Timber-framed parchment panel: fibre speckle, dye-stain blotches,
  // a stitched inner border and corner rivets — a weaver's book,
  // not a card.
  const parch = ctx.createLinearGradient(bookX, bookY, bookX, bookY + bookH);
  parch.addColorStop(0, '#efe3c8');
  parch.addColorStop(0.6, '#e8dcc3');
  parch.addColorStop(1, '#ddc9a4');
  ctx.fillStyle = parch;
  ctx.strokeStyle = '#5a3d24';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(bookX, bookY, bookW, bookH, 10);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(bookX, bookY, bookW, bookH, 10); ctx.clip();
  for (let i = 0; i < 130; i++) {
    const px = bookX + hash01(i * 3 + 1) * bookW;
    const py = bookY + hash01(i * 3 + 2) * bookH;
    ctx.fillStyle = i % 5 === 0 ? 'rgba(166,58,46,0.10)' : 'rgba(107,74,47,0.13)';
    ctx.fillRect(px, py, 1 + hash01(i) * 5, 1.2);
  }
  const stain = ctx.createRadialGradient(bookX + bookW * 0.86, bookY + bookH * 0.9, 2,
    bookX + bookW * 0.86, bookY + bookH * 0.9, bookW * 0.34);
  stain.addColorStop(0, 'rgba(46,74,122,0.16)');
  stain.addColorStop(1, 'rgba(46,74,122,0)');
  ctx.fillStyle = stain;
  ctx.fillRect(bookX, bookY, bookW, bookH);
  ctx.restore();
  ctx.strokeStyle = 'rgba(166,58,46,0.65)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.roundRect(bookX + 7, bookY + 7, bookW - 14, bookH - 14, 7);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#8a6a42';
  for (const [rx, ry] of [[bookX + 12, bookY + 12], [bookX + bookW - 12, bookY + 12],
    [bookX + 12, bookY + bookH - 12], [bookX + bookW - 12, bookY + bookH - 12]]) {
    ctx.beginPath(); ctx.arc(rx, ry, 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 1; ctx.stroke();
  }
  const ink = '#4a3220';
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.font = `bold ${Math.round(u * 0.055)}px Georgia, serif`;
  const title = 'Pattern Book';
  const titleW = ctx.measureText(title).width;
  ctx.fillText(title, bookX + (bookW - titleW) / 2, bookY + 30);
  ctx.font = `italic ${Math.round(u * 0.038)}px Georgia, serif`;
  ctx.fillStyle = '#6b4a2f';
  const sub = `Cloth ${cloth.id} · ${cloth.name}`;
  ctx.fillText(sub, bookX + (bookW - ctx.measureText(sub).width) / 2, bookY + 52);

  // Target grid (shared by both orientations).
  const drawGrid = (gx, gy, cell) => {
    const currentRow = rowsWoven(run);
    for (let r = 0; r < cloth.rows; r++) {
      for (let c = 0; c < cloth.cols; c++) {
        const cellDef = cloth.pattern[r][c];
        const cx = gx + c * cell;
        const cy = gy + r * cell;
        if (Array.isArray(cellDef)) {
          // Choice cell: split diagonally between the two colours.
          ctx.fillStyle = COLOURS[cellDef[0]];
          ctx.fillRect(cx + 1, cy + 1, cell - 2, cell - 2);
          ctx.fillStyle = COLOURS[cellDef[1]];
          ctx.beginPath();
          ctx.moveTo(cx + cell - 1, cy + 1);
          ctx.lineTo(cx + cell - 1, cy + cell - 1);
          ctx.lineTo(cx + 1, cy + cell - 1);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = COLOURS[cellDef];
          ctx.fillRect(cx + 1, cy + 1, cell - 2, cell - 2);
          // Warp cell (the lowered thread's own colour shows) gets
          // vertical thread stripes; weft cells get horizontal ones.
          if (cellDef === cloth.warpColors[c]) warpStripes(cx + 1, cy + 1, cell - 2, cell - 2);
          else weftStripes(cx + 1, cy + 1, cell - 2, cell - 2);
        }
        ctx.strokeStyle = 'rgba(74,50,32,0.6)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 1, cy + 1, cell - 2, cell - 2);
      }
      // Current row marker + woven-row tick.
      if (r === currentRow && run.phase === 'playing') {
        ctx.strokeStyle = '#c08a2d';
        ctx.lineWidth = 3;
        ctx.strokeRect(gx - 3, gy + r * cell - 3, cell * cloth.cols + 6, cell + 6);
        if (!portrait && gx - 22 > bookX + 4) {
          ctx.fillStyle = '#c08a2d';
          ctx.font = `bold ${Math.round(cell * 0.7)}px Georgia, serif`;
          ctx.textAlign = 'left';
          ctx.fillText('➤', gx - 22, gy + r * cell + cell * 0.78);
        }
      } else if (r < currentRow && run.rows[r] && run.rows[r].ok) {
        ctx.fillStyle = '#2e4a7a';
        ctx.font = `bold ${Math.round(cell * 0.7)}px Georgia, serif`;
        ctx.textAlign = 'left';
        ctx.fillText('✓', gx + cell * cloth.cols + 6, gy + r * cell + cell * 0.78);
      } else if (r < currentRow) {
        ctx.fillStyle = '#a63a2e';
        ctx.font = `bold ${Math.round(cell * 0.7)}px Georgia, serif`;
        ctx.textAlign = 'left';
        ctx.fillText('✗', gx + cell * cloth.cols + 6, gy + r * cell + cell * 0.78);
      }
    }
    return { w: cell * cloth.cols, h: cell * cloth.rows };
  };

  // Dye key: pots + dips left, drawn at (x, y) heading downward.
  const drawDyeKey = (x, y, compact = false) => {
    ctx.textAlign = 'left';
    ctx.font = `bold ${Math.round(u * 0.042)}px Georgia, serif`;
    ctx.fillStyle = ink;
    ctx.fillText('Dye pots', x, y);
    let ky = y + 22;
    for (const c of WEFTS) {
      const dips = run.dye[c] || 0;
      ctx.fillStyle = COLOURS[c];
      ctx.beginPath();
      ctx.arc(x + 8, ky - 5, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.font = `${Math.round(u * 0.04)}px Georgia, serif`;
      ctx.fillText(`${formatWeft(c)} · ${dips} dip${dips === 1 ? '' : 's'}`, x + 22, ky);
      ky += 22;
    }
    // Legend for the warp/weft stripes, with sample cells.
    if (!compact) {
      ky += 4;
      ctx.fillStyle = COLOURS.madder;
      ctx.fillRect(x, ky - 11, 14, 14);
      warpStripes(x, ky - 11, 14, 14);
      ctx.fillStyle = ink;
      ctx.font = `${Math.round(u * 0.036)}px Georgia, serif`;
      ctx.fillText('striped = warp shows', x + 20, ky);
      const lx2 = x + 168;
      ctx.fillStyle = COLOURS.madder;
      ctx.fillRect(lx2, ky - 11, 14, 14);
      weftStripes(lx2, ky - 11, 14, 14);
      ctx.fillStyle = ink;
      ctx.fillText('banded = weft shows', lx2 + 20, ky);
      return ky + 6;
    }
    ky += 4;
    ctx.fillStyle = COLOURS.madder;
    ctx.fillRect(x, ky - 11, 14, 14);
    warpStripes(x, ky - 11, 14, 14);
    ctx.fillStyle = ink;
    ctx.font = `${Math.round(u * 0.036)}px Georgia, serif`;
    ctx.fillText('striped = warp shows', x + 20, ky);
    ky += 20;
    ctx.fillStyle = COLOURS.madder;
    ctx.fillRect(x, ky - 11, 14, 14);
    weftStripes(x, ky - 11, 14, 14);
    ctx.fillStyle = ink;
    ctx.fillText('banded = weft shows', x + 20, ky);
    return ky + 6;
  };

  // M4 depth readout — the Treadle & Ledger, unlocked from the
  // M1 "?" slots. State only, never advice (no oracle): which
  // threads are tied, and the order's rows / deadline / faults /
  // dips / choice rows as they stand right now.
  const drawDepth = (x, y, compact = false) => {
    const st = orderStatus(run);
    ctx.fillStyle = ink;
    ctx.font = `bold ${compact ? Math.round(u * 0.04) : Math.round(u * 0.042)}px Georgia, serif`;
    ctx.textAlign = 'left';
    ctx.fillText(compact ? 'Ledger' : 'Treadle & Ledger', x, y);
    const lines = [];
    if (st.treadles.length === 0) lines.push(compact ? 'No treadle.' : 'No treadle — every thread is free.');
    for (const p of st.treadles) {
      lines.push(compact ? `${p.driver + 1} pulls ${p.follower + 1}.`
        : `Thread ${p.driver + 1} pulls thread ${p.follower + 1}.`);
    }
    lines.push(compact ? `Order ${st.rowsWoven}/${st.rowsTotal} · due ${st.turnsLeft}.`
      : `Order: ${st.rowsWoven}/${st.rowsTotal} rows · due in ${st.turnsLeft} turns.`);
    lines.push(st.faults > 0
      ? (compact ? `Faults: ${st.faults}.` : `Faults standing: ${st.faults} — unpick to finish.`)
      : (compact ? `No faults · ${st.dipsLeft} dips.` : `No faults standing · ${st.dipsLeft} dips left.`));
    // M5: name each choice row and its two colours outright.
    for (const cd of st.choiceDetail || []) {
      const pair = cd.colours.map(formatWeft).join(' or ');
      lines.push(compact ? `R${cd.row + 1}: ${cd.colours.map(formatWeft).join('/')}.`
        : `Row ${cd.row + 1} takes ${pair}.`);
    }
    let ly = y + (compact ? Math.round(u * 0.055) : 20);
    ctx.font = `${compact ? Math.round(u * 0.034) : Math.round(u * 0.038)}px Georgia, serif`;
    for (const line of lines) {
      ctx.fillStyle = '#c08a2d';
      ctx.save();
      ctx.translate(x + 4, ly - 4);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();
      ctx.fillStyle = ink;
      ctx.fillText(line, x + 16, ly);
      ly += compact ? Math.round(u * 0.052) : 19;
    }
    return ly;
  };

  if (portrait) {
    // Horizontal strip: grid left, dye key middle, ledger right.
    const cell = Math.max(14, Math.min(36,
      Math.floor((bookW * 0.36) / cloth.cols),
      Math.floor((bookH - 70) / cloth.rows)));
    const gx = bookX + 18;
    const gy = bookY + 56;
    const grid = drawGrid(gx, gy, cell);
    const keyX = gx + grid.w + 30;
    const keyY = gy + 16;
    drawDyeKey(keyX, keyY, true);
    const secX = keyX + Math.round(u * 0.32);
    if (secX + 130 <= bookX + bookW - 8) drawDepth(secX, keyY, true);
  } else {
    // Vertical stack, with the grid cell sized to fit the panel:
    // title block (66) + grid + gap (30) + key block (88) +
    // depth block (~120: title + up to 5 ledger lines) + pad must
    // fit inside bookH, clear of the panel border.
    const cell = Math.max(14, Math.min(52,
      Math.floor((bookW - 64) / cloth.cols),
      Math.floor((bookH - 342) / cloth.rows)));
    const gx = bookX + (bookW - cell * cloth.cols) / 2;
    const gy = bookY + 66;
    const grid = drawGrid(gx, gy, cell);
    const keyY = gy + grid.h + 30;
    const keyEnd = drawDyeKey(bookX + 18, keyY);
    drawDepth(bookX + 18, keyEnd + 14);
  }
}

function draw(run, dt) {
  const W = canvas.width;
  const H = canvas.height;
  const now = performance.now() / 1000;
  // Dusk cottage: plum-brown gradient + plank lines.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#33241a');
  bg.addColorStop(0.55, '#241a12');
  bg.addColorStop(1, '#1a120c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 1;
  for (let y = 60; y < H; y += 46) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  // Plank knots + grain streaks, fixed by hash so the wall is stable.
  for (let i = 0; i < 46; i++) {
    const kx = hash01(i * 7 + 1) * W;
    const ky = 40 + hash01(i * 7 + 2) * (H * 0.78);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(kx, ky, 4 + hash01(i) * 5, 2.4, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(232,220,195,0.05)';
    ctx.beginPath(); ctx.moveTo(kx - 30, ky + 7); ctx.lineTo(kx + 34, ky + 7); ctx.stroke();
  }
  // Floor boards + a striped woven rug under the loom.
  const floorY = H * 0.885;
  ctx.fillStyle = '#2b1d12';
  ctx.fillRect(0, floorY, W, H - floorY);
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  for (let x = 0; x < W; x += 92) {
    ctx.beginPath(); ctx.moveTo(x, floorY); ctx.lineTo(x - 26, H); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(232,220,195,0.10)';
  ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(W, floorY); ctx.stroke();
  {
    const rugW = Math.min(W * 0.62, 860);
    const rugX = (W - rugW) / 2 - W * 0.06;
    const stripes = ['#a63a2e', '#c08a2d', '#2e4a7a', '#e8dcc3', '#a63a2e', '#6b4a2f'];
    const rh = (H - floorY) * 0.72;
    stripes.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.32;
      ctx.fillRect(rugX, floorY + 6 + (rh / stripes.length) * i, rugW, rh / stripes.length - 1);
    });
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(232,220,195,0.55)';
    for (let fx = rugX - 8; fx < rugX; fx += 3) {
      ctx.beginPath(); ctx.moveTo(fx, floorY + 8); ctx.lineTo(fx - 4, floorY + 8 + rh); ctx.stroke();
    }
  }
  // Hearth glow, bottom-left, flickering.
  const flick = 0.85 + 0.15 * Math.sin(now * 3.1) * Math.sin(now * 1.7 + 2);
  const hearth = ctx.createRadialGradient(0, H, 0, 0, H, Math.max(W, H) * 0.45);
  hearth.addColorStop(0, `rgba(224,120,48,${0.34 * flick})`);
  hearth.addColorStop(0.5, `rgba(166,58,46,${0.14 * flick})`);
  hearth.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hearth;
  ctx.fillRect(0, 0, W, H);
  // Dust motes drifting in the lamplight.
  ctx.fillStyle = '#e8dcc3';
  for (let i = 0; i < 36; i++) {
    const mx = ((i * 7919) % 1000) / 1000 * W;
    const my = (((i * 104729) % 1000) / 1000 * H + now * (6 + (i % 4) * 3)) % H;
    ctx.globalAlpha = 0.08 + 0.12 * (0.5 + 0.5 * Math.sin(now * 0.8 + i * 1.7));
    ctx.beginPath();
    ctx.arc(mx, my, 1 + (i % 3) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Stone hearth, bottom-left: arch, mantel, logs, living flames.
  {
    const fw = Math.min(152, W * 0.12);
    const fh = Math.min(210, H * 0.3);
    const fx = 0;
    const fy = H - fh;
    ctx.fillStyle = '#4c3a2c';
    ctx.fillRect(fx, fy, fw, fh);
    for (let i = 0; i < 26; i++) {
      const sx = fx + hash01(i * 5 + 1) * (fw - 26);
      const sy = fy + hash01(i * 5 + 2) * (fh - 18);
      ctx.fillStyle = i % 3 ? 'rgba(0,0,0,0.18)' : 'rgba(232,220,195,0.10)';
      ctx.beginPath(); ctx.roundRect(sx, sy, 22 + hash01(i) * 16, 12, 5); ctx.fill();
    }
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(fx - 4, fy - 10, fw + 16, 14); // mantel beam
    ctx.fillStyle = '#7d5a3a';
    ctx.fillRect(fx - 4, fy - 10, fw + 16, 4);
    // Candle + jar on the mantel.
    ctx.fillStyle = '#e8dcc3';
    ctx.fillRect(fx + 24, fy - 34, 7, 24);
    const cf = 0.8 + 0.2 * Math.sin(now * 9);
    ctx.fillStyle = `rgba(224,150,48,${cf})`;
    ctx.beginPath(); ctx.ellipse(fx + 27.5, fy - 40, 3.4, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2e4a7a';
    ctx.beginPath(); ctx.roundRect(fx + 48, fy - 30, 16, 20, 4); ctx.fill();
    // Firebox arch.
    const ax = fx + fw * 0.16;
    const aw = fw * 0.68;
    const ay = fy + fh * 0.3;
    ctx.fillStyle = '#170d07';
    ctx.beginPath();
    ctx.moveTo(ax, H);
    ctx.lineTo(ax, ay + aw * 0.4);
    ctx.quadraticCurveTo(ax + aw / 2, ay - aw * 0.34, ax + aw, ay + aw * 0.4);
    ctx.lineTo(ax + aw, H);
    ctx.closePath(); ctx.fill();
    // Logs + embers + layered flames.
    ctx.fillStyle = '#3d2817';
    ctx.save();
    ctx.translate(ax + aw / 2, H - 16); ctx.rotate(0.16); ctx.fillRect(-aw * 0.34, -6, aw * 0.68, 11); ctx.restore();
    ctx.save();
    ctx.translate(ax + aw / 2, H - 24); ctx.rotate(-0.2); ctx.fillRect(-aw * 0.3, -5, aw * 0.6, 10); ctx.restore();
    for (let i = 0; i < 9; i++) {
      const ex = ax + aw * (0.2 + hash01(i * 3) * 0.6);
      ctx.fillStyle = `rgba(224,${90 + Math.round(60 * hash01(i))},40,${0.55 + 0.4 * Math.sin(now * 5 + i * 2.1)})`;
      ctx.beginPath(); ctx.arc(ex, H - 10 - hash01(i * 7) * 12, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    const flame = (cx, base, hgt, wid, col, ph) => {
      const sway = Math.sin(now * 6.3 + ph) * wid * 0.35;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(cx - wid, base);
      ctx.quadraticCurveTo(cx - wid * 0.7, base - hgt * 0.55, cx + sway, base - hgt);
      ctx.quadraticCurveTo(cx + wid * 0.7, base - hgt * 0.55, cx + wid, base);
      ctx.closePath(); ctx.fill();
    };
    const fb = H - 14;
    flame(ax + aw * 0.5, fb, fh * 0.42 * flick, aw * 0.3, 'rgba(166,58,46,0.85)', 0);
    flame(ax + aw * 0.42, fb, fh * 0.34 * flick, aw * 0.22, 'rgba(224,120,48,0.9)', 2.2);
    flame(ax + aw * 0.56, fb, fh * 0.26 * flick, aw * 0.15, 'rgba(240,190,90,0.95)', 4.1);
  }
  if (!run) return;
  const cloth = run.cloth;
  const layout = computeLayout(cloth);
  const { loomCx, threadGap, topBeamY, fellY, rowH, clothBottom, bookX, bookY } = layout;

  // Shake + zoom punch.
  const shakeAmp = feel.trauma * feel.trauma * 14 * save.settings.shake;
  const sx = (Math.random() - 0.5) * 2 * shakeAmp;
  const sy = (Math.random() - 0.5) * 2 * shakeAmp;
  ctx.save();
  ctx.translate(W / 2 + sx, H / 2 + sy);
  const zoom = 1 + (feel.zoomT > 0 ? feel.zoomT * 0.06 : 0);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -H / 2);

  // Round dusk window above the loom (landscape only: in portrait
  // the stacked HUD + toast own the top of the screen).
  if (!layout.portrait) {
    const wx = Math.round(W * 0.045);
    const wy = Math.round(H * 0.30);
    const wr = Math.min(44, Math.round(H * 0.06));
    const sky = ctx.createLinearGradient(wx, wy - wr, wx, wy + wr);
    sky.addColorStop(0, '#2e4a7a');
    sky.addColorStop(0.7, '#7a4a3a');
    sky.addColorStop(1, '#e07830');
    ctx.fillStyle = sky;
    ctx.beginPath(); ctx.arc(wx, wy, wr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = '#e8dcc3';
    ctx.beginPath(); ctx.arc(wx - wr * 0.35, wy - wr * 0.4, wr * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 6; i++) {
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(wx + ((i * 37) % wr) - wr * 0.5, wy + ((i * 53) % wr) - wr * 0.6, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(wx - wr, wy); ctx.lineTo(wx + wr, wy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(wx, wy - wr); ctx.lineTo(wx, wy + wr); ctx.stroke();
  }

  // Finished cloths hung on the wall (world-visible progression).
  // Landscape: a full row of mini cloths with ranks. Portrait: the
  // same row shrunk to one strip below the stacked HUD pills (M2
  // carry-over: the row ran off the right edge in portrait).
  {
    // Landscape: the strip spans ONLY the loom wall (never under the
    // pattern book or HUD pills — M4 overlap), ranks inside tiles.
    const stripW = layout.portrait ? W - 48 : layout.bookX - 56;
    const cw = Math.min(56, Math.max(24, Math.floor((stripW - 11 * 8) / CLOTHS.length)));
    const chh = Math.round(cw * 0.72);
    const wy = layout.portrait ? Math.round(H * 0.23) : Math.round(H * 0.128);
    // Hanging rail the cloths peg from.
    if (!layout.portrait) {
      ctx.fillStyle = '#5a3d24';
      ctx.fillRect(20, wy - 13, CLOTHS.length * (cw + 8) + 4, 5);
      ctx.fillStyle = 'rgba(232,220,195,0.14)';
      ctx.fillRect(20, wy - 13, CLOTHS.length * (cw + 8) + 4, 1.6);
    }
    for (let ci = 0; ci < CLOTHS.length; ci++) {
      const cx = 24 + ci * (cw + 8);
      const c = CLOTHS[ci];
      const best = save.best[c.id];
      if (best) {
        drawMiniCloth(cx, wy, cw, chh, c, layout.portrait ? null : best.rank);
      } else {
        // An empty peg: the cloth to come.
        ctx.strokeStyle = 'rgba(232,220,195,0.4)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(cx, wy, cw, chh);
        ctx.setLineDash([]);
        ctx.fillStyle = '#c08a2d';
        ctx.beginPath(); ctx.arc(cx + cw / 2, wy - 6, 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(232,220,195,0.5)';
        ctx.font = `bold ${Math.max(11, Math.round(chh * 0.34))}px Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.fillText(String(c.id), cx + cw / 2, wy + chh * 0.62);
      }
    }
  }

  // Loom frame: authored walnut timber — posts with grain + pegged
  // joints, a warp beam wound with spare warp, a cloth beam below.
  const postL = loomCx - (threadGap * cloth.cols) / 2 - 38;
  const postR = loomCx + (threadGap * cloth.cols) / 2 + 38;
  const postBot = clothBottom + 64;
  const timber = (x, y, w, h, vertical) => {
    const g = vertical ? ctx.createLinearGradient(x, y, x + w, y)
      : ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#7d5a3a'); g.addColorStop(0.45, '#6b4a2f'); g.addColorStop(1, '#4a3220');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(30,18,8,0.5)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      if (vertical) { ctx.moveTo(x + (w / 4) * i, y + 3); ctx.lineTo(x + (w / 4) * i + (hash01(x + i) - 0.5) * 3, y + h - 3); }
      else { ctx.moveTo(x + 3, y + (h / 4) * i); ctx.lineTo(x + w - 3, y + (h / 4) * i + (hash01(y + i) - 0.5) * 2); }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(232,220,195,0.20)';
    ctx.beginPath();
    if (vertical) { ctx.moveTo(x + 1.5, y); ctx.lineTo(x + 1.5, y + h); }
    else { ctx.moveTo(x, y + 1.5); ctx.lineTo(x + w, y + 1.5); }
    ctx.stroke();
  };
  // Soft shadow the loom casts on the wall/floor.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(loomCx + 14, postBot + 16, (postR - postL) / 2 + 30, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  timber(postL, topBeamY - 34, 20, postBot - topBeamY + 34, true);
  timber(postR, topBeamY - 34, 20, postBot - topBeamY + 34, true);
  timber(postL - 14, topBeamY - 34, postR - postL + 48, 22, false);
  timber(postL - 14, clothBottom + 22, postR - postL + 48, 20, false);
  // Pegged joints + finials.
  for (const px of [postL + 10, postR + 10]) {
    for (const py of [topBeamY - 23, clothBottom + 32]) {
      ctx.fillStyle = '#3d2817';
      ctx.beginPath(); ctx.arc(px, py, 4.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c9a05a';
      ctx.beginPath(); ctx.arc(px - 1, py - 1, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#8a6a42';
    ctx.beginPath(); ctx.arc(px, topBeamY - 42, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  // Warp beam roll: spare warp wound in the cloth's warp colours.
  {
    const rx = layout.threadX(0) - threadGap / 2;
    const rw = threadGap * cloth.cols;
    ctx.fillStyle = '#e8dcc3';
    ctx.beginPath(); ctx.roundRect(rx, topBeamY - 50, rw, 17, 8); ctx.fill();
    for (let i = 0; i < cloth.cols; i++) {
      ctx.fillStyle = COLOURS[cloth.warpColors[i]];
      ctx.globalAlpha = 0.75;
      ctx.fillRect(layout.threadX(i) - threadGap / 2 + 2, topBeamY - 50, threadGap - 4, 17);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(30,18,8,0.35)';
      for (let s = 0; s < 3; s++) {
        const sx = layout.threadX(i) - threadGap / 2 + 6 + s * (threadGap / 3.4);
        ctx.beginPath(); ctx.moveTo(sx, topBeamY - 49); ctx.lineTo(sx, topBeamY - 34); ctx.stroke();
      }
    }
    ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(rx, topBeamY - 50, rw, 17, 8); ctx.stroke();
  }
  // Cloth beam roll below the woven cloth.
  {
    const rx = layout.threadX(0) - threadGap / 2;
    const rw = threadGap * cloth.cols;
    const cy = clothBottom + 48;
    ctx.fillStyle = '#d9c8a6';
    ctx.beginPath(); ctx.roundRect(rx, cy, rw, 17, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(107,74,47,0.55)'; ctx.lineWidth = 1;
    for (let s = 0; s < 4; s++) {
      ctx.beginPath(); ctx.moveTo(rx + 4, cy + 3 + s * 4); ctx.lineTo(rx + rw - 4, cy + 3 + s * 4); ctx.stroke();
    }
    ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(rx, cy, rw, 17, 8); ctx.stroke();
  }
  // Treadle pedals under the cloth, one per tied pair (or a resting
  // pair of pedals when the cloth has none).
  {
    const pedalY = Math.min(clothBottom + 80, layout.portrait ? layout.bookY - 16 : H - 90);
    const nPed = Math.max(2, cloth.links.length * 2);
    for (let i = 0; i < nPed; i++) {
      const px = loomCx + (i - (nPed - 1) / 2) * 74;
      const pressed = cloth.links.some(([d]) =>
        Math.floor(i / 2) === cloth.links.findIndex(([dd]) => dd === d) &&
        ((run.mask & (1 << d)) !== 0) === (i % 2 === 0));
      ctx.save();
      ctx.translate(px, pedalY);
      ctx.rotate(pressed ? 0.10 : -0.05);
      timber(-30, -5, 60, 10, false);
      ctx.restore();
      ctx.strokeStyle = 'rgba(192,138,45,0.6)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(px, pedalY - 6); ctx.lineTo(px, clothBottom + 40); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Warp threads: lowered threads dim, raised threads bright +
  // lifted, with a wooden heddle eye that rides the shed.
  const threadTop = topBeamY - 8;
  for (let i = 0; i < cloth.cols; i++) {
    const tx = layout.threadX(i);
    const raised = (run.mask & (1 << i)) !== 0;
    const isLinkFollower = cloth.links.some(([, f]) => f === i);
    // Dyed warp reads on the loom itself (M5): the thread carries
    // its warp colour, bright when raised, dimmed when lowered.
    const warpCol = COLOURS[cloth.warpColors[i]];
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = raised ? 6 : 4;
    ctx.beginPath(); ctx.moveTo(tx + 2, threadTop); ctx.lineTo(tx + 2, fellY); ctx.stroke();
    ctx.strokeStyle = warpCol;
    ctx.globalAlpha = raised ? 1 : 0.55;
    ctx.lineWidth = raised ? 4.5 : 2.6;
    ctx.beginPath();
    ctx.moveTo(tx, threadTop);
    ctx.lineTo(tx, fellY);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Bare warp below the woven cloth (the rows still to weave).
    ctx.strokeStyle = warpCol;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 1.5;
    const wovenBottom = fellY + run.rows.length * rowH;
    if (wovenBottom < clothBottom) {
      ctx.beginPath();
      ctx.moveTo(tx, wovenBottom);
      ctx.lineTo(tx, clothBottom);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Heddle eye — bigger than M1/M2, with a faint tap halo around
    // each eye while playing so the target reads at a glance.
    const eye = threadEye(layout, i, run.mask);
    if (state.phase === 'playing') {
      ctx.strokeStyle = 'rgba(232,220,195,0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(eye.x, eye.y, layout.threadGap * 0.38, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = isLinkFollower ? '#c08a2d' : '#6b4a2f';
    ctx.beginPath(); ctx.arc(eye.x, eye.y, raised ? 11 : 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e8dcc3';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(eye.x, eye.y, raised ? 11 : 9, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f7ecd2';
    ctx.font = `900 ${Math.max(11, Math.round(threadGap * 0.17))}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), eye.x, eye.y + Math.max(4, threadGap * 0.06));
    if (feel.hoverThread === i && state.phase === 'playing') {
      ctx.strokeStyle = '#c08a2d';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(eye.x, eye.y, 17, 0, Math.PI * 2); ctx.stroke();
    }
  }
  // Heddle frame: two slim bars the eyes ride between.
  {
    const fx0 = Math.max(postL + 22, layout.threadX(0) - threadGap * 0.62);
    const fx1 = Math.min(postR - 2, layout.threadX(cloth.cols - 1) + threadGap * 0.62);
    for (const fy of [fellY - 66, fellY - 2]) {
      ctx.fillStyle = 'rgba(90,61,36,0.85)';
      ctx.fillRect(fx0, fy, fx1 - fx0, 5);
      ctx.fillStyle = 'rgba(232,220,195,0.18)';
      ctx.fillRect(fx0, fy, fx1 - fx0, 1.4);
    }
  }
  // Treadle links: a knotted cord between each driver and its
  // follower (both pairs on the two-treadle cloths).
  for (const [d, f] of cloth.links) {
    const dx = layout.threadX(d);
    const fx = layout.threadX(f);
    ctx.strokeStyle = '#c08a2d';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(dx, fellY - 58);
    ctx.quadraticCurveTo((dx + fx) / 2, fellY - 78, fx, fellY - 58);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#c08a2d';
    for (const kx of [dx, fx]) {
      ctx.beginPath(); ctx.arc(kx, fellY - 58, 3.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Woven cloth: row bands with weave texture; fault rows snarl.
  for (let r = 0; r < run.rows.length; r++) {
    const row = run.rows[r];
    const y = fellY + r * rowH;
    const shown = wovenRow(cloth, row.mask, row.weft);
    const animating = feel.throwAnim && feel.throwAnim.row === r;
    const popK = animating ? Math.min(1, feel.throwAnim.t / 0.45) : 1;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.65 * popK;
    for (let c = 0; c < cloth.cols; c++) {
      const cx = layout.threadX(c) - threadGap / 2 + 2;
      const cw2 = threadGap - 4;
      ctx.fillStyle = COLOURS[shown[c]];
      ctx.fillRect(cx, y + 1, cw2, rowH - 2);
      // Over-under weave checker, then the warp/weft stripe mark:
      // a lowered thread's cell is striped, a raised one banded.
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      const sq = cw2 / 4;
      for (let q = 0; q < 4; q++) {
        if ((q + r) % 2 === 0) ctx.fillRect(cx + q * sq, y + 1 + rowH / 2, sq, rowH / 2 - 2);
        else ctx.fillRect(cx + q * sq, y + 1, sq, rowH / 2 - 1);
      }
      ctx.fillStyle = 'rgba(255,244,214,0.10)';
      ctx.fillRect(cx, y + 1, cw2, 3);
      if ((row.mask & (1 << c)) === 0) warpStripes(cx, y + 1, cw2, rowH - 2);
      else weftStripes(cx, y + 1, cw2, rowH - 2);
    }
    // Selvedge cords down both edges of the cloth.
    ctx.strokeStyle = 'rgba(74,50,32,0.8)';
    ctx.lineWidth = 2.4;
    for (const ex of [layout.threadX(0) - threadGap / 2 + 1,
      layout.threadX(cloth.cols - 1) + threadGap / 2 - 1]) {
      ctx.beginPath(); ctx.moveTo(ex, y); ctx.lineTo(ex, y + rowH); ctx.stroke();
    }
    if (!row.ok) {
      // Fault snarl: jagged red seam across the row.
      ctx.strokeStyle = '#a63a2e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      const x0 = layout.threadX(0) - threadGap / 2 + 4;
      const x1 = layout.threadX(cloth.cols - 1) + threadGap / 2 - 4;
      ctx.moveTo(x0, y + rowH * 0.5);
      for (let x = x0; x <= x1; x += 10) ctx.lineTo(x, y + rowH * 0.5 + ((x / 10) % 2 === 0 ? -4 : 4));
      ctx.stroke();
      ctx.fillStyle = 'rgba(166,58,46,0.25)';
      ctx.fillRect(x0, y + 1, x1 - x0, rowH - 2);
    }
    ctx.restore();
  }
  // Fell line: the reed where the next row lands.
  {
    const y = fellY + run.rows.length * rowH;
    ctx.strokeStyle = '#c08a2d';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.moveTo(layout.threadX(0) - threadGap / 2, y);
    ctx.lineTo(layout.threadX(cloth.cols - 1) + threadGap / 2, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Shuttle: a wooden boat carrying the weft, crossing the fell line.
  // Mid-crossing it leaves a fading trail (anticipation -> impact);
  // at rest it bobs gently on its side of the loom.
  {
    const rowY = fellY + Math.min(run.rows.length, cloth.rows - 1) * rowH + rowH / 2;
    let shX;
    let weft = state.selectedWeft;
    let trail = []; // ghost positions behind the crossing shuttle
    if (feel.throwAnim) {
      const a = feel.throwAnim;
      const k = Math.min(1, a.t / a.dur);
      const ease = k * k * (3 - 2 * k);
      const x0 = a.dir > 0 ? layout.threadX(0) - threadGap : layout.threadX(cloth.cols - 1) + threadGap;
      const x1 = a.dir > 0 ? layout.threadX(cloth.cols - 1) + threadGap : layout.threadX(0) - threadGap;
      shX = x0 + (x1 - x0) * ease;
      weft = a.weft;
      for (const lag of [0.18, 0.36]) {
        const kk = Math.max(0, k - lag);
        const ee = kk * kk * (3 - 2 * kk);
        trail.push({ x: x0 + (x1 - x0) * ee, alpha: 0.3 - lag * 0.55 });
      }
    } else {
      const side = state.shuttleSide;
      shX = side < 0 ? layout.threadX(0) - threadGap : layout.threadX(cloth.cols - 1) + threadGap;
      weft = state.run ? state.selectedWeft : state.demoWeft;
    }
    const sw = Math.min(88, threadGap * 0.85);
    const sh = Math.max(21, rowH * 0.62);
    const drawShuttle = (x, y, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      // Boat shuttle: pointed tips, hollowed cavity, pirn of weft.
      const hull = ctx.createLinearGradient(x, y - sh / 2, x, y + sh / 2);
      hull.addColorStop(0, '#9a7448'); hull.addColorStop(0.5, '#7d5a3a'); hull.addColorStop(1, '#54381f');
      ctx.fillStyle = hull;
      ctx.strokeStyle = '#3d2817';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - sw / 2, y);
      ctx.quadraticCurveTo(x - sw * 0.28, y - sh * 0.62, x, y - sh * 0.52);
      ctx.quadraticCurveTo(x + sw * 0.28, y - sh * 0.62, x + sw / 2, y);
      ctx.quadraticCurveTo(x + sw * 0.28, y + sh * 0.62, x, y + sh * 0.52);
      ctx.quadraticCurveTo(x - sw * 0.28, y + sh * 0.62, x - sw / 2, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(30,18,8,0.55)';
      ctx.beginPath();
      ctx.ellipse(x, y, sw * 0.34, sh * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLOURS[weft];
      ctx.beginPath();
      ctx.ellipse(x, y, sw * 0.28, sh * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4a3220';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    };
    for (const g of trail) drawShuttle(g.x, rowY, Math.max(0.08, g.alpha));
    const bob = feel.throwAnim ? 0 : Math.sin(now * 2.2) * 2;
    drawShuttle(Math.max(56, Math.min(W - 56, shX)), rowY + bob, 1);
  }

  // Pattern book (target pattern + dye key + Treadle & Ledger).
  drawPatternBook(layout, run);
  if (!layout.portrait) {
    // Oil lamp glow spilling over the pattern book.
    const lx = layout.bookX + layout.bookW - 6;
    const ly = layout.bookY - 16;
    const lamp = ctx.createRadialGradient(lx, ly, 2, lx, ly, layout.bookW * 0.85);
    lamp.addColorStop(0, `rgba(240,190,90,${0.30 * flick})`);
    lamp.addColorStop(1, 'rgba(240,190,90,0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(layout.bookX - 40, layout.bookY - 60, layout.bookW + 80, layout.bookH + 80);
    ctx.fillStyle = '#4a3220';
    ctx.beginPath(); ctx.ellipse(lx, ly + 8, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(240,190,90,${0.85 * flick})`;
    ctx.beginPath(); ctx.ellipse(lx, ly - 2, 4.5, 9, 0, 0, Math.PI * 2); ctx.fill();
    // Dye shelf under the book: jars + folded cloths.
    const shelfY = layout.bookY + layout.bookH + 34;
    if (shelfY < H - 96) {
      ctx.fillStyle = '#5a3d24';
      ctx.fillRect(layout.bookX + 6, shelfY, layout.bookW - 12, 8);
      ctx.fillStyle = 'rgba(232,220,195,0.16)';
      ctx.fillRect(layout.bookX + 6, shelfY, layout.bookW - 12, 2);
      const jars = ['madder', 'indigo', 'ochre'];
      jars.forEach((jc, i) => {
        const jx = layout.bookX + 34 + i * 62;
        ctx.fillStyle = '#8a6a42';
        ctx.beginPath(); ctx.roundRect(jx - 17, shelfY - 40, 34, 40, 7); ctx.fill();
        ctx.fillStyle = COLOURS[jc];
        ctx.beginPath(); ctx.ellipse(jx, shelfY - 38, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.roundRect(jx - 17, shelfY - 40, 34, 40, 7); ctx.stroke();
        ctx.fillStyle = 'rgba(255,244,214,0.25)';
        ctx.fillRect(jx - 12, shelfY - 34, 5, 28);
      });
      // Folded finished cloths stacked beside the jars.
      const foldCols = ['#a63a2e', '#e8dcc3', '#2e4a7a'];
      foldCols.forEach((fc, i) => {
        const fy2 = shelfY - 13 - i * 13;
        ctx.fillStyle = fc;
        ctx.beginPath(); ctx.roundRect(layout.bookX + layout.bookW - 118, fy2, 96, 12, 4); ctx.fill();
        ctx.strokeStyle = 'rgba(30,18,8,0.4)'; ctx.lineWidth = 1; ctx.stroke();
      });
    }
  }
  // Vignette: lamplight falls off at the cottage corners.
  {
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(8,4,2,0.42)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  // Particles (screen space).
  for (const p of feel.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;

  // Shockwave rings.
  for (const s of feel.shockwaves) {
    const k = s.t / s.life;
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.8;
    ctx.strokeStyle = '#c08a2d';
    ctx.lineWidth = Math.max(1, 6 * (1 - k));
    ctx.beginPath();
    ctx.arc(s.x, s.y, k * 180, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Score pops.
  ctx.font = `bold ${Math.max(16, Math.round(rowH * 0.55))}px Georgia, serif`;
  ctx.textAlign = 'center';
  for (const pop of feel.pops) {
    ctx.globalAlpha = Math.max(0, 1 - pop.t / 0.9);
    ctx.fillStyle = '#c08a2d';
    ctx.fillText(pop.text, pop.x, pop.y - pop.t * 30);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // Flash overlay.
  if (feel.flashT > 0 && save.settings.flash) {
    ctx.fillStyle = `rgba(${feel.flashColor},${(feel.flashT / Math.max(0.01, feel.flashMax)) * 0.35})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ------------------------------------------------------------------ main loop
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;

  // FPS guard: sustained <28fps drops the DPR cap.
  fpsFrames++; fpsTime += rawDt;
  if (fpsTime >= 1) {
    fpsShown = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
    if (fpsShown < 28 && dprCap > 1) { fpsLowT++; if (fpsLowT >= 2) triggerFpsGuard(); }
    else fpsLowT = 0;
    const pr = $('perf-readout');
    if (pr) pr.textContent = `${fpsShown} fps · render scale ${dprCap}x${dprCap < 2 ? ' · FPS guard active' : ''}`;
  }

  // Feel timers run on real seconds.
  feel.trauma = Math.max(0, feel.trauma - rawDt * 1.6);
  feel.flashT = Math.max(0, feel.flashT - rawDt);
  feel.zoomT = Math.max(0, feel.zoomT - rawDt);
  feel.slowMoT = Math.max(0, feel.slowMoT - rawDt);
  feel.hitStopT = Math.max(0, feel.hitStopT - rawDt);
  feel.timeScale = feel.hitStopT > 0 ? 0.05 : (feel.slowMoT > 0 ? 0.35 : 1);
  for (let i = feel.particles.length - 1; i >= 0; i--) {
    const p = feel.particles[i];
    p.t += rawDt; p.x += p.vx * rawDt; p.y += p.vy * rawDt;
    if (p.t >= p.life) feel.particles.splice(i, 1);
  }
  for (let i = feel.pops.length - 1; i >= 0; i--) {
    feel.pops[i].t += rawDt;
    if (feel.pops[i].t >= 0.9) feel.pops.splice(i, 1);
  }
  for (let i = feel.shockwaves.length - 1; i >= 0; i--) {
    feel.shockwaves[i].t += rawDt;
    if (feel.shockwaves[i].t >= feel.shockwaves[i].life) feel.shockwaves.splice(i, 1);
  }

  // Shuttle crossing: when it finishes, the row's weave/fault
  // bundle fires on the row that just landed.
  if (feel.throwAnim) {
    const a = feel.throwAnim;
    a.t += rawDt;
    if (a.t >= a.dur) {
      feel.throwAnim = null;
      const run = state.run || state.demoRun;
      if (run && run.rows[a.row]) fireWeaveBundle(run, a.row);
    }
  }

  const dt = rawDt * feel.timeScale;

  if (state.phase === 'playing' && state.run) {
    if (state.autopilot) {
      state.autopilotTimer -= rawDt;
      if (state.autopilotTimer <= 0 && !feel.throwAnim) {
        if (state.autopilotPath.length === 0 && state.run.phase === 'playing') {
          const sol = solveFrom(state.run);
          state.autopilotPath = sol ? [...sol.path] : [];
        }
        const next = state.autopilotPath.shift();
        if (next !== undefined) {
          if (next.type === 'toggle') tryToggle(next.i);
          else if (next.type === 'throw') { selectDye(next.colour); tryThrow(next.colour); }
          else if (next.type === 'unpick') tryUnpick();
          state.autopilotTimer = 0.55;
        }
      }
    }
    draw(state.run, dt);
  } else if (state.phase === 'menu' || state.phase === 'cloths' || state.phase === 'howto' || state.phase === 'settings') {
    // Live attract demo: the solver weaves each cloth behind the
    // menu, cycling 1 -> 2 -> 3. Each step solves from the CURRENT
    // state, so the demo keeps moving through distinct states.
    if (!state.demoRun) { state.demoRun = startRun(state.demoCloth); state.demoTimer = 0.9; }
    state.demoTimer -= rawDt;
    if (state.demoTimer <= 0 && !feel.throwAnim) {
      if (state.demoRun.phase === 'won' || state.demoRun.phase === 'lost') {
        state.demoCloth = state.demoCloth >= CLOTHS.length ? 1 : state.demoCloth + 1;
        state.demoRun = startRun(state.demoCloth);
        state.demoTimer = 1.1;
      } else {
        const sol = solveFrom(state.demoRun);
        if (sol && sol.path.length > 0) {
          const a = sol.path[0];
          if (a.type === 'toggle') {
            toggle(state.demoRun, a.i);
            feel.fxCounts.toggle++;
            sfx.toggle();
          } else if (a.type === 'throw') {
            state.demoWeft = a.colour;
            throwShuttle(state.demoRun, a.colour);
            feel.fxCounts.throw++;
            sfx.throwSfx();
            const dir = state.shuttleSide;
            state.shuttleSide = -state.shuttleSide;
            feel.throwAnim = { t: 0, dur: 0.45, dir, weft: a.colour, row: state.demoRun.lastThrow.row, ok: state.demoRun.lastThrow.ok };
          } else {
            unpick(state.demoRun);
            feel.fxCounts.unpick++;
          }
          state.demoTimer = 0.9;
        } else {
          state.demoCloth = state.demoCloth >= CLOTHS.length ? 1 : state.demoCloth + 1;
          state.demoRun = startRun(state.demoCloth);
          state.demoTimer = 1.1;
        }
      }
    }
    draw(state.demoRun, dt);
  } else if (state.run) {
    draw(state.run, dt);
  }
}

function triggerFpsGuard() {
  if (dprCap <= 1) return;
  dprCap = 1;
  resize();
}

// ------------------------------------------------------------------ hooks (tests + playtests)
function info() {
  const run = state.run || state.demoRun;
  if (!run) return { time: 0, rows: 0, rowsTotal: 0, turns: 0, score: 0, mask: 0 };
  const layout = computeLayout(run.cloth);
  return {
    rows: rowsWoven(run),
    rowsTotal: run.cloth.rows,
    rowsOk: rowsOk(run),
    faults: faultsPending(run),
    turns: run.turns,
    turnsLeft: run.cloth.budget - run.turns,
    score: run.score,
    mask: run.mask,
    dye: { ...run.dye },
    order: orderStatus(run),
    selectedWeft: state.selectedWeft,
    clothId: run.cloth.id,
    phase: run.phase,
    threadScreen: run.cloth.warpColors.map((_, i) => {
      const eye = threadEye(layout, i, run.mask);
      return { x: eye.x, y: eye.y, raised: eye.raised };
    }),
    shuttleScreen: { x: layout.loomCx, y: layout.fellY },
    layout: { cell: layout.cell, ox: layout.ox, oy: layout.oy, gw: layout.gw, gh: layout.gh, portrait: layout.portrait, W: layout.W, H: layout.H, bookX: layout.bookX, bookY: layout.bookY, bookW: layout.bookW, bookH: layout.bookH, clothBottom: layout.clothBottom, fellY: layout.fellY },
  };
}

window.__hearthloom = {
  version: VERSION,
  state,
  save,
  get dprCap() { return dprCap; },
  fps: () => ({ fps: fpsShown, dprCap, guardActive: dprCap < 2 }),
  cloths: () => CLOTHS.map((c) => ({ id: c.id, name: c.name })),
  info,
  feel: () => ({
    trauma: feel.trauma, timeScale: feel.timeScale, flashT: feel.flashT, flashMax: feel.flashMax,
    zoomT: feel.zoomT, slowMoT: feel.slowMoT, particlesAlive: feel.particles.length,
    pops: feel.pops.length, shockwaves: feel.shockwaves.length, tilt: 0,
    throwing: !!feel.throwAnim, hoverThread: feel.hoverThread,
    shakeSetting: save.settings.shake,
    shakeAmp: feel.trauma * feel.trauma * 14 * save.settings.shake,
    flashEnabled: save.settings.flash,
    fxCounts: { ...feel.fxCounts },
  }),
  audio: () => ({ ...audioState, musicOn: save.settings.music, lift: musicLift() }),
  startCloth,
  restart: () => restartCurrent(),
  toggle: (i) => tryToggle(i),
  throwShuttle: (colour) => tryThrow(colour),
  unpick: () => tryUnpick(),
  selectDye,
  autopilot: (on) => { state.autopilot = !!on; state.autopilotPath = []; state.autopilotTimer = 0; },
  pause: pauseGame,
  resume: resumeGame,
  quitToMenu,
  setShake: (v) => { save.settings.shake = v; persist(); },
  setFlash: (v) => { save.settings.flash = !!v; persist(); },
  setMusic,
  setTextSize: (v) => { save.settings.textSize = v; applySettings(); persist(); },
  setContrast: (v) => { save.settings.contrast = !!v; applySettings(); persist(); },
  triggerFpsGuard,
  debugFlash: () => { feel.flashT = 0.3; feel.flashMax = 0.3; },
  debugToast: (msg, ms) => toast(msg, ms),
};

// ------------------------------------------------------------------ boot
resize();
applySettings();
// Create the attract demo before the first frame so the menu's first
// paint already shows the live loom.
state.demoRun = startRun(state.demoCloth);
state.demoTimer = 0.9;
{ const pr = $('perf-readout'); if (pr) pr.textContent = '— fps · render scale 2x'; }
const params = new URLSearchParams(location.search);
if (params.get('unlock') === '1') state.sessionUnlock = true;
const deepLoom = parseInt(params.get('loom') || '', 10);
if (deepLoom >= 1 && deepLoom <= CLOTHS.length) {
  state.sessionUnlock = true;
  startCloth(deepLoom);
} else {
  state.phase = 'menu';
  showScreen('menu');
}
requestAnimationFrame(frame);
