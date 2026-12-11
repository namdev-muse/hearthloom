# Hearthloom

A 2D loom-weaving puzzle. Set the shed on a cottage loom, throw the shuttle, and weave every pattern cloth before the turn budget runs out — while the dye pots run dry and the linked threads decide the day.

**Status:** v1.0.0 (M6 release — PEAK gate met, scorecard avg 2.7, none below 2) — live on GitHub Pages. 12 cloths, solver pars 7 → 30.

![Hearthloom menu](docs/screenshots/menu-1280x720.png)
![Hearthloom gameplay](docs/screenshots/gameplay-1280x720.png)

## How to play

- Tap a **warp thread** on the loom (or keys **1–6**) to raise or lower it — one toggle costs one turn. Tap a **dye pot** to choose the weft colour (free, or **Q/W/E**), then tap **Throw Shuttle** (or **Space**) to weave one row.
- A raised thread lets the weft show; a lowered thread shows the warp. Weave every row of the **pattern book** before the turns run out. A row that does not match the pattern is a **fault** — **Unpick** (**U**) pulls the last woven row out (one turn, the dye is not refunded).
- Each dye pot holds only so many dips — a wrong-colour row wastes one, and some rows accept either of two colours, tempting you to spend the scarce colour early. Some threads share a **treadle**: pulling the driver moves its partner too, and the partner cannot be pulled on its own.
- Score rewards clearing, rows woven, and turns to spare — the clear screen breaks the total down (Clear + Rows + Efficiency). Best score and rank are saved per cloth: **S** within 1 of par · **A** within 4 · **B** any other clear.
- Every toggle clacks, every throw whooshes the shuttle across the fell line with a fading trail, faults thud with a shake and a snarl in the cloth, and clears chime with a shockwave; the generative music lifts as rows are woven — past half the cloth the melody jumps an octave and a fifth joins in — and every denied input names its reason, with the linked-thread denial naming the driver to pull instead. Restart has its own cue (a fresh-warp sweep and toast), the HUD score now runs live as clean rows land (100 each), and every denied input thuds softly so it reads physically. The HUD tracks rows, turns left, weft and score; the pattern book always shows the target, the dye left, and the next row to weave. Vertically **striped** cells are where the warp thread itself shows and **banded** cells are where the weft shows (dyed warp threads carry their colour on the loom, too), and the Treadle & Ledger names each choice row's two colours outright — “Row 3 takes Madder or Ochre.”
- Keyboard: 1–6 toggle threads, Q/W/E choose dye, Space throws, U unpicks, R restarts, P pauses, M mutes. Touch: tap threads, pots and the shuttle button.
- Settings: volume, screen-shake strength, music, sound effects, flashing effects, large text, high contrast — plus a live performance readout (fps + render scale). An FPS guard steps the render scale down automatically if the frame rate stays low.

## Cloths

| # | Cloth | Rows | Par turns | Budget |
|---|-------|------|-----------|--------|
| 1 | First Thread | 3 | 7 | 10 |
| 2 | Two Dyes | 4 | 8 | 11 |
| 3 | The Linked Pair | 4 | 11 | 14 |
| 4 | Ochre Dawn | 5 | 13 | 16 |
| 5 | Five Threads | 5 | 15 | 18 |
| 6 | The Second Treadle | 6 | 16 | 19 |
| 7 | Warp of Two Colours | 6 | 19 | 22 |
| 8 | Six Threads | 6 | 22 | 25 |
| 9 | The Long Cloth | 7 | 24 | 27 |
| 10 | Choice & Consequence | 7 | 27 | 30 |
| 11 | The Treadle Dance | 8 | 29 | 32 |
| 12 | The Master Cloth | 8 | 30 | 33 |

Cloth 1 teaches: one colour, one shed, generous budget — toggle, throw, watch the row land. Cloth 2 teaches two colours and dye limits: its middle row takes either colour, but spending madder there starves the last row. Cloth 3 teaches the first linked pair: threads 0 and 1 share a treadle, and the pattern's masks (0011, 0011, 1100, 1111) are only reachable through the link. Cloth 4 introduces the third dye pot, ochre, with the same choice-row trap. Cloth 5 widens the loom to five threads. Cloth 6 returns to the treadle — this time the driver thread is madder warp, so the colour-derived shed splits the pair and only the link reaches it. Cloth 7 dyes the warp itself: indigo and madder warp threads show their colour lowered, so the shed you need is not the shed you see. Cloth 8 widens to six threads. Cloths 9–12 combine everything — long cloths, two treadle pairs, two choice rows, dye counted to the dip — with pars rising 24 → 27 → 29 → 30. Every cloth's par is the BFS solver's minimum, and the difficulty curve rises with the systems, not just the numbers.

## Depth systems (M4 — live)

- **Dye economy:** each weft colour comes from a dye pot with limited dips; a wrong-colour row wastes a dip, and choice rows tempt the scarce colour early. The dye readout names the pot and dips left.
- **Linked threads:** some warp threads are tied to a treadle pair — toggling the driver moves the follower too, so the shed can never be set thread-by-thread on late cloths. Every pair is drawn as a knotted treadle cord on the loom (both pairs on the two-treadle cloths) and named in the pattern book: “Thread 1 pulls thread 2.”
- **Pattern orders & deadlines:** each cloth is an order (pattern + turn budget); a fault row must be unpicked (costs a turn, dye not refunded) before the cloth can finish. The pattern book's **Treadle & Ledger** readout (unlocked at M4 from the M1 "?" slots) keeps the order in view — rows woven, turns until due, faults standing, dips left, choice rows — state only, never advice. The systems interact: links decide which sheds are reachable, dye decides which colours can be thrown when, and the deadline decides whether a fault can be afforded. Bot gates prove it: greedy, dye-blind, link-blind and throw-first-colour bots all fail every cloth from C2 to C12; only a searching decision bot clears all 12, each in exactly par turns.

## Tech

Vanilla Canvas 2D + Web Audio synth SFX, no build step. Pure sim in `physics.js` (shed/dye/rows/faults, BFS solver), presentation in `game.js`. Tests: `npm test` (smoke + bot gates), `npm run render-check`, `npm run tail-check`, `npm run screenshots`.

## Development

Built milestone by milestone (quality over quantity): each milestone ships only when playtested fun in a real browser. See `docs/DEVLOG.md`.

## License

MIT
