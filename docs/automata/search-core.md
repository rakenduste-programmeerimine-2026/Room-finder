# Search core

Status: implicit
Code locations: `src/lib/search/search.ts` (`search`): the `pages` map (which ASIO pages are read, and whether fresh), the `rounds` and `recalculations` counters, and the two nested loops.
Decision: keep implicit [UNDERSTANDING]: one function with two loops, covered by `search.test.ts`, including a comparison with the matching on all the data over 60 random searches.
Analysis: none; no bug came from it.

One search runs once (#23). The ASIO search source below it keeps its own budget and deadline (`docs/automata/asio-search-source.md`).

## Diagram

```mermaid
stateDiagram-v2
    [*] --> Rooms: start
    Rooms --> Failed: ASIO room list fails
    Rooms --> Round: rooms matched by code
    Round --> Failed: first round and the fewest pages exceed the budget
    Round --> Reading: the provisional winner, or CP-SAT's choice, needs unread pages
    Reading --> Round: pages read
    Reading --> Failed: budget or deadline (AsioError)
    Round --> Done: no pair can fit at all
    Round --> Checking: the winner's pages are all read
    Checking --> Done: fresh pages agree
    Checking --> Round: room now booked or clash cost rose, recalculations < 2
    Checking --> Failed: same, after 2 recalculations
```

## States

| State | Meaning | Source |
|---|---|---|
| Rooms | the request's room codes are looked up in ASIO's room list | [UNDERSTANDING] a room ASIO does not list is left out (#23 Unconfirmed decisions) |
| Round | the matching runs on the optimistic input (unread pages are empty); a `Chooser` picks a provisional winner | [REQUIREMENT #23] "Best-first, fill slots (Recommended)"; the chooser is a port until the Lean check decides (#23 Decisions) |
| Reading | the winner's unread pages, topped up to an even number with the next pairs' pages | same |
| Checking | the winner's pages are read again past the cache | [REQUIREMENT #23] "All winner's pages (Recommended)" |
| Done | the answer, or no answer when nothing fits | [REQUIREMENT #23] acceptance criteria |
| Failed | `SearchError` (`budget_too_small`, `unstable`), `AsioError` or `MatchError` | [REQUIREMENT #21] "Fail with a clear error (Recommended)" |

Initial state: Rooms. Final states: Done, Failed.

## Transitions

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| Round | first round | 2 × (groups + 1) > budget | Failed | [UNDERSTANDING] the pre-flight of #23's design; the fewest pages are every group and one room in one week, read and checked |
| Round | provisional winner has unread pages | none | Reading | [REQUIREMENT #23] best-first |
| Round | provisional winner fully read; CP-SAT picks a pair with unread pages | none | Reading | [UNDERSTANDING] CP-SAT and the chooser should agree (unique optimum); if not, the search reads on rather than trust either |
| Round | provisional winner and CP-SAT's choice fully read | none | Checking | [REQUIREMENT #23] "CP-SAT chooses among the fetched pairs" |
| Round | no pair at all | none | Done (best null) | [UNDERSTANDING] the optimistic input is a lower bound, so the real one has no pair either |
| Checking | fresh pages | room free and clash ≤ before | Done | [REQUIREMENT #23] "A cancelled class only improves the answer." |
| Checking | fresh pages | room booked or clash rose; recalculations < 2 | Round | [REQUIREMENT #23] "At most 2 recalculations" |
| Checking | same | recalculations = 2 | Failed (`unstable`) | same, "then fail with a clear error" |

## Unknowns

- A fresh page that shows a class cancelled may make another start better, but the search keeps its answer (#23: a cancelled class only improves the answer).
- Reading stops only through the source's budget and 72 s deadline; the core has no deadline of its own.
