# Room list refresh button

Status: implicit
Code locations: `src/app/_components/room-sync-panel.tsx` (`RoomSyncPanel`: `state`, `pending`, `refreshed`, `now`); the port `RoomSync` in `src/app/_ports/ports.ts`. The server side is [Room sync](room-sync.md).
Decision: keep implicit [UNDERSTANDING]: three flags and a timer, covered by `room-sync-panel.test.tsx`.
Analysis: none; no bug came from it.

## Diagram

```mermaid
stateDiagram-v2
    [*] --> Unknown
    Unknown --> Allowed: state read, next refresh not in the future
    Unknown --> Waiting: state read, next refresh in the future
    Unknown --> Pending: "Uuenda ruumide nimekirja" (state not readable yet, #94)
    Allowed --> Pending: "Uuenda ruumide nimekirja"
    Waiting --> Allowed: the next refresh time passes
    Pending --> Refreshed: the list was read (rooms read again, success toast)
    Pending --> Waiting: refused, next refresh in the future
    Pending --> Allowed: refused with no next time, or an error (error toast)
```

## States

| State | Meaning | Source |
|---|---|---|
| Unknown | the sync state has not been read, or cannot be read yet; the button is on | [UNDERSTANDING] #55 Unconfirmed decisions; PLACEHOLDER(#94) |
| Allowed | "Viimati uuendatud …" is shown; the button is on | [REQUIREMENT #55] "shows when the list was last synced" |
| Waiting | the button is off, with "Uuesti saab uuendada alates …" in Tallinn time | [REQUIREMENT #55] "disabled for the rest of the day after a refresh"; [REQUIREMENT #54] "24 h since last sync" |
| Pending | "Uuendan…", the button is off and busy; reading ASIO takes 25–40 s | [UNDERSTANDING] #54 |
| Refreshed | the button stays off until the page is loaded again, because the backend answers no next time after a refresh that ran | [UNDERSTANDING] #55 Unconfirmed decisions; #94 |

## Unknowns

- The button cannot know that someone else refreshed the list meanwhile; the backend then refuses, and the panel moves to Waiting.
