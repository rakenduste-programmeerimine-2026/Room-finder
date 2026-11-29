# Search lifecycle

Status: explicit (the `search_status` enum), with an implicit stuck rule
Code locations: `searches.status`, `result`, `error`, `updated_at` (data model 4.3); `src/app/_ports/searches.ts` (insert, stuck rule); `src/lib/search/start.ts` and `src/app/api/searches/[id]/run/route.ts` (claim); `src/lib/search/run.ts` and `store.ts` (done, failed).
Decision: explicit by design for the status; the stuck rule stays a read-time rule until `searches` gets a `started_at` column (#57).
Analysis: none.

## Diagram

```mermaid
stateDiagram-v2
    [*] --> pending: the UI inserts the search (user's session)
    pending --> running: run route claims it (server key; only if still pending)
    pending --> pending: run route refuses (400, 401, 404, 409, 503)
    running --> done: the search finds an answer, or none fits
    running --> failed: any error, with an Estonian message
    pending --> Stuck: read 300 s after its last change
    running --> Stuck: read 300 s after its last change
    Stuck --> [*]: shown as failed
    done --> [*]
    failed --> [*]
```

`Stuck` is not stored: the UI's adapter reports such a search as `failed` with "Otsing ei lõppenud ettenähtud aja jooksul. Proovi uuesti."

## States

| State | Meaning | Source |
|---|---|---|
| pending | saved by the user, not yet claimed | [REQUIREMENT data model 4.3] "the client inserts a `pending` row" (#23) |
| running | claimed by the run route; the search runs after the response | [REQUIREMENT #23] "Use Vercel's 300 s (Recommended)" |
| done | `result` holds the answer (data model 5.5) | [REQUIREMENT #23] acceptance criteria |
| failed | `error` holds a short Estonian message | [REQUIREMENT #23] "Estonian text (Recommended)" |
| Stuck (read only) | pending or running 300 s after `updated_at` | [REQUIREMENT #23] "Tighten + stuck rule (Recommended)"; counting from `updated_at`, and covering `pending` too, is [UNDERSTANDING] (#23 Unconfirmed decisions) |

## Transitions

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| — | `Searches.start` | session (anonymous sign-in) | pending | data model 4.3, 6 |
| pending | POST run | caller's own search, still pending, server key configured | running, answer 202 | [UNDERSTANDING] atomic claim (#23 Unconfirmed decisions) |
| pending | POST run | not a uuid / no session / not the caller's / already claimed / no server key | pending, answer 400 / 401 / 404 / 409 / 503 | same |
| running | stored input cannot be searched (room not in `rooms`, curriculum without `asio_id`) | none | failed, at once | [REQUIREMENT #23] "Fail the search" |
| running | search ends | answer or none | done | [REQUIREMENT #23] |
| running | any error | none | failed | [REQUIREMENT #21] "Fail with a clear error (Recommended)" |
| pending or running | status read | now − `updated_at` ≥ 300 s | shown as failed | [REQUIREMENT #23] "Tighten + stuck rule" |

## Unknowns

- An owner's rename (`update (name)`) changes `updated_at` and so restarts the stuck clock (#57 asks for `started_at`).
- If the run route answers 503 (no server key), the search stays pending; `start` rejects, so the UI never polls it, and the stuck rule ends it after 300 s.
- If a write of `done` or `failed` itself fails, the search stays running; the stuck rule shows it as failed after 300 s.
