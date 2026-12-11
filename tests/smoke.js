// Hearthloom v0.5.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, COLOURS, WEFTS, CLOTHS, clothById, createRun, startRun,
  toggle, throwShuttle, unpick, solve, solveFrom, wovenRow, rowMatches,
  rankFor, rowsWoven, rowsOk, faultsPending, maskCount,
  maskStringToBits, maskBitsToString, mulberry32, driverOf,
  treadlePairs, choiceRowCount, choiceRowsDetail, orderStatus,
} from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Hearthloom ' + VERSION);
check('version is 0.5.0', VERSION === '0.5.0', VERSION);
check('palette is linen/madder/indigo/ochre',
  COLOURS.linen === '#e8dcc3' && COLOURS.madder === '#a63a2e' &&
  COLOURS.indigo === '#2e4a7a' && COLOURS.ochre === '#c08a2d',
  JSON.stringify(COLOURS));
check('weft colours are madder/indigo/ochre (linen is warp-only)',
  WEFTS.join(',') === 'madder,indigo,ochre');

// --- treadle drivers (M3: the linked denial names the driver) --------------
check('driverOf names the driver for a follower (C3: thread 1 <- thread 0)',
  driverOf(clothById(3), 1) === 0);
check('driverOf names the second driver on a two-pair cloth (C10: thread 5 <- thread 4)',
  driverOf(clothById(10), 5) === 4);
check('driverOf is -1 for a free thread (C3 thread 2, C1 thread 0)',
  driverOf(clothById(3), 2) === -1 && driverOf(clothById(1), 0) === -1);

// --- mask string convention -----------------------------------------------
// Masks are written thread-0-first: char i is thread i. "0011" means
// threads 2 and 3 raised.
check('mask "0011" is threads 2+3 (thread-0-first strings)',
  maskStringToBits('0011') === 0b1100 && maskStringToBits('1100') === 0b0011,
  `0011->${maskStringToBits('0011').toString(2)} 1100->${maskStringToBits('1100').toString(2)}`);
check('mask round-trips through bits',
  maskBitsToString(maskStringToBits('0011'), 4) === '0011' &&
  maskBitsToString(maskStringToBits('1100'), 4) === '1100');
check('maskCount counts bits', maskCount(0) === 0 && maskCount(0b101) === 2 && maskCount(0b1111) === 4);

// --- cloth data sanity ----------------------------------------------------
check('12 cloths defined', CLOTHS.length === 12);
check('cloth names are unique', new Set(CLOTHS.map((c) => c.name)).size === CLOTHS.length);
// M2 difficulty curve: solver par strictly increasing from C3 on
// (C1/C2 are the tutorial pair, pars 7 and 8).
{
  const pars = CLOTHS.map((c) => c.par);
  const increasing = pars.slice(2).every((p, i) => i === 0 || p > pars.slice(2)[i - 1]);
  check('pars strictly increase from C3 on (11, 13, 15, 16, 19, 22, 24, 27, 29, 30)',
    increasing && JSON.stringify(pars) === JSON.stringify([7, 8, 11, 13, 15, 16, 19, 22, 24, 27, 29, 30]),
    pars.join(','));
}
for (const c of CLOTHS) {
  check(`cloth ${c.id} ${c.name}: pattern dims match cols x rows`,
    c.pattern.length === c.rows && c.pattern.every((r) => r.length === c.cols));
  check(`cloth ${c.id}: warpColors length matches cols`, c.warpColors.length === c.cols);
  check(`cloth ${c.id}: dye pots are non-negative`, Object.values(c.dye).every((v) => v >= 0));
  check(`cloth ${c.id}: links reference real threads`,
    c.links.every(([d, f]) => d >= 0 && d < c.cols && f >= 0 && f < c.cols && d !== f));
  check(`cloth ${c.id}: budget is par + 3`, c.budget === c.par + 3, `par=${c.par} budget=${c.budget}`);
  const run = startRun(c.id);
  check(`cloth ${c.id}: starting state is NOT won (no-input loses)`, run.phase === 'playing');
  check(`cloth ${c.id}: starting shed is all lowered`, run.mask === 0);
  const sol = solve(c);
  check(`cloth ${c.id}: solver finds a solution`, sol !== null);
  if (sol) {
    check(`cloth ${c.id}: solver turns match par ${c.par}`, sol.turns === c.par, `solver=${sol.turns}`);
    check(`cloth ${c.id}: solver turns within budget`, sol.turns <= c.budget);
  }
}

// --- C3 pattern is derived from the design-lock masks ---------------------
{
  const c3 = clothById(3);
  check('C3 pattern row 0 is madder/linen/madder/madder (mask 0011, madder)',
    JSON.stringify(c3.pattern[0]) === JSON.stringify(['madder', 'linen', 'madder', 'madder']),
    JSON.stringify(c3.pattern[0]));
  check('C3 pattern row 1 is madder/linen/indigo/indigo (mask 0011, indigo)',
    JSON.stringify(c3.pattern[1]) === JSON.stringify(['madder', 'linen', 'indigo', 'indigo']),
    JSON.stringify(c3.pattern[1]));
  check('C3 pattern row 2 is madder/madder/linen/linen (mask 1100, madder)',
    JSON.stringify(c3.pattern[2]) === JSON.stringify(['madder', 'madder', 'linen', 'linen']),
    JSON.stringify(c3.pattern[2]));
  check('C3 pattern row 3 is all madder (mask 1111, madder)',
    c3.pattern[3].every((cell) => cell === 'madder'));
  check('C3 target masks all have threads 0 and 1 equal (reachable with the link)',
    c3.solutionMasks.every((m) => m[0] === m[1]), c3.solutionMasks.join(','));
  // The solver's own replay must land on the intended masks + wefts.
  const sol = solve(c3);
  const run = startRun(3);
  const masks = [];
  const wefts = [];
  for (const a of sol.path) {
    if (a.type === 'toggle') toggle(run, a.i);
    else if (a.type === 'throw') {
      throwShuttle(run, a.colour);
      masks.push(maskBitsToString(run.rows[run.rows.length - 1].mask, 4));
      wefts.push(a.colour);
    } else unpick(run);
  }
  check('C3 solver replay weaves the intended masks 0011,0011,1100,1111',
    masks.join(',') === c3.solutionMasks.join(','), masks.join(','));
  check('C3 solver replay uses the intended wefts madder,indigo,madder,madder',
    wefts.join(',') === c3.solutionWefts.join(','), wefts.join(','));
}

// --- solver replay lands on the recorded solution masks/wefts -------
// Every cloth records its solver-certified solution line; the replay
// must reproduce it exactly (free warp-colour bits mean the replay
// can differ from the design masks — C7/C11 — so the record is the
// solver's line, not the design's).
for (const c of CLOTHS) {
  const sol = solve(c);
  const run = startRun(c.id);
  const masks = [];
  const wefts = [];
  for (const a of sol.path) {
    if (a.type === 'toggle') toggle(run, a.i);
    else if (a.type === 'throw') {
      throwShuttle(run, a.colour);
      masks.push(maskBitsToString(run.rows[run.rows.length - 1].mask, c.cols));
      wefts.push(a.colour);
    } else unpick(run);
  }
  check(`cloth ${c.id}: solver replay weaves the recorded solution masks`,
    masks.join(',') === c.solutionMasks.join(','), masks.join(','));
  check(`cloth ${c.id}: solver replay uses the recorded solution wefts`,
    wefts.join(',') === c.solutionWefts.join(','), wefts.join(','));
  check(`cloth ${c.id}: solver replay wins at par ${c.par}`,
    run.phase === 'won' && run.turns === c.par, `phase=${run.phase} turns=${run.turns}`);
  // The recorded solution line really does weave the pattern: every
  // row woven from its solution mask + weft matches the target.
  check(`cloth ${c.id}: solution line matches every pattern row`,
    c.solutionMasks.every((m, r) =>
      rowMatches(c, r, wovenRow(c, maskStringToBits(m), c.solutionWefts[r]))));
}

// --- wovenRow / rowMatches --------------------------------------------------
{
  const c1 = clothById(1);
  check('wovenRow: raised thread shows weft, lowered shows warp',
    JSON.stringify(wovenRow(c1, 0b1010, 'madder')) === JSON.stringify(['linen', 'madder', 'linen', 'madder']));
  check('rowMatches: all-madder row matches all-madder target',
    rowMatches(c1, 0, ['madder', 'madder', 'madder', 'madder']));
  check('rowMatches: a linen cell fails an all-madder target',
    !rowMatches(c1, 0, ['madder', 'linen', 'madder', 'madder']));
  const c2 = clothById(2);
  check('rowMatches: choice row accepts either listed colour',
    rowMatches(c2, 1, ['madder', 'madder', 'madder', 'madder']) &&
    rowMatches(c2, 1, ['indigo', 'indigo', 'indigo', 'indigo']));
  check('rowMatches: choice row rejects a third colour',
    !rowMatches(c2, 1, ['ochre', 'ochre', 'ochre', 'ochre']));
}

// --- toggle / link ----------------------------------------------------------
{
  const run = startRun(3);
  const ok = toggle(run, 0);
  check('C3: toggling driver 0 flips follower 1 too (mask 0011)',
    ok && run.mask === 0b0011 && run.turns === 1 && run.lastToggle.thread === 0 && run.lastToggle.raised === true,
    `mask=${run.mask.toString(2)} turns=${run.turns}`);
  const denied = toggle(run, 1);
  check('C3: toggling follower 1 directly is denied (named reason, no turn spent)',
    denied === false && run.deniedReason === 'linked' && run.turns === 1 && run.mask === 0b0011);
  const run1 = startRun(1);
  toggle(run1, 2);
  check('C1: toggling an unlinked thread flips only that thread',
    run1.mask === 0b0100 && run1.turns === 1);
  const bad = toggle(run1, 9);
  check('toggle with a bad thread index is denied (named reason, no turn spent)',
    bad === false && run1.deniedReason === 'none' && run1.turns === 1);
}

// --- throw / dye / fault / unpick -------------------------------------------
{
  const run = startRun(1);
  // C1 needs all four threads raised; throw with the shed down.
  const ok = throwShuttle(run, 'madder');
  check('throw weaves a row and spends a dip + a turn',
    ok && rowsWoven(run) === 1 && run.dye.madder === 2 && run.turns === 1);
  check('throw with the wrong shed weaves a FAULT row (phase still playing)',
    run.rows[0].ok === false && faultsPending(run) === 1 && run.phase === 'playing');
  check('lastThrow names the fault row', run.lastThrow && run.lastThrow.ok === false && run.lastThrow.row === 0);
  const undone = unpick(run);
  check('unpick removes the fault row (dye NOT refunded, turn spent)',
    undone && rowsWoven(run) === 0 && run.dye.madder === 2 && run.turns === 2 && faultsPending(run) === 0);
  check('lastUnpick names the pulled row', run.lastUnpick && run.lastUnpick.row === 0 && run.lastUnpick.weft === 'madder');
  const empty = unpick(run);
  check('unpick with nothing woven is denied (named reason, no turn spent)',
    empty === false && run.deniedReason === 'unpick' && run.turns === 2);
}
{
  // Dye exhaustion: C2 has exactly 2 madder dips.
  const run = startRun(2);
  for (let i = 0; i < 4; i++) toggle(run, i);
  throwShuttle(run, 'madder');
  throwShuttle(run, 'madder');
  check('C2: two madder throws empty the madder pot', run.dye.madder === 0);
  const denied = throwShuttle(run, 'madder');
  check('throw with an empty pot is denied (named reason, no turn spent)',
    denied === false && run.deniedReason === 'dye' && run.turns === 6);
  const badColour = throwShuttle(run, 'linen');
  check('throw with a warp-only colour is denied (named reason)',
    badColour === false && run.deniedReason === 'none' && run.turns === 6);
}
{
  // A fault row blocks the finish until unpicked — but the fix must
  // fit the budget, so fault early (cheap) rather than late.
  const run = startRun(1);
  throwShuttle(run, 'madder'); // row 0 fault: shed still down (turn 1)
  check('early fault row stands (phase still playing)', faultsPending(run) === 1 && run.phase === 'playing');
  unpick(run); // pull the fault (turn 2, dye NOT refunded)
  check('unpicking the fault leaves an empty loom, dye still spent',
    rowsWoven(run) === 0 && run.dye.madder === 2 && run.turns === 2);
  for (let i = 0; i < 4; i++) toggle(run, i); // shed 1111 (turns 3-6)
  throwShuttle(run, 'madder'); // turn 7 — but the madder pot is dry now!
  check('the wasted dip matters: only 1 madder left, the cloth cannot finish on madder alone',
    run.rows.length === 1 && run.dye.madder === 1 && run.phase === 'playing');
}
{
  // Full cloth with a fault standing does NOT win, and no further
  // row can be woven until the fault is unpicked.
  const run = startRun(1);
  for (let i = 0; i < 4; i++) toggle(run, i);
  throwShuttle(run, 'madder'); // row 0 good
  toggle(run, 0); // drop thread 0
  throwShuttle(run, 'madder'); // row 1 fault
  check('fault row stands while later rows are woven', faultsPending(run) === 1 && rowsWoven(run) === 2);
  toggle(run, 0); // raise thread 0 again
  throwShuttle(run, 'madder'); // row 2 good, cloth full but faulted
  check('full cloth with a fault standing does NOT win', run.phase === 'playing' && rowsWoven(run) === 3);
  const denied = throwShuttle(run, 'madder');
  check('throw on a fully-woven cloth is denied (named reason)',
    denied === false && run.deniedReason === 'done');
}

// --- win before budget-loss on the completing throw -------------------------
{
  // Win is checked BEFORE budget loss on the completing throw.
  // Drive to two good rows (6 turns), then place the run one turn
  // short of the budget and throw the completing row.
  const run = startRun(1);
  for (let i = 0; i < 4; i++) toggle(run, i);
  throwShuttle(run, 'madder');
  throwShuttle(run, 'madder');
  check('two good rows woven, 6 turns spent', rowsWoven(run) === 2 && run.turns === 6 && run.phase === 'playing');
  run.turns = run.cloth.budget - 1; // 9 of 10 — white-box boundary setup
  throwShuttle(run, 'madder'); // turn 10 = budget, completing throw
  check('completing throw on the last turn WINS (win checked before budget loss)',
    run.phase === 'won' && run.turns === 10, `phase=${run.phase} turns=${run.turns}`);
  const after = toggle(run, 0);
  check('acting after the run ends is denied (named reason)',
    after === false && run.deniedReason === 'done');
}

// --- budget exhaustion ------------------------------------------------------
{
  const run = startRun(1);
  for (let i = 0; i < run.cloth.budget; i++) toggle(run, 0); // waste every turn
  check('wasting the budget loses with named reason',
    run.phase === 'lost' && run.failReason === 'budget', `phase=${run.phase} fail=${run.failReason}`);
  check('lost run scores only its good rows', run.score === 0 && run.scoreParts.rows === 0);
}

// --- score / rank -------------------------------------------------------------
{
  const run = startRun(1);
  const sol = solve(run.cloth);
  for (const a of sol.path) {
    if (a.type === 'toggle') toggle(run, a.i);
    else if (a.type === 'throw') throwShuttle(run, a.colour);
    else unpick(run);
  }
  check('replaying the solver path wins cloth 1 at par', run.phase === 'won' && run.turns === 7);
  check('optimal play ranks S', rankFor(run) === 'S', `rank=${rankFor(run)}`);
  check('score is 1000 clear + 100/row + 50/turn spare (1450 at par on C1)',
    run.score === 1450 && run.scoreParts.clear === 1000 && run.scoreParts.rows === 300 && run.scoreParts.efficiency === 150,
    `score=${run.score} parts=${JSON.stringify(run.scoreParts)}`);
  check('score parts sum to the score',
    run.scoreParts.clear + run.scoreParts.rows + run.scoreParts.efficiency === run.score);
  const mk = (extraTurns) => {
    const r = startRun(1);
    const s = solve(r.cloth);
    for (const a of s.path) {
      if (a.type === 'toggle') toggle(r, a.i);
      else if (a.type === 'throw') throwShuttle(r, a.colour);
      else unpick(r);
    }
    r.turns = r.cloth.par + extraTurns; // rank reads turns, not the path
    return r;
  };
  check('rank S: within 1 of par', rankFor(mk(1)) === 'S');
  check('rank A: within 4 of par', rankFor(mk(4)) === 'A');
  check('rank B: any other clear', rankFor(mk(5)) === 'B');
  check('rank null when not won', rankFor(startRun(1)) === null);
  check('startRun rejects unknown cloth', startRun(999) === null);
}

// --- determinism / solver recovery -------------------------------------------
{
  const a = wovenRow(clothById(2), 0b1111, 'indigo');
  const b = wovenRow(clothById(2), 0b1111, 'indigo');
  check('woven row is deterministic', JSON.stringify(a) === JSON.stringify(b));
  const r1 = mulberry32(42);
  const r2 = mulberry32(42);
  check('mulberry32 is deterministic', r1() === r2() && r1() === r2());
  // solveFrom recovers from a mid-run state (autopilot/demo brain).
  const run = startRun(2);
  toggle(run, 0); toggle(run, 1); // two toggles toward the shed
  const sol = solveFrom(run);
  check('solveFrom finds a recovery path mid-run', sol !== null);
  if (sol) {
    for (const a2 of sol.path) {
      if (a2.type === 'toggle') toggle(run, a2.i);
      else if (a2.type === 'throw') throwShuttle(run, a2.colour);
      else unpick(run);
    }
    check('solveFrom path wins from the mid-run state', run.phase === 'won', `phase=${run.phase} turns=${run.turns}`);
  }
}

// --- M4 depth readouts (Treadle & Ledger state, no oracle) -----------------
{
  check('treadlePairs names both pairs on C12', JSON.stringify(treadlePairs(clothById(12))) ===
    JSON.stringify([{ driver: 0, follower: 1 }, { driver: 4, follower: 5 }]));
  check('treadlePairs empty on a free cloth (C1)', treadlePairs(clothById(1)).length === 0);
  check('choiceRowCount: C10/C12 have 2, C2 has 1, C1/C3 have 0',
    choiceRowCount(clothById(10)) === 2 && choiceRowCount(clothById(12)) === 2 &&
    choiceRowCount(clothById(2)) === 1 && choiceRowCount(clothById(1)) === 0 &&
    choiceRowCount(clothById(3)) === 0);
  const run = startRun(12);
  let st = orderStatus(run);
  check('orderStatus at C12 start: 0/8 rows, 33 turns left, 8 dips, no faults',
    st.rowsWoven === 0 && st.rowsTotal === 8 && st.turnsLeft === 33 &&
    st.dipsLeft === 8 && st.faults === 0 && st.choiceRows === 2, JSON.stringify(st));
  throwShuttle(run, 'madder'); // shed down: fault row, one dip spent
  st = orderStatus(run);
  check('orderStatus after a fault throw: fault standing, dip spent, turn spent',
    st.faults === 1 && st.dipsLeft === 7 && st.turnsLeft === 32 && st.rowsLeft === 7,
    JSON.stringify(st));
  unpick(run);
  st = orderStatus(run);
  check('orderStatus after unpick: fault cleared, dye NOT refunded',
    st.faults === 0 && st.dipsLeft === 7 && st.rowsWoven === 0, JSON.stringify(st));
  // M5: choice rows named with their two colours for the ledger.
  const cd12 = choiceRowsDetail(clothById(12));
  check('choiceRowsDetail C12: 2 rows, each naming two weft colours',
    cd12.length === 2 && cd12.every((d) => d.colours.length === 2 &&
      d.colours.every((c) => WEFTS.includes(c))), JSON.stringify(cd12));
  check('choiceRowsDetail C2: row 2 (index 1) madder or indigo',
    JSON.stringify(choiceRowsDetail(clothById(2))) ===
    JSON.stringify([{ row: 1, colours: ['madder', 'indigo'] }]));
  check('choiceRowsDetail empty on C1/C3',
    choiceRowsDetail(clothById(1)).length === 0 && choiceRowsDetail(clothById(3)).length === 0);
  check('orderStatus carries choiceDetail for the ledger',
    Array.isArray(orderStatus(startRun(12)).choiceDetail) &&
    orderStatus(startRun(12)).choiceDetail.length === 2);
}

console.log(`smoke: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
