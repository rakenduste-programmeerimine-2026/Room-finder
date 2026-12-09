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
    Unknown --> Pending: "Uuenda ruumide nimekirja" (state not known: not read yet, or the sync is not configured)
    Allowed --> Pending: "Uuenda ruumide nimekirja"
    Waiting --> Allowed: the next refresh time passes
    Pending --> Refreshed: the list was read (rooms read again, success toast)
    Pending --> Waiting: refused, next refresh in the future
    Pending --> Allowed: refused with no next time, or an error (error toast)
    Unknown --> Unknown: state read fails (error toast)
    Refreshed --> Unknown: the room group editor is closed and opened again
    Waiting --> Unknown: the room group editor is closed and opened again
```

## States

| State | Meaning | Source |
|---|---|---|
| Unknown | the sync state has not been read yet, or the backend's sync is not configured (GET /api/rooms/sync answers `state: null`); the button is on | [UNDERSTANDING] #55 Unconfirmed decisions; #94 |
| Allowed | "Viimati uuendatud …" is shown; the button is on | [REQUIREMENT #55] "shows when the list was last synced" |
| Waiting | the button is off, with "Uuesti saab uuendada alates …" in Tallinn time | [REQUIREMENT #55] "disabled for the rest of the day after a refresh"; [REQUIREMENT #54] "24 h since last sync" |
| Pending | "Uuendan…", the button is off and busy; reading ASIO takes 25–40 s | [UNDERSTANDING] #54 |
| Refreshed | the button stays off while the room group editor is open, with "Uuesti saab uuendada alates …", because the backend answers from when the next refresh is allowed (#94); the panel's state lives in the editor, so opening it again starts at Unknown and the state read moves it to Waiting | [UNDERSTANDING] #55 Unconfirmed decisions; [UNDERSTANDING] #94 Unconfirmed decisions |

## Unknowns

- The state is read once, when the editor opens (#94). The button cannot know that someone else refreshed the list after that; the backend then refuses, and the panel moves to Waiting.
