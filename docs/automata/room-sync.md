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
    Attempting --> Cooling: ASIO fails, a page of a class that is not synced or the class links are missing, or the list is too short (nothing changed)
    Cooling --> Attempting: 24 h after the attempt, on a read (if due) or a refresh
```

## States

| State | Meaning | Source |
|---|---|---|
| NeverSynced | no `lastSyncedAt` | [UNDERSTANDING] |
| Fresh | synced less than 30 days ago and no semester start since | [REQUIREMENT #54] "beginning of semester, once a month" |
| Due | 30 days old, or a semester start has passed since | same; dates [UNDERSTANDING] `PLACEHOLDER(#20)` |
| Attempting | an attempt was claimed atomically; the room list, then one page per room class, one at a time (about 14 ASIO requests, #68) | [REQUIREMENT #54] "Lazy, no scheduler (Recommended)"; class pages [UNDERSTANDING] #68 Unconfirmed decisions |
| Cooling | the last attempt failed; no new attempt for 24 h | [UNDERSTANDING] #54 Unconfirmed decisions, to spare ASIO |

## Transitions

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| NeverSynced, Due | room list read | last attempt ≥ 24 h ago | Attempting (after the response) | [REQUIREMENT #54] "Lazy, no scheduler" |
| any | refresh | last attempt ≥ 24 h ago | Attempting | [REQUIREMENT #54] "24 h since last sync (Recommended)" |
| any | refresh | last attempt < 24 h ago | unchanged; answers `nextRefreshAt` | same |
| any | state read (GET /api/rooms/sync, #94) | none | unchanged; answers `lastSyncedAt` and `nextRefreshAt`, 24 h after the last attempt or null once that has come | [REQUIREMENT #94] "without starting a refresh" |
| Attempting | list applied | the rooms ASIO lists, less places of a class that is not synced (by default VÄLIS) not stored as active before, are ≥ half of the active synced rooms | Fresh; every listed place is stored with `active` = "ASIO lists it", and a class that is not synced reads as inactive through `rooms_effective` | [UNDERSTANDING] #54 Unconfirmed decisions; VÄLIS [REQUIREMENT #68] "Do not sync them", now a default an admin may change [REQUIREMENT #74] "Editable for all", applied at once [REQUIREMENT #74] "Immediately", [REQUIREMENT backend role 2026-12-09] "Switch now" |
| Attempting | list applied, some class pages unread (a failure or the 60 s start limit) | as above | Fresh; the unread classes' rooms keep their class | [UNDERSTANDING] #68 Unconfirmed decisions |
| Attempting | list too short, ASIO fails, or a page of a class that is not synced or the class links are missing | none | Cooling, nothing changed | [UNDERSTANDING] #54, #68 Unconfirmed decisions; the required pages follow the class rules [UNDERSTANDING] #74 Unconfirmed decisions |

Side effect: a refresh that reaches Fresh, also with some class pages unread, renews the curriculum catalogue (`refreshRoomList` calls `refreshCatalogue()`, #48). A refused or failed refresh and the lazy sync leave it alone, because the catalogue has its own monthly edition. [UNDERSTANDING] #48, #54 Unconfirmed decisions: renewing on failure would expire the cache while ASIO may be down.

## Unknowns

- [AUDIT 2026-12-09] The sync reads the class rules from `room_class_rules` and stores each room's class and its own "*" (`asio_restricted`). Effective values come from `rooms_effective` (#69), so a changed rule applies at once. `rooms.restricted` still holds the own or the class's "*" as last synced, for readers of `rooms` that have not moved to the view.

- A refresh and a lazy sync share the 24 h: after a lazy sync, a user's refresh is refused for a day.
- A sync that starts but whose write fails leaves the rooms as they were (the store applies one transaction) but counts as the day's attempt.
