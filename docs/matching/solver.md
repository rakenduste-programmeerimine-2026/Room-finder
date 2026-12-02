# Solver for the time and room matching

Status: decided in #16. Implemented in #22 (matching) and #23 (search endpoint).
Sources: `[REQUIREMENT]` quotes an issue or the team task description, `[DECISION #16]` is the user's answer recorded there, `[UNCONFIRMED #16]` is Claude's choice, open to change (Standing rule 10), `[AUDIT]` names the agent report it comes from.

## Decision

Google OR-Tools CP-SAT chooses the best room and start time. It runs in one small Python Vercel Function next to the Next.js app. Everything else stays in TypeScript.

- `[REQUIREMENT #16]` "Google OR tools kirjutab 1 parima aja ja ruumi kombinatsiooni backendi ja see saadetakse vastusena frontendi."
- `[DECISION #16]` "explicitly use an OR solver", "Google OR-Tools CP-SAT", "yes, allow Python for the solver only", "approve, fail with clear error, write the issue for the database role".

## The model

One search chooses exactly one pair (room `r`, start `t`) for an event of `duration_minutes` = `d`.

**Candidates** `[UNCONFIRMED #16]`

- Rooms: the search's `room_items`, rank `i` from 0 to `n − 1`.
- Starts: every 15 minutes inside each range without slots, from `range.start` to `range.end − d`. Overlapping and touching ranges are joined first, whatever day or period they are in, also across a tool and a CSV period (#31 Decisions: "Join overlapping days"), so an event may run across midnight. A range with slots offers only its slots, each an exact start `[slot.start, slot.start + d)`; a slot must be at least `d` long. The 15-minute step is the same in UTC and in Tallinn local time, because the offset is a whole number of hours. A range or slot is first clipped to its day's stored UTC bounds (#22 Decisions: "it should be clipped"); the database already keeps ranges inside their day. Complexity weights outside 0–1 fail the search with `MatchError("invalid_weight")`, and the solver rejects integers beyond ±(2^53 − 1) with HTTP 400.

**Hard constraints** (a pair that breaks one is never sent to the solver)

- The room has no ASIO booking overlapping `[t, t + d)`.
- `rooms.capacity ≥ attendees`, when `attendees` is given.
- `[t, t + d)` lies inside the union of all ranges, whatever day they are in (data model 5.4: "the solver takes the union"; #31 Decisions: "do not use days internally use intervals").
- The room's complexity weight is above 0 `[UNCONFIRMED #16]`.

**Objective**, lexicographic, in this order `[UNCONFIRMED #16]`

| Tier | Goal | Depends on | Definition |
|---|---|---|---|
| 1. Clash cost | min | start | Sum of rank weights `K − k` of the chosen curricula (or their chosen courses) with a class overlapping `[t, t + d)`; `k` from 0 for `K` curricula. 0 without curricula. |
| 2. Room fit | max | room | `round(100 × weight) × (n − i)`: complexity weight times rank factor, kept as an integer. |
| 3. Start | min | start | Earliest start. |
| 4. Room rank | min | room | `i`. |

The tiers give a unique optimum, so the result is deterministic.

**Output** (data model 5.5, `SearchResult` port)

- `best`: the chosen pair, or `null` when no pair is feasible.
- `unsuitable_groups`: the chosen curricula (or courses) whose classes overlap `best`, with those classes as `conflicts`.
- `score` for display: room fit (0–1) × (1 − clash cost / total of all rank weights) `[UNCONFIRMED #16]`.

## Where each part runs

```mermaid
flowchart LR
  A[Route Handler or Server Action<br/>#23, runs in after()] --> B[ASIO scraper + cache<br/>#21]
  B --> C[Candidates, hard constraints,<br/>clash costs, pruning<br/>TypeScript #22]
  C -->|columnar JSON, shared secret| D[Python Vercel Function<br/>OR-Tools CP-SAT]
  D -->|chosen indices| C
  C --> E[searches.status / result]
```

- **TypeScript:** reading the search, scraping and caching, candidates, hard constraints, clash costs, pruning, and checking the solver's answer (the chosen pair must be one that was sent; TypeScript recomputes the score).
- **Python:** only the CP-SAT model and solve, about 130 lines with the HTTP handler and the command line for tests, a plain handler with no web framework `[UNCONFIRMED #16]`.
- **Ports and adapters:** a `Solver` port in TypeScript (`src/lib/matching/solver.ts`) with an HTTP adapter for Python. Plain enumeration in TypeScript is the stub adapter and the test oracle, never a production fallback `[DECISION #16]`.

## Pruning before the solver `[AUDIT performance-analyst, #16]`

Up to 200 rooms × 20k starts is 4 million pairs: too large for the 4.5 MB request limit and for CP-SAT's memory. TypeScript drops pairs that are worse than another pair on every tier, so the optimum is never lost:

1. Per room, keep a start only if its clash cost is lower than at every earlier free start of that room.
2. Per start, keep only the rooms on the Pareto front of (fit, rank).

**Bound, independent of the data** `[AUDIT tests, #22]`: rooms of one complexity class share a weight, so among the free rooms of a class at a start, the best-ranked one has the highest fit and rule 2 drops the rest. At most one room per class survives at each start, so pairs ≤ 5 × starts ≤ 5 × 20k = 100k, the cap. Measured at that size: 6.0 s. More than 100k pairs would fail the search with a clear error `[UNCONFIRMED #16]`.

How many pairs are left in practice depends on the data and must not be relied on. Rule 1 keeps a start only at a new record low of the room's clash cost: for irregular timetables that is about ln(starts) per room, but clash that keeps falling all semester (courses ending one by one) keeps far more. Synthetic TLÜ semesters with cancellations, moved classes, every-other-week labs, half-semester courses, block weeks and holidays (`src/lib/matching/testing/tlu-model.ts`) keep 42–75 pairs from 3,500–10,140 starts.

## Solving `[AUDIT performance-analyst, #16]`

- One Boolean per pair, `AddExactlyOne`.
- One solve per tier, each fixing the previous tier's optimum. A single weighted objective could overflow 64-bit integers at these sizes.
- No solution hints `[DECISION #22]`. Any single pair is a valid solution and presolve finds each optimum almost at once, so hints save nothing. Measured locally: at 100k pairs, adding them cost about 0.86 s per tier, and dropping them brought the solve from 9.4 s to 6.0 s (10k pairs: 0.66 s). **When solver functionality is added** (several events at once, constraints that link pairs), an independent agent (`performance-analyst`) checks whether hints are worth adding back.
- `num_workers = 1`: the function has about one vCPU, and one worker keeps ties deterministic.
- Complexity weights become integers with `Math.round(w * 100)`, never `w * 100`.

## Limits and failure `[UNCONFIRMED #16]`

| Constant | Value |
|---|---|
| Day length | any (#31 Decisions: "Any interval"); `day_too_long` is no longer raised |
| Search horizon | ≤ about 26 ASIO fetch weeks |
| Candidate starts | ≤ about 20k |
| Pairs after pruning | ≤ 100k |
| Solver call from TypeScript, including cold start | 15 s |
| CP-SAT time limit, all tiers together | 10 s |
| Request body of the Python function | ≤ 4.5 MB (413 above, 400 when empty) |
| Displayed score | rounded to 2 decimals |
| Internal search deadline | search loads until 240 s, the final check until 250 s, within the run route's `maxDuration = 300` (#23 Decisions: "Use Vercel's 300 s", "Tighten + stuck rule"); a search still running after 300 s is shown as failed |

A cap exceeded, a solver error or a solver timeout sets `status = failed` with a clear `error` `[DECISION #16]`.

## ASIO and caching

- `[DECISION #16]` "use caching, scraping is allowed". Recorded in #5.
- ASIO data is cached across searches per (resource, Tallinn week) for 2 hours in Vercel's Runtime Cache (`'use cache: remote'`, #21 Decisions). Requests are deduplicated within a search.
- Fetching from ASIO, not the solver, is the expected bottleneck `[AUDIT performance-analyst, #16]`. Rooms are filtered by capacity and weight before fetching, and only weeks containing candidate starts are fetched.

## Testing

- TypeScript only (`CLAUDE.md` Stack). A contract test sends random and boundary instances to the Python solver and checks that its pair equals the enumeration oracle's pair: no pairs, one pair, ties, large coefficients, 200 rooms × 100 starts, malformed input and the 100k pair cap. The weight boundaries (0, 0.004, 0.005, 0.01) and the other caps are tested in TypeScript (`match.test.ts`, `candidates.test.ts`).
- A second test checks that pruning never changes the oracle's answer.
- The test fails, never skips, when Python is missing. CI installs Python and OR-Tools for it (`.github/workflows/ci.yml`, with the user's permission in #22). Locally, see the README.

## Alternatives considered `[AUDIT library-auditor and performance-analyst, #16]`

| Option | Outcome |
|---|---|
| Plain TypeScript enumeration | Exact and fastest, but not an OR solver. Kept as the test oracle. |
| `highs`, `glpk.js` (WebAssembly MIP) | Not chosen. `glpk.js` is GPL-3.0. |
| `javascript-lp-solver`, `yalps` (pure JS) | Not chosen. |
| `node_or_tools` | Routing only, native module. Rejected. |
| All matching in Python | Duplicates types and validation; raw intervals may exceed 4.5 MB. Rejected. |
| Solver on a separate host | Only if the Python bundle does not fit Vercel's limit. New infrastructure, needs approval again. |

## Open items

- #45 (Database & quality): Python in CI is done in #22; still open are the Vercel Python runtime, region, `maxDuration`, shared secret, preview protection, and the measured bundle size. OR-Tools with its dependencies is estimated at 170–240 MB, close to Vercel's Python function size limit.
- Library audit of the Python handler and the OR-Tools pin: done for #22 (`ortools==9.15.6755`, Python 3.14, standard library only).
- Frontend: `src/app/_lib/complexity.ts` can import `DEFAULT_COMPLEXITY_WEIGHTS` from `src/lib/matching/types.ts` and drop its `PLACEHOLDER(#22)`.
- ~~#23: document the `searches.status` state machine~~ Done: `docs/automata/search-lifecycle.md`.
