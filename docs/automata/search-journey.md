# Search journey (user interface)

Status: explicit (design; being built)
Code locations: Composing, event: `src/app/_components/event-fields.tsx` (#37, #25); rooms and weights: `room-picker.tsx`, `complexity-weights.tsx` (#25); time windows: `time-window-tool.tsx` (#26); summary and "Leia aeg ja ruum": `search-summary.tsx` (#27). RoomGroupEditor: `room-group-editor.tsx` (#25). `search-form.tsx` holds them and switches between Composing and RoomGroupEditor. Submitting, Waiting, Result and NoResult (#27): the states and transitions are `nextRun` in `src/app/_lib/search-run.ts`; `search-journey.tsx` runs them and shows `search-waiting.tsx` and `search-result.tsx`. Curricula in Composing: `curriculum-picker.tsx`; CurriculumGroupEditor: `curriculum-group-editor.tsx` (#32). Components are in `src/app/_components/`. CSV upload: the states are `CsvState` in `src/app/_lib/csv.ts`, run by `useCsvUpload` and shown by `CsvUpload` and `PageFileDrop` in `csv-upload.tsx` (#33)
Decision: explicit by design
Analysis: none

The path of one organiser through the app, from opening it to the result. Screens refer to the frames in [`docs/ui/mockup.md`](../ui/mockup.md); UI-n are the open questions listed there. "Data model" means `docs/data-model.md` (merged with PR #35).

## Diagram

```mermaid
stateDiagram-v2
    [*] --> Composing: open app (anonymous session)
    Composing --> Composing: edit an input
    Composing --> RoomGroupEditor: edit or create room group
    RoomGroupEditor --> Composing: save, save as new name, cancel
    RoomGroupEditor --> RoomGroupEditor: save fails
    Composing --> CurriculumGroupEditor: edit or create curriculum group
    CurriculumGroupEditor --> Composing: save, save as new name, overwrite, cancel
    CurriculumGroupEditor --> CurriculumGroupEditor: save fails
    Composing --> Submitting: find time and room [required inputs valid]
    Submitting --> Submitting: button pressed again
    Submitting --> Waiting: search created
    Submitting --> Composing: request fails (error toast)
    Waiting --> Waiting: status still pending or running, or the check fails
    Waiting --> Result: done, best found
    Waiting --> NoResult: done, best is null
    Waiting --> Composing: failed or timed out (error toast)
    Waiting --> Composing: stop waiting
    Submitting --> Composing: stop waiting
    Result --> Composing: change inputs / new search
    NoResult --> Composing: change inputs / new search
    note right of Composing: the header's logo, title and "Uus otsing" lead here, empty, from any state (#122)
```

## States

| State | Meaning | Screen | Source |
|---|---|---|---|
| Composing | The search form; initial state. Inputs stay when the user comes back from another state, unless they start a new search. | 01, 03, 04 | [UNDERSTANDING] |
| RoomGroupEditor | Building, ranking and saving a room group | 02 | [REQUIREMENT #25] "Kasutaja saab moodustada ruumi gruppe ise ja luua eelisjärjestuse ruumide osas, neile nime anda ja neid salvestada." |
| CurriculumGroupEditor | Choosing, changing, ranking and saving curricula and courses | 05 | [REQUIREMENT #32] "Kasutaja saab valida kas varem kokkupandud gruppide seast, valida grupi ja tagantjärele muuta seda ning uue nimega salvestada ja eelisjärjekorra õppekavade vahel koostada." |
| Submitting | The search request is being sent; the loading screen is shown, its first step active | 06 | [UNDERSTANDING] |
| Waiting | The backend collects ASIO data and computes; the loading screen shows `pending` or `running` as the second or third step | 06 | [REQUIREMENT #27] "Igaksjuhuks võiks frontend mingi ooteekraani teha kuni backendilt vastust ootab." |
| Result | The best time and room and the groups it does not suit | 07 | [REQUIREMENT #27] "Frontend kuvab backendist saadetud vastuse ja nimekirja gruppidest kellele see aeg ei sobinud." |
| NoResult | The search finished but no time and room fit | 08 D | [UNDERSTANDING] `result.best` is null (data model 5.5) |

There is no final state: the user can always start a new search.

## Transitions

S is the first local (Europe/Tallinn) date that gets the next-semester warning; the `Semester` port gives the UTC instant of its local midnight (UI-2). [AUDIT] The real adapter reads it from GET /api/semester (`src/lib/semester/`, #20): an admin-set date (#82, read from `get_semester_safe_until()`), or else the start of the first semester, 1 Feb or 1 Sep, that is not yet safe, a semester being safe from 2 months before it starts. [REQUIREMENT #20] "Range ends after cut-off (Recommended)": [AUDIT] the form warns for a date when one of its ranges ends after that instant, as the search does; every range whose end is after its start counts, whatever the event's duration (#83 Decisions: "Iga vahemik, kus algus < lõpp (Recommended)"). As S is a local midnight and a range ends at 24:00 at the latest, this is the same as the date being S or later.

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| [*] | open the app | anonymous session exists or is created | Composing | [REQUIREMENT #17] "Kontot pole vaja luua nagu eelmises andmebaas töötab samal põhimõttel." [REQUIREMENT CLAUDE.md] "Users are identified by Supabase anonymous sign-in (`ensureAnonymousSession` in `src/lib/supabase/`)." |
| Composing | edit an input | – | Composing | [UNDERSTANDING] |
| Composing | enter a time skipped by the spring change (29.03 03:00–03:59) | – | Composing, the range is marked invalid | [REQUIREMENT #26] "Keela + varasem (Recommended)"; a repeated autumn time takes the earlier instant |
| Composing | add another date in the next semester | the set of affected dates grows | Composing, one more warning toast; the banner stays | [UNDERSTANDING] (#26 Unconfirmed decisions) |
| Composing | move a day, or a range within its day, up or down | – | Composing, ranks renumbered | [REQUIREMENT #17] "Võiks kirjas olla, et on kandidaat ajad ja neid võiks ka saada järjestada" (Tormi's review) |
| Composing | add a day | one of its ranges (start before end) ends after S's midnight, so the local date is ≥ S | Composing, warning toast; banner in the time section | [REQUIREMENT #26] "Juhul kui küsitakse andmeid järgmisel poolaastal toimuvate tundide kohta lisa hoiatus" and acceptance criterion "The next-semester warning is shown with toastify." The banner is [UNDERSTANDING] (#17 Unconfirmed decisions). |
| Composing | "Muuda gruppi" or "+ Uus grupp" in Ruumid | – | RoomGroupEditor | [UNDERSTANDING] |
| RoomGroupEditor | save or save under a new name | trimmed name 1–100 characters and not used by the user's other room groups; 1–200 rooms | Composing, success toast, group selected | Saving: [REQUIREMENT #25] "neile nime anda ja neid salvestada". Limits: [UNDERSTANDING] (data model 4.2). |
| RoomGroupEditor | save | name empty, only spaces, over 100 characters or taken; 0 or over 200 rooms; or the request fails | RoomGroupEditor, error toast, changes kept | [UNDERSTANDING] |
| RoomGroupEditor | cancel | – | Composing, saved group unchanged | [UNDERSTANDING] |
| Composing | "Muuda gruppi" or "+ Uus grupp" in Õppekavad | – | CurriculumGroupEditor | [UNDERSTANDING] |
| CurriculumGroupEditor | save a new group, or save under a new name | name rules as for room groups; 1–200 curricula | Composing, success toast, the new group chosen; a changed group's source stays | Saving: [REQUIREMENT #32] "uue nimega salvestada". Limits: [UNDERSTANDING] (data model 4.2). |
| CurriculumGroupEditor | overwrite the source group | same as above | Composing, success toast | [UNDERSTANDING] |
| CurriculumGroupEditor | save or overwrite | name invalid or taken; 0 or over 200 curricula; or the request fails | CurriculumGroupEditor, error toast, changes kept | [UNDERSTANDING] |
| CurriculumGroupEditor | cancel | – | Composing, saved group unchanged | [UNDERSTANDING] |
| Composing | "Leia aeg ja ruum" | at least one room; at least one valid time range; event type and duration set | Submitting | Rooms and time ranges: [REQUIREMENT #23] "Punktid 1.1 ja 1.2 on alati nõutud, 1.3 ja 1.4 on valikulised ning iga kombinatsioon neist on lubatud kaasaarvatud tühihulk." Event type and duration: [UNDERSTANDING] (data model 4.3, Q8). Whether an accepted CSV alone counts as a time range is UI-9; working assumption yes, from [REQUIREMENT #33] "Alternatiivselt saab 1.2) asemel kindla struktuuriga csv faili üles laadida". |
| Composing | "Leia aeg ja ruum" | a required input is missing, the CSV is in Checking, more than 20 curricula are chosen, or the lowest ASIO estimate is over the budget (#50) | Composing, button disabled, missing items listed; a missing item moves the focus to its section | [UNDERSTANDING] |
| Submitting | "Leia aeg ja ruum" again | – | Submitting, nothing sent | [UNDERSTANDING] (US-010) |
| Submitting | "Katkesta ootamine" | – | Composing, inputs kept; the search id that arrives later is ignored | [UNDERSTANDING] |
| Submitting | search created | – | Waiting | [UNDERSTANDING] |
| Submitting | request fails | – | Composing, error toast, inputs kept | Toast: [REQUIREMENT #27] "errors as toastify warnings" (acceptance criterion). Inputs kept: [UNDERSTANDING]. |
| Waiting | status check | `pending` or `running` | Waiting | [UNDERSTANDING] (data model `searches.status`) |
| Waiting | status check | `done` and `result.best` is set | Result | [UNDERSTANDING] |
| Waiting | status check | `done` and `result.best` is null | NoResult | [UNDERSTANDING] |
| Waiting | status check | `failed` (the backend fails a search still running after 300 s), or no answer after 5.5 minutes | Composing, error toast with the backend's text when it gives one, inputs kept | [REQUIREMENT #23] "Use Vercel's 300 s (Recommended)", "Tighten + stuck rule (Recommended)"; [REQUIREMENT #58] "Jah, backendi tekst (Recommended)"; the 5.5 minutes are [UNDERSTANDING] (#58) |
| Waiting | status check fails (no answer from the backend) | – | Waiting; checked again 2 s later, until the 5.5 minutes are over | [UNDERSTANDING] |
| Waiting | "Katkesta ootamine" | – | Composing, inputs kept | [UNDERSTANDING] |
| Waiting | status check | `done`, `result.best` is set and `result.warnings` holds `next_semester` | Result, a warning toast and the warning in the "Hoiatused" box | Toast: [REQUIREMENT #27] "Frontend kasutab toastify-d hoiatusteks." Box: [UNDERSTANDING] (frame 07) |
| Result | "Muuda sisendeid" | – | Composing with the same inputs | [UNDERSTANDING] |
| Result | "Uus otsing" | – | Composing, empty inputs | [UNDERSTANDING] |
| NoResult | "Muuda sisendeid" | – | Composing with the same inputs | [UNDERSTANDING] |
| NoResult | "Uus otsing" | – | Composing, empty inputs | [UNDERSTANDING] |
| Any state | the header's logo, title or "Uus otsing" | – | Composing, empty inputs; an editor's unsaved changes and a running search's wait are dropped without asking | [REQUIREMENT #122] "add bugs that uus otsing does nothing nor does the logo or the website title so whatever view you are currently in you are stuck there if there are no secondary buttons". Dropping without asking: [UNDERSTANDING] (#122 Unconfirmed decisions) |

## CSV upload (inside Composing)

```mermaid
stateDiagram-v2
    [*] --> NoFile
    NoFile --> NoFile: file is not .csv or over 1 MB (error toast)
    NoFile --> Checking: choose or drop a file
    Checking --> Checking: choose another file (the first answer is ignored)
    Checking --> NoFile: remove file (the answer is ignored)
    Accepted --> Accepted: file is not .csv or over 1 MB (error toast)
    Rejected --> Rejected: file is not .csv or over 1 MB (error toast)
    Checking --> Accepted: server parsed every row
    Checking --> Rejected: server reports row errors (error toast)
    Checking --> NoFile: request fails (error toast)
    Accepted --> Checking: choose another file
    Accepted --> NoFile: remove file
    Rejected --> Checking: choose another file
    Rejected --> NoFile: remove file
```

The backend parses the file (#31, UI-8); the UI only shows its answer. A file that is not `.csv` or is over 1 MB (1 048 576 bytes) is never sent and leaves the current state as it is, with an error toast. Files are taken only while the form is shown, not in an editor, the loading screen or a result.

| State | Meaning | Source |
|---|---|---|
| NoFile | No CSV; initial state | [UNDERSTANDING] |
| Checking | The file is sent to the backend for checking | [UNDERSTANDING] (UI-8) |
| Accepted | Every row is valid; the ranges are used instead of, or together with, the manual ones | [REQUIREMENT #33] "Alternatiivselt saab 1.2) asemel kindla struktuuriga csv faili üles laadida, mida backend selle asemel või koos sellega töötlema hakkab." |
| Rejected | The backend reported row errors; the file is not used | [UNDERSTANDING] |

| From | Event | Guard | To | Source |
|---|---|---|---|---|
| NoFile | choose or drop a file | extension `.csv` and at most 1 MB | Checking | [UNDERSTANDING] (1 MB is an unconfirmed limit) |
| NoFile | drop a file anywhere on the page while the manual tab is open | as above | Checking, CSV tab opened | [REQUIREMENT #17] "vaata et kui keegi mingi csv tirib siis isegi teises vaates olles läheks automaatselt laadi csv -fail-ile üle" (Tormi's review) |
| NoFile | choose or drop a file | not `.csv`, or over 1 MB | NoFile, error toast | [UNDERSTANDING] |
| Checking | answer | every row valid | Accepted | [UNDERSTANDING] |
| Checking | answer | row errors | Rejected, error toast naming the rows | [REQUIREMENT #33] "errors shown as toastify warnings" (acceptance criterion) |
| Checking | request fails | – | NoFile, error toast | [UNDERSTANDING] |
| Accepted | choose another file | – | Checking, the old file is replaced | [UNDERSTANDING] |
| Accepted | remove file | – | NoFile | [UNDERSTANDING] |
| Rejected | choose another file | – | Checking | [UNDERSTANDING] |
| Rejected | remove file | – | NoFile | [UNDERSTANDING] |
| Checking | choose or drop another file | `.csv`, at most 1 MB | Checking, the first file's answer is ignored | [UNDERSTANDING] (#33) |
| Checking | remove file | – | NoFile; the answer that comes later is ignored | [UNDERSTANDING] (#33) |
| Accepted or Rejected | choose or drop a file | not `.csv`, or over 1 MB | unchanged, error toast | [UNDERSTANDING] (#33) |

On Checking → Accepted, "Kasuta koos käsitsi sisestatud aegadega" is turned on if the manual input has no problems at that moment, otherwise off [UNDERSTANDING] (#33). A dropped file is taken only while the form is shown; in an editor, the loading screen and a result it is ignored [REQUIREMENT #33] "Ainult vormi vaates (Recommended)".

## Unknowns

- Waiting + "Katkesta ootamine": does the search keep running on the server, and can the user return to it? (UI-3)
- Submitting + the request never answers, or Waiting + a status check never answers: the 5.5-minute limit starts only in Waiting and the next check waits for the previous answer, so the user stops waiting by hand (#27 Unconfirmed decisions).
- Waiting, Submitting or Result + page reload or closed tab: can the UI resume by search id, for example `/otsing/<id>`?
- Submitting + the button pressed twice: the UI sends one search, but does the backend need an idempotency key?
- Any state + anonymous session lost (new browser, cleared site data): saved groups are not visible any more. Is a warning needed?
- An editor + leaving with unsaved changes (header link, browser back): ask, or discard? The header link discards them for now (#122 Unconfirmed decisions). The room group editor is a view inside the page, not its own address, so browser back leaves the app and loses the form (#25 Unconfirmed decisions).
- Composing + the same group edited in two tabs: which save wins?
- Accepted + manual times with "Kasuta koos käsitsi sisestatud aegadega" off: the CSV replaces them; is that clear enough to the user?
- Accepted + manual times: the UI sends the manual periods first and then the file's, and counts both in the summary; it does not merge overlapping ranges (data model 5.4: the solver takes the union) (#33).
- Rejected + valid manual times: the search runs with the manual times only, and the summary says the file is not used (#33). Is that clear enough to the user?
- CurriculumGroupEditor + the ASIO catalogue is slow or fails (data model Q6, #21): the editor says the list is empty because it is still loading or could not be loaded, and a failed load is an error toast (#32). Is a retry needed?
