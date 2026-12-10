// Hearthloom v0.1.0 — pure simulation core (no DOM, no Canvas).
//
// A 2D loom-weaving puzzle: warp threads run down a cottage loom.
// Each turn the player does ONE thing — toggle ONE warp thread
// (raise/lower it), throw the shuttle (weave one row with the current
// shed + the selected weft colour), or unpick the last woven row
// (dye NOT refunded). Choosing a dye pot is free. Every input is a
// discrete tap, never a hold.
//
// A woven cell shows the weft colour if its thread is raised, else
// the thread's warp colour. A row matches iff every cell's shown
// colour is acceptable for that target cell (a target cell is one
// colour string, or an array of acceptable colours for choice rows).
// A row that does not match is a FAULT row: it still occupies its
// slot, and the cloth cannot finish while any fault stands — the
// fault must be unpicked (costs a turn, dye not refunded) before the
// cloth can complete.
//
// Depth systems seeded at M1 (rules defined + unit-tested here,
// locked in the UI as "?" slots until M4):
//   (a) Dye economy — each weft colour comes from a dye pot with
//       limited dips; a wrong-colour row wastes a dip, and choice
//       rows tempt the player to spend the scarce colour early.
//   (b) Linked threads — some warp threads are tied to a treadle
//       pair: toggling the driver flips the follower too, so the
//       shed can never be set thread-by-thread on late cloths.
//   (c) Pattern orders & deadlines — each cloth is an order
//       (pattern + turn budget); a fault row must be unpicked
//       before the cloth can finish, and the budget decides whether
//       a fault can be afforded.
//
// Mask convention: masks are written as strings with thread 0 FIRST
// (char i is thread i). "0011" means threads 2 and 3 raised.
// In numeric bitmasks, bit i is thread i, so "0011" is 0b1100.
// All C3 target masks have threads 0 and 1 equal — reachable with
// the link, since toggling driver 0 flips follower 1 with it.
//
// Deterministic: cloths are hand-built from fixed numbers; the shed,
// dye, rows, faults and budgets are pure. An exact solver (BFS over
// shed mask x rows woven x dye x woven-row correctness) certifies
// each cloth's par turns.

export const VERSION = '0.1.0';

export const COLOURS = {
  linen: '#e8dcc3',
  madder: '#a63a2e',
  indigo: '#2e4a7a',
  ochre: '#c08a2d',
};

// Weft colours (the dye pots). Linen is warp-only — there is no
// linen dye pot, and throwing linen is not a legal input.
export const WEFTS = ['madder', 'indigo', 'ochre'];

// ---------------------------------------------------------------- cloths
// pattern[row][col]: a colour string, or an array of acceptable
// colours (choice rows). warpColors[col]: the warp colour of that
// thread. links: [[driver, follower], ...] — toggling the driver
// flips the follower too; toggling a follower directly is denied.
// par is the solver-certified minimum (verified by tests/smoke.js);
// budget is par + 3 on every cloth.

function patternFromMasks(warpColors, masks, wefts) {
  // masks: strings, thread 0 first. wefts[row]: the weft for that row.
  return masks.map((m, r) =>
    warpColors.map((w, i) => (m[i] === '1' ? wefts[r] : w)));
}

export const CLOTHS = [
  {
    id: 1,
    name: 'First Thread',
    hint: 'Tap a warp thread to raise it, then throw the shuttle — the row lands in madder.',
    cols: 4, rows: 3,
    warpColors: ['linen', 'linen', 'linen', 'linen'],
    pattern: [
      ['madder', 'madder', 'madder', 'madder'],
      ['madder', 'madder', 'madder', 'madder'],
      ['madder', 'madder', 'madder', 'madder'],
    ],
    dye: { madder: 3, indigo: 0, ochre: 0 },
    links: [],
    // Solution masks (thread-0-first strings) + wefts, for the record:
    // 1111/madder, 1111/madder, 1111/madder — 4 toggles + 3 throws.
    solutionMasks: ['1111', '1111', '1111'],
    solutionWefts: ['madder', 'madder', 'madder'],
    par: 7, budget: 10,
  },
  {
    id: 2,
    name: 'Two Dyes',
    hint: 'Two dye pots now — and the middle row will take either colour. Spend the scarce one wisely.',
    cols: 4, rows: 4,
    warpColors: ['linen', 'linen', 'linen', 'linen'],
    pattern: [
      ['madder', 'madder', 'madder', 'madder'],
      [['madder', 'indigo'], ['madder', 'indigo'], ['madder', 'indigo'], ['madder', 'indigo']],
      ['indigo', 'indigo', 'indigo', 'indigo'],
      ['madder', 'madder', 'madder', 'madder'],
    ],
    dye: { madder: 2, indigo: 2, ochre: 0 },
    links: [],
    // Correct line: 1111/madder, 1111/indigo, 1111/indigo,
    // 1111/madder — the choice row must be indigo, or the madder
    // pot runs dry before the last row. 4 toggles + 4 throws.
    solutionMasks: ['1111', '1111', '1111', '1111'],
    solutionWefts: ['madder', 'indigo', 'indigo', 'madder'],
    par: 8, budget: 11,
  },
  {
    id: 3,
    name: 'The Linked Pair',
    hint: 'Threads 0 and 1 share a treadle — pull one and the other follows. The pattern knows.',
    cols: 4, rows: 4,
    warpColors: ['madder', 'linen', 'linen', 'linen'],
    // Masks (thread-0-first) + wefts, per the design lock:
    // r0 0011/madder, r1 0011/indigo, r2 1100/madder, r3 1111/madder.
    // The pattern rows below are DERIVED from those masks so the
    // spec and the sim can never drift apart.
    pattern: patternFromMasks(
      ['madder', 'linen', 'linen', 'linen'],
      ['0011', '0011', '1100', '1111'],
      ['madder', 'indigo', 'madder', 'madder'],
    ),
    dye: { madder: 3, indigo: 1, ochre: 0 },
    links: [[0, 1]],
    solutionMasks: ['0011', '0011', '1100', '1111'],
    solutionWefts: ['madder', 'indigo', 'madder', 'madder'],
    // 2 + 0 + 3 + 2 toggles + 4 throws = 11. The mask sequence is
    // forced: r0/r1 need threads 2,3 raised (thread 1 must stay
    // down, thread 0's warp is madder so either state shows it);
    // r2 needs threads 0,1 raised; r3 needs all four raised.
    par: 11, budget: 14,
  },
];

export function clothById(id) {
  return CLOTHS.find((c) => c.id === id) || null;
}

export function maskCount(mask) {
  let n = 0;
  let m = mask;
  while (m) { n += m & 1; m >>= 1; }
  return n;
}

// Mask string (thread 0 first) -> numeric bitmask (bit i = thread i).
export function maskStringToBits(s) {
  let bits = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === '1') bits |= (1 << i);
  return bits;
}

// Numeric bitmask -> mask string (thread 0 first).
export function maskBitsToString(bits, cols) {
  let s = '';
  for (let i = 0; i < cols; i++) s += (bits & (1 << i)) ? '1' : '0';
  return s;
}

// ---------------------------------------------------------------- weaving
// The shown colour of each cell in a row woven with the given shed
// mask and weft colour: raised thread -> weft, lowered -> warp.
export function wovenRow(cloth, mask, weft) {
  const out = [];
  for (let i = 0; i < cloth.cols; i++) {
    out.push((mask & (1 << i)) ? weft : cloth.warpColors[i]);
  }
  return out;
}

// A row matches iff every cell's shown colour is acceptable for
// that target cell (string: equal; array: included).
export function rowMatches(cloth, rowIndex, shown) {
  const target = cloth.pattern[rowIndex];
  for (let i = 0; i < cloth.cols; i++) {
    const cell = target[i];
    if (Array.isArray(cell)) {
      if (!cell.includes(shown[i])) return false;
    } else if (shown[i] !== cell) {
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------- run state

export function createRun(cloth) {
  return {
    cloth,
    mask: 0, // shed bitmask, bit i = thread i raised
    dye: { ...cloth.dye },
    rows: [], // woven rows, in order: { mask, weft, ok }
    turns: 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    deniedReason: null, // 'linked' | 'dye' | 'done' | 'unpick' | 'budget' | 'none'
    lastToggle: null, // { thread, raised } — the game animates + announces this
    lastThrow: null, // { row, ok, weft, mask } — the game animates this row landing
    lastUnpick: null, // { row, weft } — the row just pulled out
    failReason: null, // 'budget' on a loss
    score: 0,
    scoreParts: null, // { clear, rows, efficiency } on a win, { rows } on a loss
  };
}

export function startRun(clothId) {
  const cloth = clothById(clothId);
  if (!cloth) return null;
  return createRun(cloth);
}

export function rowsWoven(run) {
  return run.rows.length;
}

export function rowsOk(run) {
  let n = 0;
  for (const r of run.rows) if (r.ok) n++;
  return n;
}

export function faultsPending(run) {
  return run.rows.length - rowsOk(run);
}

export function finishScore(run) {
  const good = rowsOk(run);
  if (run.phase === 'won') {
    const spare = Math.max(0, run.cloth.budget - run.turns);
    run.scoreParts = { clear: 1000, rows: good * 100, efficiency: spare * 50 };
    run.score = 1000 + good * 100 + spare * 50;
  } else {
    run.scoreParts = { rows: good * 100 };
    run.score = good * 100;
  }
  return run.score;
}

// Clear ranks: S within 1 of par, A within 4, B any other clear.
export function rankFor(run) {
  if (run.phase !== 'won') return null;
  if (run.turns <= run.cloth.par + 1) return 'S';
  if (run.turns <= run.cloth.par + 4) return 'A';
  return 'B';
}

function loseIfBudgetSpent(run) {
  if (run.phase === 'playing' && run.turns >= run.cloth.budget) {
    run.phase = 'lost';
    run.failReason = 'budget';
    finishScore(run);
  }
}

// Is thread i a follower in any link? Followers cannot be toggled
// directly — only through their driver.
function followerOf(cloth, i) {
  for (const [driver, follower] of cloth.links) {
    if (follower === i) return driver;
  }
  return -1;
}

// Toggle ONE warp thread (1 turn). Toggling a driver flips its
// follower too. Returns true if the toggle happened.
export function toggle(run, i) {
  run.deniedReason = null;
  run.lastToggle = null;
  if (run.phase !== 'playing') { run.deniedReason = 'done'; return false; }
  if (!Number.isInteger(i) || i < 0 || i >= run.cloth.cols) { run.deniedReason = 'none'; return false; }
  if (followerOf(run.cloth, i) >= 0) { run.deniedReason = 'linked'; return false; }
  if (run.turns >= run.cloth.budget) { run.deniedReason = 'budget'; return false; }
  run.mask ^= (1 << i);
  for (const [driver, follower] of run.cloth.links) {
    if (driver === i) run.mask ^= (1 << follower);
  }
  run.turns++;
  run.lastToggle = { thread: i, raised: (run.mask & (1 << i)) !== 0 };
  loseIfBudgetSpent(run);
  return true;
}

// Throw the shuttle (1 turn): weave one row with the current shed +
// the given weft colour. Consumes one dip of that dye. A row that
// does not match the pattern is a fault row — it occupies its slot
// and must be unpicked before the cloth can finish. Win is checked
// BEFORE the budget-loss check on the completing throw.
export function throwShuttle(run, colour) {
  run.deniedReason = null;
  run.lastThrow = null;
  if (run.phase !== 'playing') { run.deniedReason = 'done'; return false; }
  if (!WEFTS.includes(colour)) { run.deniedReason = 'none'; return false; }
  if (run.rows.length >= run.cloth.rows) { run.deniedReason = 'done'; return false; }
  if ((run.dye[colour] || 0) <= 0) { run.deniedReason = 'dye'; return false; }
  if (run.turns >= run.cloth.budget) { run.deniedReason = 'budget'; return false; }
  run.dye[colour]--;
  const rowIndex = run.rows.length;
  const shown = wovenRow(run.cloth, run.mask, colour);
  const ok = rowMatches(run.cloth, rowIndex, shown);
  run.rows.push({ mask: run.mask, weft: colour, ok });
  run.turns++;
  run.lastThrow = { row: rowIndex, ok, weft: colour, mask: run.mask };
  if (run.rows.length === run.cloth.rows && faultsPending(run) === 0) {
    run.phase = 'won';
    finishScore(run);
  } else {
    loseIfBudgetSpent(run);
  }
  return true;
}

// Unpick the last woven row (1 turn, dye NOT refunded).
export function unpick(run) {
  run.deniedReason = null;
  run.lastUnpick = null;
  if (run.phase !== 'playing') { run.deniedReason = 'done'; return false; }
  if (run.rows.length === 0) { run.deniedReason = 'unpick'; return false; }
  if (run.turns >= run.cloth.budget) { run.deniedReason = 'budget'; return false; }
  const removed = run.rows.pop();
  run.turns++;
  run.lastUnpick = { row: run.rows.length, weft: removed.weft };
  loseIfBudgetSpent(run);
  return true;
}

// ---------------------------------------------------------------- solver
// BFS over (shed mask, rows woven, dye tuple, woven-row correctness
// bitmask). Returns { turns, path } where path is the sequence of
// actions {type:'toggle',i} | {type:'throw',colour} |
// {type:'unpick'} for the fewest turns from the starting state, or
// null if unsolvable. The decision bot replays the path through the
// public toggle/throwShuttle/unpick hooks (tests/bot.js).
//
// State notes: rows are woven in order, so the next row to weave is
// index rowsWoven; okMask bit r says whether woven row r matched.
// Unpick clears the top bit (the last woven row). A throw while a
// fault stands is legal — the fault simply stays pending — but it
// can never be part of a shortest solution, so BFS still finds par.

function dyeKey(dye) {
  return WEFTS.map((c) => dye[c] || 0).join(',');
}

function bfsFrom(cloth, mask, rowsWovenCount, dye, okMask) {
  const keyOf = (m, r, d, ok) => m + ',' + r + ',' + d + ',' + ok;
  const seen = new Set();
  const startNode = {
    mask, rows: rowsWovenCount, dye: { ...dye }, okMask,
    turns: 0, path: [],
  };
  seen.add(keyOf(mask, rowsWovenCount, dyeKey(dye), okMask));
  const queue = [startNode];
  while (queue.length > 0) {
    const cur = queue.shift();
    // Goal: every row woven, no fault standing.
    if (cur.rows === cloth.rows && cur.rows - maskCount(cur.okMask & ((1 << cur.rows) - 1)) === 0) {
      return { turns: cur.turns, path: cur.path };
    }
    // Toggles: drivers + unlinked threads only (followers are
    // never directly toggleable).
    for (let i = 0; i < cloth.cols; i++) {
      if (followerOf(cloth, i) >= 0) continue;
      let m2 = cur.mask ^ (1 << i);
      for (const [driver, follower] of cloth.links) {
        if (driver === i) m2 ^= (1 << follower);
      }
      const k = keyOf(m2, cur.rows, dyeKey(cur.dye), cur.okMask);
      if (!seen.has(k)) {
        seen.add(k);
        queue.push({
          mask: m2, rows: cur.rows, dye: { ...cur.dye }, okMask: cur.okMask,
          turns: cur.turns + 1, path: [...cur.path, { type: 'toggle', i }],
        });
      }
    }
    // Throws: any weft colour with dye left, while rows remain.
    if (cur.rows < cloth.rows) {
      for (const colour of WEFTS) {
        if ((cur.dye[colour] || 0) <= 0) continue;
        const shown = wovenRow(cloth, cur.mask, colour);
        const ok = rowMatches(cloth, cur.rows, shown);
        const okMask2 = ok ? (cur.okMask | (1 << cur.rows)) : cur.okMask;
        const dye2 = { ...cur.dye };
        dye2[colour]--;
        const k = keyOf(cur.mask, cur.rows + 1, dyeKey(dye2), okMask2);
        if (!seen.has(k)) {
          seen.add(k);
          queue.push({
            mask: cur.mask, rows: cur.rows + 1, dye: dye2, okMask: okMask2,
            turns: cur.turns + 1, path: [...cur.path, { type: 'throw', colour }],
          });
        }
      }
    }
    // Unpick: only while a row is woven.
    if (cur.rows > 0) {
      const okMask2 = cur.okMask & ~(1 << (cur.rows - 1));
      const k = keyOf(cur.mask, cur.rows - 1, dyeKey(cur.dye), okMask2);
      if (!seen.has(k)) {
        seen.add(k);
        queue.push({
          mask: cur.mask, rows: cur.rows - 1, dye: { ...cur.dye }, okMask: okMask2,
          turns: cur.turns + 1, path: [...cur.path, { type: 'unpick' }],
        });
      }
    }
  }
  return null;
}

export function solve(cloth) {
  return bfsFrom(cloth, 0, 0, { ...cloth.dye }, 0);
}

// Solve from a live run state (used by the in-game autopilot/demo
// so it can recover from any position, not just the cloth start).
export function solveFrom(run) {
  let okMask = 0;
  run.rows.forEach((r, idx) => { if (r.ok) okMask |= (1 << idx); });
  return bfsFrom(run.cloth, run.mask, run.rows.length, { ...run.dye }, okMask);
}

// Deterministic RNG for bot harnesses.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
