// Hearthloom v1.0.0 — bot harness (anti-slop gates).
// Run: node tests/bot.js
//
// Gates:
//  - Decision bot (real BFS search over shed mask x rows x dye x
//    woven-row correctness, replayed through the public
//    toggle/throwShuttle/unpick hooks) clears every cloth within
//    budget, in exactly par turns.
//  - No-input bot loses every cloth (starting state unwon).
//  - Random-act bot (uniform random toggle/throw/unpick, 500 seeds
//    per cloth) wins 0/500 on every cloth: weaving is the skill,
//    flailing is not. Budgets sit at par + 3 — too tight to fluke.
//  - Greedy bot (toggle the first mismatched thread toward the
//    target row mask, throw the first fitting colour when the mask
//    matches) clears C1 at par — honest teaching — but FAILS C2
//    (the choice row tempts it to spend madder, and the pot runs
//    dry before the last row) and C3 (its colour-derived mask for
//    row 2 is thread 1 alone, unreachable through the treadle link).
//  - Dye-blind bot (greedy, but it picks the first fitting colour
//    whether or not the pot has any dips left) FAILS C2.
//  - Link-blind bot (plans each row's toggles thread-by-thread as
//    if the threads were independent, issuing toggle(1) for the
//    follower) FAILS C3: the follower toggle is denied, it throws
//    anyway, faults, unpicks, and burns the budget retrying.
//  - Throw-first-colour bot (always weaves with the first dye pot
//    that still has dips, toggling toward that colour's shed)
//    FAILS: the first pot is the wrong colour for most rows.
//  - M4 gate: EVERY one-strategy bot (greedy / dye-blind /
//    link-blind / throw-first-colour) fails EVERY non-tutorial
//    cloth C2-C12, late cloths included — the dye, link and
//    deadline systems interact, so no single habit clears them.
//    Only the decision bot (real search) clears all 12.
import {
  CLOTHS, WEFTS, startRun, toggle, throwShuttle, unpick, solve, mulberry32,
} from '../physics.js';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

// --- shared bot plumbing --------------------------------------------------
// The mask a colour-reading player would want for the current row:
// raise exactly the threads whose target colour the warp cannot
// show. (The TRUE reachable mask can differ — that gap is the C3
// trap: thread 0's warp is madder, so the naive mask leaves it
// down, but the treadle link will not let thread 1 rise alone.)
function desiredMask(run, weft) {
  const cloth = run.cloth;
  const row = run.rows.length;
  const target = cloth.pattern[row];
  let mask = 0;
  for (let i = 0; i < cloth.cols; i++) {
    const cell = target[i];
    const warp = cloth.warpColors[i];
    const needsWeft = Array.isArray(cell)
      ? (cell.includes(weft) && !cell.includes(warp))
      : (cell === weft && cell !== warp);
    if (needsWeft) mask |= (1 << i);
  }
  return mask;
}

// A colour fits the current row if every cell can show as required
// with that weft (raised -> weft, lowered -> warp). Link
// reachability is NOT considered here — that is the bots' blind spot.
function fitsColour(run, colour) {
  const cloth = run.cloth;
  const row = run.rows.length;
  if (row >= cloth.rows) return false;
  const target = cloth.pattern[row];
  for (let i = 0; i < cloth.cols; i++) {
    const cell = target[i];
    const warp = cloth.warpColors[i];
    const ok = Array.isArray(cell)
      ? (cell.includes(colour) || cell.includes(warp))
      : (cell === colour || cell === warp);
    if (!ok) return false;
  }
  return true;
}

// First fitting colour in dye-pot order; optionally only colours
// with dips left (a dye-aware bot).
function firstFitting(run, respectDye) {
  for (const c of WEFTS) {
    if (respectDye && (run.dye[c] || 0) <= 0) continue;
    if (fitsColour(run, c)) return c;
  }
  return null;
}

// Greedy bot (dye-aware when respectDye, dye-blind otherwise):
// unpick a fault row at once; otherwise toggle the first mismatched
// thread toward the desired mask (skipping denied toggles), throw
// the first fitting colour when the mask matches, and waste a turn
// on thread 0 when no fitting colour is available. Denied toggles
// cost no turn, so a bot that cannot reach its mask throws anyway,
// faults, unpicks, and retries until the budget runs out.
function greedyRun(cloth, respectDye) {
  const run = startRun(cloth.id);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < 200) {
    const rows = run.rows;
    if (rows.length > 0 && !rows[rows.length - 1].ok) { unpick(run); continue; }
    if (run.rows.length >= cloth.rows) { toggle(run, 0); continue; }
    const weft = firstFitting(run, respectDye);
    if (!weft) { toggle(run, 0); continue; }
    const want = desiredMask(run, weft);
    if (run.mask !== want) {
      let acted = false;
      for (let i = 0; i < cloth.cols; i++) {
        if (((run.mask >> i) & 1) !== ((want >> i) & 1)) {
          if (toggle(run, i)) { acted = true; break; }
        }
      }
      if (!acted) {
        if (!throwShuttle(run, weft)) toggle(run, 0);
      }
      continue;
    }
    if (!throwShuttle(run, weft)) toggle(run, 0);
  }
  return run;
}

// Link-blind bot: plans the whole row's toggle sequence up front
// as if the threads were independent, then executes it in order —
// issuing toggle(1) for the follower whenever the plan says so.
// A denied toggle is dropped from the plan; if the plan cannot
// reach the desired mask it throws anyway, faults, unpicks, and
// retries the row until the budget runs out.
function linkBlindRun(cloth) {
  const run = startRun(cloth.id);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < 200) {
    const rows = run.rows;
    if (rows.length > 0 && !rows[rows.length - 1].ok) { unpick(run); continue; }
    if (run.rows.length >= cloth.rows) { toggle(run, 0); continue; }
    const weft = firstFitting(run, true);
    if (!weft) { toggle(run, 0); continue; }
    const want = desiredMask(run, weft);
    // Plan: every thread whose state differs, in index order.
    const plan = [];
    for (let i = 0; i < cloth.cols; i++) {
      if (((run.mask >> i) & 1) !== ((want >> i) & 1)) plan.push(i);
    }
    let planBlocked = false;
    for (const i of plan) {
      if (run.phase !== 'playing') break;
      if (!toggle(run, i)) planBlocked = true; // denied: dropped, not retried
    }
    if (planBlocked && run.mask !== want) {
      // The plan cannot reach the mask — throw anyway and eat the fault.
      if (!throwShuttle(run, weft)) toggle(run, 0);
    } else if (run.mask === want) {
      if (!throwShuttle(run, weft)) toggle(run, 0);
    } else {
      toggle(run, 0); // still working toward the mask
    }
  }
  return run;
}

// Throw-first-colour bot: never reads the pattern's colour need —
// it weaves with the first pot that still has dips (madder first)
// and toggles toward the shed that colour would want.
function throwFirstRun(cloth) {
  const run = startRun(cloth.id);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < 200) {
    const rows = run.rows;
    if (rows.length > 0 && !rows[rows.length - 1].ok) { unpick(run); continue; }
    if (run.rows.length >= cloth.rows) { toggle(run, 0); continue; }
    const weft = WEFTS.find((c) => (run.dye[c] || 0) > 0);
    if (!weft) { toggle(run, 0); continue; }
    const want = desiredMask(run, weft);
    if (run.mask !== want) {
      let acted = false;
      for (let i = 0; i < cloth.cols; i++) {
        if (((run.mask >> i) & 1) !== ((want >> i) & 1)) {
          if (toggle(run, i)) { acted = true; break; }
        }
      }
      if (!acted && !throwShuttle(run, weft)) toggle(run, 0);
      continue;
    }
    if (!throwShuttle(run, weft)) toggle(run, 0);
  }
  return run;
}

function randomRun(cloth, seed) {
  const rng = mulberry32(seed);
  const run = startRun(cloth.id);
  let guard = 0;
  while (run.phase === 'playing' && guard++ < 200) {
    const a = Math.floor(rng() * 8);
    if (a < 4) toggle(run, Math.floor(rng() * cloth.cols));
    else if (a < 7) throwShuttle(run, WEFTS[a - 4]);
    else unpick(run);
  }
  return run;
}

for (const cloth of CLOTHS) {
  const sol = solve(cloth);
  check(`cloth ${cloth.id} ${cloth.name}: solver finds a solution`, sol !== null);
  if (sol) {
    const run = startRun(cloth.id);
    for (const a of sol.path) {
      if (a.type === 'toggle') toggle(run, a.i);
      else if (a.type === 'throw') throwShuttle(run, a.colour);
      else unpick(run);
    }
    check(`cloth ${cloth.id}: decision bot clears within budget`,
      run.phase === 'won' && run.turns <= cloth.budget,
      `phase=${run.phase} turns=${run.turns}/${cloth.budget}`);
    check(`cloth ${cloth.id}: decision bot turns == par (${cloth.par})`,
      sol.turns === cloth.par, `solver=${sol.turns}`);
  }

  const idle = startRun(cloth.id);
  check(`cloth ${cloth.id}: no-input bot loses`, idle.phase !== 'won');

  let wins = 0;
  const SEEDS = 500;
  for (let s = 0; s < SEEDS; s++) {
    if (randomRun(cloth, 1000 + cloth.id * 101 + s).phase === 'won') wins++;
  }
  check(`cloth ${cloth.id}: random-act bot wins 0/${SEEDS}`, wins === 0, `wins=${wins}`);

  const greedy = greedyRun(cloth, true);
  if (cloth.id === 1) {
    check(`cloth 1: greedy bot clears the tutorial at par (honest teaching)`,
      greedy.phase === 'won' && greedy.turns === cloth.par,
      `phase=${greedy.phase} turns=${greedy.turns}`);
  } else {
    check(`cloth ${cloth.id}: greedy bot FAILS (dye trap / linked pair / warp-colour lie)`,
      greedy.phase === 'lost', `phase=${greedy.phase} turns=${greedy.turns}`);
  }

  // M4: every one-strategy bot fails every non-tutorial cloth.
  const oneStrategy = [
    ['dye-blind', greedyRun(cloth, false)],
    ['link-blind', linkBlindRun(cloth)],
    ['throw-first-colour', throwFirstRun(cloth)],
  ];
  for (const [name, r] of oneStrategy) {
    if (cloth.id === 1) {
      check(`cloth 1: ${name} bot may clear the tutorial (honest teaching)`,
        r.phase === 'won' || r.phase === 'lost', `phase=${r.phase}`);
    } else {
      check(`cloth ${cloth.id}: ${name} bot FAILS (systems interact)`,
        r.phase === 'lost', `phase=${r.phase} turns=${r.turns}`);
    }
  }
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');
