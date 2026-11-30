# ASIO page fetcher

Status: implicit
Code locations: `src/lib/asio/http.ts` (`createPageFetcher`): the `running` counter and the `waiting` queue (slots), and the local flow of `fetchPage` (attempts).
Decision: keep implicit [UNDERSTANDING]: two small pieces of state inside one function, covered by `http.test.ts` and `index.test.ts`.
Analysis: none; no bug came from it.

One fetcher is shared by every search in a server instance (`src/lib/asio/index.ts`). It has two parts: the slots, which limit how many requests run at once, and the attempts of one request.

## Diagram

```mermaid
stateDiagram-v2
    state "Slots (per instance)" as Slots {
        [*] --> Free
        Free --> Free: request starts [running < 2] / running + 1
        Free --> Full: request starts and running becomes 2
        Full --> Full: request starts / waits in the queue
        Full --> Full: request ends, queue not empty / the next one runs
        Full --> Free: request ends, queue empty / running − 1
    }
    state "Attempts (per request)" as Attempts {
        [*] --> First
        First --> Done: 2xx
        First --> Failed: 4xx other than 429, or Retry-After over 5 s
        First --> Waiting: network error, timeout, 429 or 5xx
        Waiting --> Second: after Retry-After (≤ 5 s) or 1 s
        Second --> Done: 2xx
        Second --> Failed: anything else
    }
```

## States

| State | Meaning | Source |
|---|---|---|
| Free | fewer than 2 requests run | [REQUIREMENT #21] "The production scraper keeps the polite defaults: concurrency 2, timeout, one retry and Retry-After." |
| Full | 2 requests run; new ones wait in order | same |
| First, Second | the first and the only retry attempt, each with a 15 s timeout | same; 15 s is Claude's choice (#21 Unconfirmed decisions) |
| Waiting | between the attempts; the slot stays held | [UNDERSTANDING] holding the slot keeps the retry polite |
| Done | the page, decoded as windows-1252 | [AUDIT] DTI sample in #21: ASIO sends windows-1252 bytes |
| Failed | an `AsioError` of kind "http" or "network" | [REQUIREMENT #21] "Fail with a clear error (Recommended)" |

Initial states: Free; First. Final states: Done, Failed (the slot is freed either way, `http.test.ts` "frees its slot after a failed request").

## Transitions

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| First | response 2xx | none | Done | [REQUIREMENT #21] |
| First | response 4xx | not 429 | Failed | [UNDERSTANDING] a client error will not change on retry |
| First | 429 or 5xx | Retry-After missing | Waiting 1 s | [UNDERSTANDING] constant open to change |
| First | 429 or 5xx | Retry-After ≤ 5 s | Waiting that long | [REQUIREMENT #21] "Retry-After" |
| First | 429 or 5xx | Retry-After > 5 s | Failed | [UNDERSTANDING] waiting longer would eat into the search's 240 s deadline |
| First | network error or timeout | none | Waiting 1 s | [REQUIREMENT #21] "one retry" |
| Second | any answer | 2xx | Done | same |
| Second | any answer | not 2xx | Failed | same |

## Unknowns

- A request that waits for a slot has no timeout of its own; the search's deadlines (240 s for search loads, 250 s for the final check) only stop new loads from starting.
- The slots are per server instance, so concurrent instances multiply ASIO's load (#21 performance analysis, accepted at this scale).
