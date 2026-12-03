# Admin panel (user interface)

Status: implicit
Code locations: `src/app/_components/admin-panel.tsx` (access), `admin-event-types.tsx` (a decision), `admin-data.ts` (each section's read and reload); the port `src/app/_ports/admin.ts`, the backend's actions in `admin-actions.ts`, chosen in `admin-context.tsx` (#73).
Decision: keep implicit [UNDERSTANDING]: two small `useState` machines, each covered by `admin-panel.test.tsx`.
Analysis: none; no bug came from it.

## Access

```mermaid
stateDiagram-v2
    [*] --> Checking
    Checking --> Open: the room list answers
    Checking --> Closed: the backend refuses, with its reason
    Checking --> Failed: the check fails
```

| State | Meaning | Source |
|---|---|---|
| Checking | "Kontrollin ligipääsu…" | [UNDERSTANDING] |
| Open | the four sections: rooms, event types, warning date, class rules | [PROMPT #73] "An admin panel to edit the room class rules (#68) and single rooms' complexity and restriction" |
| Closed | the backend's reason: "Administraatori tööriistad ei ole veel seadistatud." until the admin tables exist (#72, #69, #87), "Selleks on vaja administraatori õigusi." or "Seanss puudub. Logi uuesti sisse." | [AUDIT #74] `src/lib/admin/server.ts`; the access check through the room list is [UNDERSTANDING] |
| Failed | "Ligipääsu ei õnnestunud kontrollida. Laadi leht uuesti." | [UNDERSTANDING] |

There is no way from Closed or Failed except loading the page again. Without Supabase settings the stand-in admin opens the panel.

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
| Asking | one more question in place, since a decision cannot be undone; focus is on "Loobu", and goes back to the pressed button after it | [AUDIT #74] "an approval cannot be undone yet"; the second step is [UNDERSTANDING] |
| Saving | buttons off, "Salvestan…"; once saved, focus goes to the section heading | [UNDERSTANDING] |

Only one type can be in Asking at a time: asking about another moves the first back to Waiting.

## Saving a room, a class rule or the date

Each row keeps its own inputs. "Salvesta" is on only when something changed and the input is valid. A save that succeeds reads the section again; one that fails keeps the input and shows the backend's message. After a save, focus goes to the row's first field (a room or a class) or to the section heading (the date), since the button turns off. A room whose capacity becomes known moves down the list, because rooms with an unknown capacity come first (#49). A section that cannot be read says "Laadimine ebaõnnestus." The warning date must be after today in Tallinn, because the backend uses it only while it is ahead.
