# Admin panel (user interface)

Status: implicit
Code locations: `src/app/_components/admin-panel.tsx` (access), `admin-event-types.tsx` (a decision), `admin-data.ts` (each section's read and reload); the port `src/app/_ports/admin.ts`, chosen in `admin-context.tsx` (#73).
Decision: keep implicit [UNDERSTANDING]: two small `useState` machines, each covered by `admin-panel.test.tsx`.
Analysis: none; no bug came from it.

## Access

```mermaid
stateDiagram-v2
    [*] --> Checking
    Checking --> Open: access is "admin"
    Checking --> Closed: "no_access" or "unavailable"
    Checking --> Failed: the check fails
```

| State | Meaning | Source |
|---|---|---|
| Checking | "Kontrollin ligipääsu…" | [UNDERSTANDING] |
| Open | the four sections: rooms, event types, warning date, class rules | [PROMPT #73] "An admin panel to edit the room class rules (#68) and single rooms' complexity and restriction" |
| Closed | "Admini sisselogimine pole veel valmis, seega paneel on suletud." until admins can sign in, or "Sul pole administraatori õigusi." | [PROMPT #72] "Supabase login for admins only (Recommended)"; `PLACEHOLDER(#72, #74)` |
| Failed | "Ligipääsu ei õnnestunud kontrollida. Laadi leht uuesti." | [UNDERSTANDING] |

There is no way from Closed or Failed except loading the page again. Without Supabase settings the stand-in admin answers "admin".

## An event type decision

```mermaid
stateDiagram-v2
    [*] --> Waiting
    Waiting --> Asking: Kinnita or Lükka tagasi
    Asking --> Waiting: Loobu
    Asking --> Saving: Jah, kinnita / Jah, lükka tagasi
    Saving --> [*]: saved (success toast, the queue is read again)
    Saving --> Waiting: fails (error toast with the backend's message)
```

| State | Meaning | Source |
|---|---|---|
| Waiting | the type is listed with its user count and two buttons | [PROMPT #73] "a queue of new types used by at least 2 users, each with Approve and Reject" |
| Asking | one more question in place, since a decision cannot be undone | [AUDIT #74] "an approval cannot be undone yet"; the second step is [UNDERSTANDING] |
| Saving | buttons off, "Salvestan…" | [UNDERSTANDING] |

Only one type can be in Asking at a time: asking about another moves the first back to Waiting.

## Saving a room, a class rule or the date

Each row keeps its own inputs. "Salvesta" is on only when something changed and the input is valid. A save that succeeds reads the section again; one that fails keeps the input and shows the backend's message. A room whose capacity becomes known moves down the list, because rooms with an unknown capacity come first (#49).
