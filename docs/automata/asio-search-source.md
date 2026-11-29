# ASIO search source

Status: implicit
Code locations: `src/lib/asio/source.ts` (`createSearchSource`): the per-search `used` counter, `started` time, the `loaded` map keyed by `room|group:id:monday:any|fresh`, and the `roomList` promise.
Decision: keep implicit [UNDERSTANDING]: the states are a counter, a clock and a map, used by one function and covered by `source.test.ts`.
Analysis: none; no bug came from it.

One source exists per search (#23). It has two parts: the search's budget and deadline, and the state of each week key.

## Diagram

```mermaid
stateDiagram-v2
    state "Search" as S {
        [*] --> Open
        Open --> Open: new week load (used < budget, before deadline)
        Open --> BudgetUsed: new week load makes used = budget
        Open --> PastDeadline: deadline passes
        BudgetUsed --> PastDeadline: deadline passes
    }
    state "Week key (resource, Monday)" as K {
        [*] --> NotLoaded
        NotLoaded --> LoadedAny: week() [search Open]
        NotLoaded --> LoadedFresh: week(fresh) [search Open]
        LoadedAny --> LoadedFresh: week(fresh) [search Open]
        NotLoaded --> NotLoaded: week() [budget used or past deadline] / reject
        LoadedAny --> LoadedAny: week() / same answer
        LoadedFresh --> LoadedFresh: week() or week(fresh) / same answer
    }
```

A "loaded" key holds a promise. If the load failed, the key keeps the failure.

## States

| State | Meaning | Source |
|---|---|---|
| Open | `used < budget` and less than `deadlineMs` since `startedAt`, the request's start (#23: "Tighten + stuck rule") | [REQUIREMENT #21] "budget 150 (resource, week) fetches including cache hits and check re-fetches" (Unconfirmed decisions); deadline 240 s for search loads and 250 s for the final check's fresh loads, [REQUIREMENT #23] "Use Vercel's 300 s (Recommended)" |
| BudgetUsed | `used = budget`; no new week load starts | [REQUIREMENT #21] "A search whose ASIO request budget is too small for its range fails with a clear error rather than returning partial data." (Unconfirmed decisions) |
| PastDeadline | the search deadline (240 s) has passed; no new week or room list load starts, but the final check's fresh loads may until 250 s | [REQUIREMENT #23] "Use Vercel's 300 s (Recommended)" |
| NotLoaded | the search has not asked for this week | [UNDERSTANDING] |
| LoadedAny | loaded from the shared cache (or ASIO on a miss) | [REQUIREMENT #21] "Vercel remote cache (Recommended)" |
| LoadedFresh | loaded from ASIO, skipping the cache, for the final check | [REQUIREMENT #23] "All winner's pages (Recommended)" (it replaced "only the winner's keys that came from the cache") |

Initial states: Open; every key NotLoaded. No final state: the source is dropped when the search ends.

## Transitions

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| NotLoaded | `week(r, m)` | search Open | LoadedAny, `used + 1` | [REQUIREMENT #21] "Count hits too (Recommended)" |
| NotLoaded | `week(r, m, {fresh})` | search Open | LoadedFresh, `used + 1` | [REQUIREMENT #23] as above |
| LoadedAny | `week(r, m, {fresh})` | search Open | LoadedFresh, `used + 1` | [REQUIREMENT #23] as above |
| LoadedFresh | `week(r, m, {fresh})` | none | LoadedFresh, same promise | [REQUIREMENT #23] "A key re-fetched once is never fetched again in the same search." |
| LoadedFresh | `week(r, m)` | none | LoadedFresh, same promise | [UNDERSTANDING] a fresher answer serves a plain request |
| LoadedAny | `week(r, m)` | none | LoadedAny, same promise | [UNDERSTANDING] once per search |
| NotLoaded | `week(…)` | BudgetUsed | NotLoaded, rejects `AsioError("budget")` | [REQUIREMENT #21] as for BudgetUsed |
| NotLoaded or LoadedAny | `week(…)` that needs a new load, not fresh | PastDeadline | unchanged, rejects `AsioError("deadline")` | [REQUIREMENT #23] as for PastDeadline |
| NotLoaded or LoadedAny | `week(…, {fresh})` | PastDeadline, before 250 s | LoadedFresh, `used + 1` | [REQUIREMENT #23] the final check may pass the search deadline |
| NotLoaded or LoadedAny | `week(…, {fresh})` | 250 s or later | unchanged, rejects `AsioError("deadline")` | same |
| any | `week(r, m)` with `m` not a Monday | none | unchanged, rejects `RangeError` | [UNDERSTANDING] ASIO weeks start on Monday |
| — | `rooms()` first call | before the deadline | room list loaded once, not counted | [UNDERSTANDING] not a (resource, week) load |
| — | `rooms()` first call | PastDeadline | rejects `AsioError("deadline")` | [UNDERSTANDING] |

## Unknowns

- A load that fails stays failed for the rest of the search and still counts against the budget. Whether a failed week should be retried once later in the same search is open [UNDERSTANDING].
- A load that started before the deadline may finish after it; the source does not cancel it [UNDERSTANDING].
- LoadedAny → LoadedFresh when the budget is used up: the check re-fetch is rejected. Whether #23 should reserve budget for the final check is open [UNDERSTANDING].
