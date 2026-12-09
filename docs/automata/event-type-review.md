# Event type review

Status: implicit
Code locations: a type's state is derived from `searches.event_type` (its owners), `rooms.event_types` (seeded) and the review storage of #87; the queue and decisions in `src/lib/admin/store.ts` (`eventTypeQueue`, `decideEventType`, in-memory until #87) and the actions in `src/lib/admin/server.ts`; sharing in `event_type_popularity()` (data model 4.4, changed by #87).
Decision: keep implicit [UNDERSTANDING]: every state is derived from a count and at most one stored decision, so no invalid combination can be stored; covered by `adminStoreContract`.
Analysis: none; no bug came from it.

A type is keyed case-insensitively and trimmed (`eventTypeKey`); spellings of one key are one type.

## Diagram

```mermaid
stateDiagram-v2
    [*] --> Private: one user types a new type
    [*] --> Shared: seeded in rooms.event_types
    Private --> Queued: a second user uses it
    Queued --> Shared: an admin approves it
    Queued --> Rejected: an admin rejects it
```

## States

| State | Meaning | Source |
|---|---|---|
| Private | used by 1 user; only that user's own searches have it | [REQUIREMENT data model 4.4] a type typed by one user must not leak to others |
| Queued | used by at least 2 different users, not seeded, not decided; listed to admins with its user count, never who used it | [REQUIREMENT #87] "Both: 2 users, then admin (Recommended)" |
| Shared | in everyone's suggestions (`event_type_popularity()`) | [REQUIREMENT #87] "admin confirmation before suggestions are shared with everyone" |
| Rejected | never shared, and not queued again | [UNDERSTANDING] #74 Unconfirmed decisions |

## Transitions

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| none | a search is saved with a new type | not seeded | Private | [AUDIT] `searches.event_type` is free text (1–60 characters) |
| none | seed data | in `rooms.event_types` | Shared | [AUDIT] data model 4.4: seeded types are listed with count 0 |
| Private | a search by another user has the type | ≥ 2 different owners | Queued | [REQUIREMENT #87] |
| Queued | `decideEventType(type, "approved")` | the caller is an admin (#72) | Shared | [REQUIREMENT #87] |
| Queued | `decideEventType(type, "rejected")` | the caller is an admin | Rejected | [REQUIREMENT #87] |
| Shared, Rejected, Private | `decideEventType` | none | unchanged; answers "not waiting" | [UNDERSTANDING] #74 Unconfirmed decisions |

## Unknowns

- A rejected type stays rejected however many users use it later; there is no way back to Queued in the app yet. [UNDERSTANDING]
- Whether an admin may undo an approval. Not asked. [AUDIT 2026-12-09] The database has `undo_event_type_decision()` and `event_type_decisions()` (#87), but no admin action or panel uses them.
- [AUDIT 2026-12-09] The review storage exists (#87) and the admin actions use it through the Supabase `AdminStore` (#74): a type used by 2+ users is shared only once an admin approves it.
