# Room sync

Status: implicit
Code locations: the sync state `lastSyncedAt` and `lastAttemptAt` (#53, today `src/lib/rooms/memory-store.ts`); `src/lib/rooms/sync.ts` (`isDue`, `syncIfDue`, `refreshRooms`); `src/lib/rooms/plan.ts` (`planRoomSync`).
Decision: keep implicit [UNDERSTANDING]: two timestamps and two functions, covered by `sync.test.ts` and the store contract.
Analysis: none; no bug came from it.

## Diagram

```mermaid
stateDiagram-v2
    [*] --> NeverSynced
    NeverSynced --> Attempting: list read (due) or refresh
    Fresh --> Attempting: refresh, last attempt ≥ 24 h ago
    Fresh --> Due: 30 days pass, or 1 Sep / 1 Feb (Tallinn) passes
    Due --> Attempting: list read, last attempt ≥ 24 h ago
    Attempting --> Fresh: ASIO list read and applied
    Attempting --> Cooling: ASIO fails, or the list is too short (nothing changed)
    Cooling --> Attempting: 24 h after the attempt, on a read (if due) or a refresh
```

## States

| State | Meaning | Source |
|---|---|---|
| NeverSynced | no `lastSyncedAt` | [UNDERSTANDING] |
| Fresh | synced less than 30 days ago and no semester start since | [REQUIREMENT #54] "beginning of semester, once a month" |
| Due | 30 days old, or a semester start has passed since | same; dates [UNDERSTANDING] `PLACEHOLDER(#20)` |
| Attempting | an attempt was claimed atomically; one ASIO request | [REQUIREMENT #54] "Lazy, no scheduler (Recommended)" |
| Cooling | the last attempt failed; no new attempt for 24 h | [UNDERSTANDING] #54 Unconfirmed decisions, to spare ASIO |

## Transitions

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| NeverSynced, Due | room list read | last attempt ≥ 24 h ago | Attempting (after the response) | [REQUIREMENT #54] "Lazy, no scheduler" |
| any | refresh | last attempt ≥ 24 h ago | Attempting | [REQUIREMENT #54] "24 h since last sync (Recommended)" |
| any | refresh | last attempt < 24 h ago | unchanged; answers `nextRefreshAt` | same |
| Attempting | list applied | ASIO lists ≥ half of the active synced rooms | Fresh | [UNDERSTANDING] #54 Unconfirmed decisions |
| Attempting | list too short, or ASIO fails | none | Cooling, nothing changed | same |

## Unknowns

- A refresh and a lazy sync share the 24 h: after a lazy sync, a user's refresh is refused for a day.
- A sync that starts but whose write fails leaves the rooms as they were (the store applies one transaction) but counts as the day's attempt.
