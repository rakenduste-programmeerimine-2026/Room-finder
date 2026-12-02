# Course search

Status: implicit
Code locations: `src/app/_components/course-search.tsx` (`CourseSearch`: the text, the `found` state and a `live` flag per request); `src/app/_lib/curricula.ts` (`courseQuery`).
Decision: keep implicit [UNDERSTANDING]. It is one text field, a 400 ms timer and a flag that marks whether a request still answers the current text. `course-search.test.tsx` covers it.
Analysis: none; no bug came from it.

## Diagram

```mermaid
stateDiagram-v2
    [*] --> Short
    Short --> Typing: text of 3 to 64 characters
    Short --> TooLong: more than 64 characters
    TooLong --> Typing: shortened to 3 to 64 characters
    Typing --> Typing: text changes (timer starts again)
    Typing --> Searching: 400 ms without typing
    Searching --> Found: answer to the latest text
    Searching --> Failed: error for the latest text (error toast)
    Searching --> Typing: text changes (the answer to the old text is ignored)
    Found --> Typing: text changes
    Failed --> Typing: text changes
    Typing --> Short: fewer than 3 characters
    Searching --> Short: fewer than 3 characters (the answer is ignored)
    Found --> Short: fewer than 3 characters
    Failed --> Short: fewer than 3 characters
    Typing --> TooLong: more than 64 characters
    Searching --> TooLong: more than 64 characters (the answer is ignored)
    Found --> TooLong: more than 64 characters
    Failed --> TooLong: more than 64 characters
    Searching --> [*]: "Valmis" closes the search (the answer is ignored)
```

## States

| State | Meaning | Source |
|---|---|---|
| Short | fewer than 3 characters after spaces are collapsed; nothing is asked, and a hint is shown | [REQUIREMENT #48] "fewer than 3 characters returns none without asking ASIO" (port comment) |
| TooLong | more than 64 characters; nothing is asked, and the field is marked | [AUDIT] `/api/courses` refuses it with "Otsing on liiga pikk (kuni 64 märki)." [UNDERSTANDING] the UI says so before asking |
| Typing | a valid text, waiting 400 ms for typing to stop; earlier results stay visible | [UNDERSTANDING] #48 Unconfirmed decisions: "about 400 ms after typing stops" |
| Searching | the request for the latest text is out | [UNDERSTANDING] |
| Found | up to 50 courses; one already chosen shows "Lisatud", and at 200 chosen nothing more can be added | [REQUIREMENT #79] "lists the results to add to that curriculum's `courses`"; 200 [AUDIT] `is_valid_group_items` |
| Failed | the request failed; the backend's message is an error toast (one at a time) | [REQUIREMENT] `docs/ui/mockup.md`: "Request errors and warnings are toasts" |

## Transitions

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| any | text changes | 3–64 characters | Typing | [UNDERSTANDING] |
| any | text changes | fewer than 3 characters | Short; the hint "Sisesta vähemalt 3 märki." is shown | [REQUIREMENT #48] (port comment) |
| any | text changes | more than 64 characters | TooLong; nothing is asked | [AUDIT] `/api/courses` |
| Typing | 400 ms pass | – | Searching | [UNDERSTANDING] #48 Unconfirmed decisions |
| Searching | answer arrives | it answers the latest text | Found or Failed | [UNDERSTANDING] |
| Searching | answer arrives | an older text, or the search was closed | unchanged; the answer is ignored | [UNDERSTANDING] (#79 Unconfirmed decisions: ignore instead of cancel, as the port has no `AbortSignal`) |
| Found | "Lisa" | fewer than 200 courses chosen | Found; the course is added at the end of the curriculum's courses | [REQUIREMENT #79]; the order [UNDERSTANDING] (#79 Unconfirmed decisions) |

## Unknowns

- An old request is ignored, not cancelled, so ASIO still answers it on the server (#48: the route has no cancel).
