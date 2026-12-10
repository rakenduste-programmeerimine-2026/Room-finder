# Data model

Status: proposal for issue #6. Everything marked **Unconfirmed** is a working assumption by the database & quality role. The backend role confirms or changes it in the Pull Request review (Standing rule 10).

## 1. Summary

The database stores four things:

| Table | What it holds | Who writes |
|---|---|---|
| `rooms` | The room catalogue: code, capacity (null when unknown), teaching flag, name aliases, acquisition complexity class, suitable event types, and from ASIO the room id, the usage restriction and whether ASIO still lists it. | ASIO's room list through `apply_room_sync()` (#53, #54); seed data in development only (#124). Clients only read. |
| `room_sync_state` | One row: when the room list was last synced and last attempted (#53), and the admin-set start of the next-semester warning (#82). | Server code only, through `claim_room_sync_attempt()` and `apply_room_sync()`; the warning date by the service role (admins after #72). Clients have no table access; anyone may read the warning date through `get_semester_safe_until()`. |
| `saved_groups` | A user's saved, named and ranked groups: room groups (1.1) and curriculum and course groups (1.3). | The owner (`auth.uid()`). |
| `searches` | One search: a snapshot of every input (rooms, complexity weights, event type, nested time windows, curricula, CSV file name) and its status and result. | The owner creates it; the server code writes the status and the result. |

Lists, rankings and the nested time intervals are `jsonb` inside these rows. Data that changes often in ASIO (room bookings, class times) and the curriculum and course catalogue are not stored in the database; the scraper reads them live and caches the parsed pages in Vercel's Runtime Cache, outside the database: bookings for 2 hours (#16; decided in #21, PR #56); the catalogue once per Tallinn calendar month, so also at each semester start, read lazily on the month's first request and renewed by the room list's once-a-day manual refresh (#48, following #54's rules), and each course search for a day (#48 Unconfirmed decisions).

## 2. Requirements coverage

Source: the team task description (backend role), quoted in issue #6 and in the issues it links. "Not in the database" means the requirement is met elsewhere; the reason is given.

| # | Requirement (short) | Where it is covered |
|---|---|---|
| 0 | No user accounts, same principle as the previous project | Supabase anonymous sign-in; every user-owned row has `owner_id = auth.uid()` with row level security (section 6). |
| 0 | Frontend uses Toastify for warnings | Not in the database: frontend only. |
| 0 | Loading screen while waiting for the backend | Not in the database as a feature, but `searches.status` (`pending`, `running`, `done`, `failed`) lets the frontend show it and poll: the search runs asynchronously (decided in #23, not merged yet: the run route answers 202 and runs the search afterwards). |
| 0 | UTC only | Every time column is `timestamptz`; every time inside `jsonb` is an ISO 8601 UTC string ending in `Z`, checked by the database (section 8). |
| 1 | User forms room groups, ranks rooms, names and saves them | `saved_groups` with `kind = 'room'`, `name`, `items` (array order = rank). |
| 1.1 | Room capacity | `rooms.capacity`, null when ASIO gives none (#49; the UI asks the organiser, Q13, Q14). Used against `searches.attendees` (**Unconfirmed** addition). |
| 1.1 | Room code | `rooms.code` (primary key). |
| 1.1 | Bookable for teaching | `rooms.bookable_for_teaching`. |
| 1.1 | Name variants for search, many to one | `rooms.aliases text[]` with a GIN index; a trigger rejects an alias already used by another room, so each alias belongs to exactly one room. |
| 1.1 | Acquisition complexity class (Google Form, institute permission, university permission, write to owner, other) | `rooms.complexity`, enum `room_acquisition_complexity`. |
| 1.1 | User-adjustable weight 0–1, rounded float | `searches.complexity_weights` (one weight per complexity class, 0–1, at most 2 decimals, checked by the database). Defaults are a code constant (**Unconfirmed**, section 9). |
| 1.1 | Link to an existing event type (e.g. meeting) or add a new type for next time | `searches.event_type` (free text, trimmed); a new type exists once a search uses it. `rooms.event_types` links rooms to types (**Unconfirmed**). |
| 1.1 | Event types ordered by popularity in the UI | Function `event_type_popularity()` returns only `(event_type, use_count)`: the types in `rooms.event_types`, types used by at least 2 different users and approved by an admin (#87, 4.9), and the caller's own types; `use_count` counts all users' searches (section 4.4). |
| 1.2 | Time tool: several days, several ranges per day | `searches.time_windows`: period → day → range → slot (section 5.4). |
| 1.2 | Warning when the request concerns next semester's classes | The warning applies from an admin-set date, `room_sync_state.semester_safe_until` read through `get_semester_safe_until()` (#82; read by `src/lib/semester/supabase-setting.ts`, set by admins through `setSemesterSafeUntil`, #74), or else from the start of the first semester (1 Feb or 1 Sep, Tallinn midnight) that is not yet safe; a semester is safe from 2 months before it starts (#20). The rule is in `src/lib/semester/`, read by the UI through GET /api/semester. The search's warning in `searches.result.warnings` (#23) and the room sync (#54) still use their own copies, `PLACEHOLDER(#20)`, until they switch to it after #20 is merged. |
| 1.3 | Optionally choose curricula and courses (structure as in ASIO) | `searches.curricula` (snapshot of the choice, ranked). The catalogue itself is read live from ASIO (#48): every group of the degree-level tabs ("Everything ASIO lists"); courses through ASIO's typed course search ("Typed course search"). |
| 1.3 | Choose an earlier group, change it, save under a new name | `saved_groups` with `kind = 'curriculum'`; "save under a new name" inserts a new row. Unique name per owner and kind. |
| 1.3 | Rank curricula | Array order in `saved_groups.items` and `searches.curricula`. |
| 1.3 | A curriculum = university, building, institute, degree level, speciality, track | Fields of a curriculum item (section 5.2). |
| 1.4 | Upload a CSV instead of or together with 1.2 | The backend parses the CSV into the same `searches.time_windows` tree (period `source = 'csv'`) and stores `searches.csv_filename`. The raw file is not kept (**Unconfirmed**), so no storage bucket. |
| 1.4 | "The backend reads the CSV and saves it to the database" | Parsed rows are saved in `searches.time_windows`. |
| Matching | 1.1 and 1.2 always required, 1.3 and 1.4 optional, every combination incl. none | `room_items` and `time_windows` are `not null` and non-empty; `curricula` and `csv_filename` are nullable. 1.4 "instead of 1.2" is read as: the CSV fills the same required time windows. |
| Matching | 4 recursive, nested time intervals, each 1:N to its children | `time_windows` tree with 4 levels; the database checks start < end, child inside parent, UTC, and no fifth level. |
| Matching | Find the time that suits as many as possible, by the rankings of rooms and curricula | Inputs: `room_items`, `curricula` (ranked), `complexity_weights`, `time_windows`. The algorithm is not in the database (backend). |
| 2 | Scraper collects frequently changing data from ASIO (bookings, class times) | Not in the database: the backend role decided the scraper does not touch the database. A cache is a backend decision. |
| 2 | Google OR-Tools picks the best time and room; sent to the frontend | The answer is stored in `searches.result.best` and returned to the frontend. The solver itself is backend. |
| 3 | Frontend shows the answer and the groups the time did not suit | `searches.result.best` and `searches.result.unsuitable_groups`. |

Every row maps to a table, a column, a function or a stated reason.

## 3. ERD

```mermaid
erDiagram
    AUTH_USERS ||--o{ SAVED_GROUPS : owns
    AUTH_USERS ||--o{ SEARCHES : owns
    SAVED_GROUPS |o--o{ SEARCHES : "source room group (copied)"
    SAVED_GROUPS |o--o{ SEARCHES : "source curriculum group (copied)"
    ROOMS ||..o{ SAVED_GROUPS : "room_code in items (no FK)"
    ROOMS ||..o{ SEARCHES : "room_code in room_items / result (no FK)"
    ROOM_CLASS_RULES |o..o{ ROOMS : "asio_class (no FK)"

    ROOMS {
        text code PK
        integer capacity "null = unknown"
        boolean bookable_for_teaching
        text_array aliases
        enum complexity
        text_array event_types
        text asio_id UK "nullable"
        text asio_class "nullable"
        boolean restricted
        boolean asio_restricted "nullable, #69"
        enum complexity_override "nullable, admin"
        boolean restricted_override "nullable, admin"
        integer capacity_override "nullable, admin"
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    ROOM_CLASS_RULES {
        text asio_class PK
        enum complexity "nullable"
        boolean restricted
        boolean synced
        timestamptz created_at
        timestamptz updated_at
    }
    ROOM_SYNC_STATE {
        boolean id PK "always true: one row"
        timestamptz last_synced_at
        timestamptz last_attempt_at
        timestamptz semester_safe_until "nullable, #82"
        timestamptz created_at
        timestamptz updated_at
    }
    SAVED_GROUPS {
        uuid id PK
        uuid owner_id FK
        enum kind
        text name
        jsonb items
        timestamptz created_at
        timestamptz updated_at
    }
    SEARCHES {
        uuid id PK
        uuid owner_id FK
        text name
        text event_type
        integer duration_minutes
        integer attendees
        jsonb room_items
        uuid source_room_group_id FK
        jsonb complexity_weights
        jsonb time_windows
        jsonb curricula
        uuid source_curriculum_group_id FK
        text csv_filename
        enum status
        jsonb result
        text error
        timestamptz started_at
        timestamptz created_at
        timestamptz updated_at
    }
```

`ROOM_SYNC_STATE` has no relation to the other tables: it describes the `rooms` table as a whole. `ROOM_CLASS_RULES` joins `ROOMS` by `asio_class` in the view `rooms_effective` (4.10), without a foreign key: a room whose class has no rule reads as one without rules. Dotted lines are references inside `jsonb`. They are not foreign keys on purpose: groups and searches keep a room code even if the room is later removed from the catalogue, and the application validates codes on save.

## 4. Tables

Common to all tables: `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()` kept current by a `before update` trigger, row level security enabled. Text columns have length checks so that a client cannot store unbounded data.

### 4.1 `rooms`

| Column | Type | Null | Default | Checks and notes |
|---|---|---|---|---|
| `code` | `text` | PK | – | 1–32 characters, no surrounding spaces. ASIO room code. |
| `capacity` | `integer` | null | – | `capacity is null or capacity > 0`. Null = unknown: 109 of 252 ASIO rooms have none (#53, #49). Written by the sync from ASIO. |
| `bookable_for_teaching` | `boolean` | not null | `false` | |
| `aliases` | `text[]` | not null | `'{}'` | No null or empty elements, each trimmed and 1–100 characters, at most 20. Unique across rooms (trigger). GIN index. |
| `complexity` | `room_acquisition_complexity` | not null | `'other'` | Enum: `google_form`, `institute_permission`, `university_permission`, `contact_owner`, `other`. |
| `event_types` | `text[]` | not null | `'{}'` | Event types the room suits (**Unconfirmed**). Same element rules as `aliases`, 1–60 characters. |
| `asio_id` | `text` | null | – | ASIO room id, unique. 1–64 characters, trimmed (**Unconfirmed** limit). Null for rooms the sync does not manage (seed `DEMO-`, hand-added) and for a renamed room's old row, which gives the id up (#54 Decisions: "New room, old inactive"). |
| `asio_class` | `text` | null | – | ASIO room class ("Ressursi klass": ARV, AUD10-20, …, VÄLIS, ÜLD), written by the sync only (#69). 1–32 characters, trimmed (**Unconfirmed** limit); any class ASIO lists is accepted (#74: "Any class ASIO lists (Recommended)"). Null = unknown, e.g. seed `DEMO-` and hand-added rooms. |
| `restricted` | `boolean` | not null | `false` | ASIO's "*" or the class's, as the sync last wrote it (#53, #68). Kept for compatibility; read `rooms_effective.restricted` (4.10). |
| `asio_restricted` | `boolean` | null | – | The room's own "*" in ASIO (#69), written by the sync when its plan gives `asioRestricted`. Null = not stored yet (seed and hand-added rooms, and synced rooms until the backend sends it). |
| `complexity_override` | `room_acquisition_complexity` | null | – | An admin's booking type for the room (#69, #74). Null = none. Never written by the sync. |
| `restricted_override` | `boolean` | null | – | An admin's restriction for the room. Null = none. Cannot lift ASIO's own "*" (#74 Decisions: "Override, but ASIO's * stays"). Never written by the sync. |
| `capacity_override` | `integer` | null | – | `capacity_override is null or capacity_override > 0`. An admin's capacity (#49 Decisions: "Admin only (Recommended)"). Null = none. Never written by the sync. |
| `active` | `boolean` | not null | `true` | False when ASIO no longer lists the room (#53: "Keep, mark inactive"). Inactive rooms stay readable, because saved groups and searches may name them; the frontend filters (#55). |

The sync (#54) writes `asio_id`, `capacity`, `restricted`, `active` and `asio_class`. The backend's plan also gives the class's default `complexity` (#68): ARV → `institute_permission`, NOU, RAK, SPE, ÜLD → `contact_owner`, AUD… → not written (#68 Decisions: "the suggestions are fine but leave them editable in the admin panel"). `restricted` is the room's own `*` or its class's. VÄLIS places are stored as listed but read as inactive in `rooms_effective`, because their class is not synced ("Do not sync them"; the backend role, 2026-12-09: "Switch now", so a class turned on or off applies at once). The sync also writes the room's own `*` to `asio_restricted` (#69). An admin's per-room override wins over the class default ("Class default, per-room override wins (Recommended)"; columns in #69, panel in #73). The fields the team curates by hand, `aliases`, `event_types` and `bookable_for_teaching`, are never written by it (#53), and neither is `complexity` (see below). Admins edit the class rules (`room_class_rules`) and the per-room overrides (#74); effective values are computed when rooms are read, in the view `rooms_effective` (4.10), as `effectiveRoom` in `src/lib/rooms/effective.ts` defines (#74 Decisions: "Immediately", "Override, but ASIO's * stays", "Editable for all"). `apply_room_sync()` stores the class in `asio_class` and the room's own "*" in `asio_restricted` (#69). It never writes `complexity` or the overrides: rule changes apply at read time (#74 Decisions: "Immediately"). A room new from ASIO gets the column defaults: `complexity = 'other'`, `bookable_for_teaching = false` (ASIO's room list does not give it), and empty `aliases` and `event_types` (**Unconfirmed**).

Alias search: `aliases @> array['A-543']` uses the GIN index. Partial, case-insensitive search runs in the client over the small catalogue.

### 4.2 `saved_groups`

| Column | Type | Null | Default | Checks and notes |
|---|---|---|---|---|
| `id` | `uuid` | PK | `gen_random_uuid()` | Also `unique (id, owner_id)` for the same-owner foreign keys from `searches`. |
| `owner_id` | `uuid` | not null | `auth.uid()` | FK `auth.users(id) on delete cascade`. |
| `kind` | `saved_group_kind` | not null | – | Enum: `room`, `curriculum`. |
| `name` | `text` | not null | – | 1–100 characters, trimmed. `unique (owner_id, kind, name)` (**Unconfirmed**). |
| `items` | `jsonb` | not null | – | JSON array, 1–200 elements; array order is the rank (index 0 = first choice). Shape per `kind` in section 5. |

Index: the unique constraint `(owner_id, kind, name)` also serves "list my groups of a kind".

### 4.3 `searches`

| Column | Type | Null | Default | Checks and notes |
|---|---|---|---|---|
| `id` | `uuid` | PK | `gen_random_uuid()` | |
| `owner_id` | `uuid` | not null | `auth.uid()` | FK `auth.users(id) on delete cascade`. |
| `name` | `text` | null | – | Optional label, 1–100 characters, trimmed. |
| `event_type` | `text` | not null | – | 1–60 characters, trimmed (`btrim(event_type) = event_type`). Grouped case-insensitively by `event_type_popularity()`. |
| `duration_minutes` | `integer` | not null | – | 5–1440. **Unconfirmed** addition: the solver cannot choose a time without the event length. |
| `attendees` | `integer` | null | – | 1–10000. **Unconfirmed** addition: makes `rooms.capacity` usable. |
| `room_items` | `jsonb` | not null | – | Snapshot of the room group at search time; array, 1–200 elements. |
| `source_room_group_id` | `uuid` | null | – | FK `(source_room_group_id, owner_id)` → `saved_groups(id, owner_id) on delete set null (source_room_group_id)`: only the owner's own group can be referenced. |
| `complexity_weights` | `jsonb` | not null | `'{}'` | Object; keys are complexity enum values; values are numbers 0–1 with at most 2 decimals. A missing key means the code default. |
| `time_windows` | `jsonb` | not null | – | The 4-level tree (section 5.4), validated by `is_valid_time_windows()`; at most 256 kB. |
| `curricula` | `jsonb` | null | – | 1.3 snapshot; null = not used. When present, an array of 1–200 elements. |
| `source_curriculum_group_id` | `uuid` | null | – | Same-owner FK as `source_room_group_id`. |
| `csv_filename` | `text` | null | – | 1–255 characters; null = no CSV. |
| `status` | `search_status` | not null | `'pending'` | Enum: `pending`, `running`, `done`, `failed`. |
| `result` | `jsonb` | null | – | Set by the server code. Check: `status = 'done'` ⇔ `result is not null`. |
| `error` | `text` | null | – | Up to 1000 characters. Check: `status = 'failed'` ⇔ `error is not null`. |
| `started_at` | `timestamptz` | null | – | When the server claimed the search (#57). Set only by a trigger: stamped when the status leaves `pending`, cleared if it returns to `pending`, otherwise kept, even against the service role. Check: `status = 'pending'` ⇔ `started_at is null`. Rows that had already left `pending` when the column was added got `created_at` (**Unconfirmed**). |

Index: `(owner_id, created_at desc)` for "my searches". `event_type_popularity()` reads and groups every row anyway, so an index on `lower(event_type)` would not help it and is not created.

**Snapshot instead of reference.** `room_items` and `curricula` are copies, and `source_*_group_id` only remembers where they came from. A saved group can be edited or deleted later, but a search must stay exactly as it was run, so its result can still be explained.

### 4.4 Function `event_type_popularity()`

`returns table (event_type text, use_count bigint)`, `language sql`, `stable`, `security definer`, `set search_path = ''`. No parameters. It counts `searches.event_type` across all users (grouped by `lower()`, showing the most common spelling) and adds every `rooms.event_types` and `room_sync_state.default_event_types` value with count 0, so that seeded types such as `koosolek` exist before the first search (#124: the default list keeps them once the sample rooms are gone). Inactive rooms count too (the user's decision, #53: "loeb seed'i tüüpe kõigist ruumidest (ka mitteaktiivsetest)"). Ordered by `use_count desc, event_type`. It never returns ids, owners, names or times.

`event_type` is free text, so a type typed by one user must not leak to others (**Unconfirmed decision**, Q12). A type is returned only when it is:

- seeded (in `rooms.event_types` or `room_sync_state.default_event_types`), or
- approved by an admin (`room_sync_state.approved_event_types`, 4.9), or
- used by the caller (`owner_id = auth.uid()`).

`use_count` still counts the searches of all users. A new type therefore appears to its author at once, waits in the admins' queue once a second user picks it, and appears to everyone once an admin approves it (#87: "Both: 2 users, then admin (Recommended)"). Until #87 a second user was enough. An approved type stays shared even if fewer than 2 owners use it later, and a rejected one is never shared (both **Unconfirmed**).

Privileges: `revoke execute` from `public` and `anon`, `grant execute` to `authenticated` only.

### 4.5 Function `is_valid_time_windows(jsonb)`

`returns boolean`, `immutable`. Used in the `searches.time_windows` check (section 5.4).

Every `start` and `end` must be a JSON string matching exactly one format:

```
^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$
```

Rejected, among others: milliseconds (`…08:00:00.000Z`), any offset other than `Z` (`…08:00:00+02:00`, `…+00:00`), a lowercase `z`, a space instead of `T`, a date without a time, and missing seconds. Because only this one fixed-width, zero-padded UTC format is accepted, comparing the strings byte by byte orders them exactly like the instants they represent. The comparisons use the `"C"` collation (`collate pg_catalog."C"`), so the order does not depend on the database locale. So start/end order and nesting are checked with text comparison, with no cast to `timestamptz`, no dependence on the session time zone, and an honest `immutable` label. Tests cover each rejected form.

### 4.6 `room_sync_state` and its functions

The fourth table (#53). The room list is refreshed lazily, at most once a day for everyone (#54 Decisions: "Lazy, no scheduler"; #53 Unconfirmed: "not per user"). That needs an attempt time that two servers can claim atomically, also when the attempt fails. No column of the other three tables can hold it, so the earlier "3 tables" rule gives way here (the user's decision: "variant C – üherealine tabel room_sync_state").

| Column | Type | Null | Default | Checks and notes |
|---|---|---|---|---|
| `id` | `boolean` | PK | `true` | `check (id)`: only one row can exist. The migration inserts it, so a claim is always one `update`. |
| `last_synced_at` | `timestamptz` | null | – | Set by `apply_room_sync()`. Null = never synced. |
| `last_attempt_at` | `timestamptz` | null | – | Set by `claim_room_sync_attempt()`. |
| `approved_event_types` | `text[]` | not null | `'{}'` | Event types an admin approved (#87, 4.9), as `lower(btrim(event_type))`. Shared with everyone. |
| `rejected_event_types` | `text[]` | not null | `'{}'` | Event types an admin rejected (#87, 4.9), same keys. Never shared, never queued again. |
| `default_event_types` | `text[]` | not null | `'{}'` | Event types every user is offered, read like `rooms.event_types` (seeded: no approval, never queued; #124). The migration sets kaitsmine, koosolek, loeng, seminar, töötuba. Same element rules as `rooms.event_types` (`is_valid_label_array(…, 60, 20)`). Changed only by a migration (**Unconfirmed**). |
| `semester_safe_until` | `timestamptz` | null | – | The admin-set start of the next-semester warning (#82, #20 Decisions: "Admin sets a date"): the UTC instant of Tallinn midnight on the first day that gets the warning. Null = not set, the fallback rule in `src/lib/semester/` applies. Not checked to be a Tallinn midnight; the backend rounds a time of day down (#20, **Unconfirmed**). Written by an admin through `set_semester_safe_until()` (#72, 4.8), or by the service role directly. Kept in this one-row table instead of a new one (**Unconfirmed**). |

Row level security is on with no policies, and `anon` and `authenticated` have no privileges. The functions below are `security definer`, `set search_path = ''`, and only `service_role` may execute them (`revoke … from public, anon, authenticated`), except `get_semester_safe_until()` and the admin function in 4.8.

- `claim_room_sync_attempt(p_now timestamptz, p_min_gap_ms bigint) returns boolean`: one `update … set last_attempt_at = p_now where last_attempt_at is null or last_attempt_at <= p_now - gap`. Postgres re-checks the condition under the row lock, so of two simultaneous claims one wins. The caller gives the time, as the backend's contract does (`claimAttempt(now, minGapMs)`, #54), and the gap's end is included (**Unconfirmed**). The PGlite tests run on one connection, so they cannot prove real concurrency; the backend's integration test against local Supabase does (#53).
- `get_room_sync_state(out last_synced_at, out last_attempt_at)`: the row, returned by PostgREST as one object. PostgREST writes times as `…+00:00`; the backend's adapter converts them to its `…Z` form. The UI reads it through GET /api/rooms/sync, which answers without a session and calls it on the server with the service role, so it stays closed to clients (#94).
- `get_semester_safe_until() returns timestamptz` (#82): `semester_safe_until` only, or null. Unlike the others, `anon`, `authenticated` and `service_role` may execute it: the date is not personal data, and GET /api/semester answers without a session (#20). `stable`, `security definer`, `set search_path = ''`.

### 4.7 Function `apply_room_sync(p_plan jsonb, p_synced_at timestamptz)`

Applies one sync, planned by the backend (`RoomSyncPlan` in `src/lib/rooms/plan.ts`, #54), in one transaction:

1. Every class an upsert names gets a `room_class_rules` row with the defaults (complexity none, not restricted, synced) unless it has one (#74: "Any class ASIO lists"); an existing rule is never changed.
2. `release`: codes whose `asio_id` becomes null (ids that moved between listed rooms).
3. `deactivate`: `{ code, clearAsioId }`; `active = false`, and the id is cleared when ASIO now gives it to another code.
4. `upserts`: `{ code, asioId, capacity (integer or null), restricted, asioClass? (text or null), asioRestricted? (boolean) }`, inserted or updated by `code` with `active = true`. Only `asio_id`, `capacity`, `restricted`, `active`, `asio_class` and `asio_restricted` are written, never the overrides. `asioClass: null` clears the class; an upsert without `asioClass` or `asioRestricted` keeps the stored value, and a new row gets null (#69, **Unconfirmed**). The plan's optional `complexity` is ignored (4.1).
5. `room_sync_state.last_synced_at = p_synced_at where id` (not `last_attempt_at`). The `where id` was added by `20261202120000_fix_apply_room_sync_where.sql` (#67, see section 6).

Rows the plan does not name, such as hand-added rooms (and the seed `DEMO-` rooms in development), stay as they are (#54 plan.ts: "Rows without an ASIO id are left alone"). **Unconfirmed:** a plan of the wrong shape, or a code or ASIO id twice in `upserts`, is rejected with an error; an unknown code in `release` or `deactivate` changes nothing; other keys such as `counts` are ignored; any failing row rolls the whole sync back. Same privileges as 4.6.

### 4.8 Admins and `is_admin()`

A few admins sign in with email and password (#72) to use the admin panel (#73). Everyone else stays anonymous.

- **Who is an admin.** A user whose `auth.users.raw_app_meta_data` holds `"role": "admin"`. Supabase copies it into the JWT as `app_metadata`. Only the service role (dashboard SQL or the Auth admin API) can set it; a user can change only their own `user_metadata`, which `is_admin()` ignores. No admins table (the database & quality role's choice, **Unconfirmed** against #72's "An `admins` table"). How to add one: README.
- **`is_admin() returns boolean`**: true when the caller's JWT has `app_metadata.role = 'admin'` and is not anonymous. `stable`, `security definer`, `set search_path = ''`. Executable by `anon`, `authenticated` and `service_role`, so policies can use it; the service role itself is not an admin. The role comes from the JWT, so a grant or revoke takes effect at the admin's next sign-in or token refresh (at most an hour, **Unconfirmed**).
- **`set_semester_safe_until(p_safe_until timestamptz) returns void`** (#82): admins only (`insufficient_privilege` otherwise), `security definer`, `set search_path = ''`, `update … where id`. Null clears the date. Executable by `authenticated` only.
- Every `security definer` function that writes for an admin checks `is_admin()` itself; a Server Action's check is not enough (#72, #87).
- The class rules and per-room overrides (#69) are written by admins too: see 4.10.

### 4.9 Event type approval (#87)

A new event type reaches everyone's suggestions only after an admin approves it (#87: "Both: 2 users, then admin (Recommended)"). Decisions are kept as keys, `lower(btrim(event_type))`, in `room_sync_state.approved_event_types` and `rejected_event_types` instead of a new table (the database & quality role's choice; #87 proposed an `event_type_reviews` table, so who decided and when is not stored, **Unconfirmed**). Clients cannot read the columns.

All four functions are `security definer`, `set search_path = ''`, check `is_admin()` themselves (`insufficient_privilege` "admins only" otherwise), and are executable by `authenticated` only. They return aggregates or keys, never owners or searches.

- `event_type_review_queue() returns table (event_type text, user_count bigint)`: types used by at least 2 different owners, grouped by `lower(btrim())`, not seeded (rooms or the default list, #124) and not decided; the most used spelling (`mode()`; ties are up to Postgres), most users first, then by spelling. Backend: `AdminStore.eventTypeQueue()`.
- `decide_event_type(p_event_type text, p_decision text) returns boolean`: `'approved'` or `'rejected'` (anything else is an error); matched case-insensitively and trimmed. False when the type is not in the queue. Backend: `AdminStore.decideEventType()`.
- `undo_event_type_decision(p_event_type text) returns boolean`: removes the decision, so the type is not shared and returns to the queue if 2+ owners still use it. False when it was not decided. Asked for by the database & quality role; the backend's port has no action for it yet (**Unconfirmed**).
- `event_type_decisions() returns table (event_type text, decision text)`: the decided keys, for taking one back.

Every `update` has `where id` (section 6).

### 4.10 `room_class_rules`, the overrides and `rooms_effective` (#69)

One rule per ASIO room class (#68, #74). A table of its own, not columns of `room_sync_state`: the rules are data with one row per class, not sync state (the database & quality role's decision).

| Column | Type | Null | Default | Checks and notes |
|---|---|---|---|---|
| `asio_class` | `text` | PK | – | 1–32 characters, trimmed, the same form as `rooms.asio_class`. |
| `complexity` | `room_acquisition_complexity` | null | – | Null = the class sets none; the room's hand-set `rooms.complexity` applies. |
| `restricted` | `boolean` | not null | `false` | The class's rooms have usage restrictions. |
| `synced` | `boolean` | not null | `true` | False: the class's places are not university rooms (VÄLIS, #68: "Do not sync them") and read as inactive. Editable for every class (#74: "Editable for all"). |

The migration seeds #68's defaults with `on conflict do nothing`, so a changed rule is kept: ARV → `institute_permission`, restricted; NOU, RAK, SPE, ÜLD → `contact_owner`, restricted; VÄLIS → no complexity, restricted, not synced; AUD10-20 … AUDyle100 → no complexity, not restricted, synced. They match `DEFAULT_CLASS_RULES` in `src/lib/rooms/classes.ts`. `apply_room_sync()` adds any other class ASIO lists with the defaults (4.7).

**View `rooms_effective`** (`security_invoker = true`, so the reader's row level security on `rooms` and `room_class_rules` applies). One row per room, `left join room_class_rules using (asio_class)`. A room without a class or rule gets `ruleFor`'s defaults: no complexity, not restricted, synced. It keeps the names of `rooms`, so a reader only changes the table name:

- `capacity = coalesce(capacity_override, rooms.capacity)`
- `complexity = coalesce(complexity_override, rule.complexity, rooms.complexity)`
- `restricted = own_restricted or coalesce(restricted_override, rule.restricted, false)`
- `active = rooms.active and coalesce(rule.synced, true)`
- `own_restricted = coalesce(asio_restricted, rooms.restricted)`: where the sync has not stored ASIO's own "*" yet, the stored `restricted` stands in (hand-set for seed rows, ASIO's or the class's for synced ones), so no room reads as less restricted than before (**Unconfirmed**).
- Also `asio_id`, `asio_class`, `bookable_for_teaching`, `aliases`, `event_types`, `created_at`, `updated_at`, and the sources for the admin panel: `asio_capacity`, `capacity_override`, `hand_complexity`, `complexity_override`, `restricted_override`, `listed` (= `rooms.active`, "ASIO lists it").

`tests/db/room-class-rules.test.ts` checks the view against `effectiveRoom` for every combination of class (with complexity and restriction, without, not synced, no rule, none), own "*" (true, false, not stored), stored `restricted`, `active` and both overrides, before and after a rule change.

**Admin writes.** `rooms` stays read-only for clients. Two `security definer` functions with `set search_path = ''` check `is_admin()` themselves (`insufficient_privilege` "admins only" otherwise), are executable by `authenticated` only, and answer false when no room has the code:

- `set_room_overrides(p_code text, p_complexity room_acquisition_complexity, p_restricted boolean) returns boolean`: sets both overrides; null clears one. Backend: `AdminStore.setRoomOverrides()`.
- `set_room_capacity(p_code text, p_capacity integer) returns boolean`: sets or clears `capacity_override` (> 0, else the check fails). Backend: `AdminStore.setRoomCapacity()`.

Admins change a rule with a plain `update room_class_rules set complexity, restricted, synced where asio_class = …` under row level security (see section 6); 0 rows updated means no such class. Backend: `AdminStore.saveClassRule()`.

### 4.11 `curriculum_institutes` (#118)

Where a curriculum is taught: one row per ASIO programme code, with its university and institute. ASIO gives neither (#48), so the rows come from tlu.ee's programme list (`tlu.ee/erialad`), matched to ASIO's catalogue by programme name and degree level, and are seeded in the migration (#118 Decisions: "add them to the database"; a one-off scrape, not a sync).

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `code` | `text` | not null (PK) | | ASIO programme code or its base, e.g. `KAALB`. 1–32 characters, trimmed. |
| `university` | `text` | not null | | `TLÜ`, or `Tallinna Ülikooli kolledž` for Haapsalu kolledž's programmes. 1–200 characters, trimmed. |
| `institute` | `text` | not null | | One of the six institutes, or `Haapsalu kolledž`. 1–200 characters, trimmed. |
| `created_at`, `updated_at` | `timestamptz` | not null | `now()` | `updated_at` by trigger. |

The seed has 139 codes; 14 are inferred from sibling programmes because tlu.ee no longer lists them (#118 Unconfirmed decisions). `A-ERASMUS` and `A-üld` are university-wide and have no row. `/api/curricula` looks a group's programme code up exactly, then by its base before the first "-" or space (`instituteOf` in `src/lib/curricula/institutes.ts`); no row gives `TLÜ` and `teadmata`. If the table cannot be read, the picker still answers with `teadmata`. The building stays `teadmata`: the UI no longer shows it (#118 Decisions: "remove maja from the ui in that view as it's redundant").

## 5. JSON shapes

The TypeScript types below describe the JSON; the generated `src/lib/supabase/database.types.ts` types these columns only as `Json`. Typed helpers and the application's validation (zod or similar) are a backend decision. The database checks the structure that protects integrity; the application gives friendly error messages.

### 5.1 Room item (`saved_groups.items` when `kind = 'room'`, `searches.room_items`)

```ts
type RoomItem = { room_code: string };
type RoomItems = RoomItem[]; // index 0 = most preferred
```

```json
[{ "room_code": "A-543" }, { "room_code": "M-213" }]
```

### 5.2 Curriculum item (`saved_groups.items` when `kind = 'curriculum'`, `searches.curricula`)

```ts
type CourseRef = { code: string; name: string };
type CurriculumItem = {
  asio_id?: string;        // the ASIO study-year group, e.g. "IFIFB-1"; required in practice: the UI always sets it (#32), and a search fails without it (#23, **Unconfirmed**)
  university: string;      // "TLÜ"
  building: string;        // "teadmata": ASIO does not give it, and the UI no longer shows it (#118)
  institute: string;       // "Digitehnoloogiate instituut", from curriculum_institutes (4.11); "teadmata" if the code has no row
  degree_level: string;    // "Bakalaureuseõpe"; from ASIO: its tab label, e.g. "Bakalaureuse ja integr.õpe" (#48)
  programme: string;       // eriala, "Informaatika"
  specialisation?: string; // suund, "Tarkvaraarendus"
  courses?: CourseRef[];   // absent or empty = the whole curriculum
};
type CurriculumItems = CurriculumItem[]; // index 0 = most important not to overlap
```

```json
[
  {
    "university": "TLÜ",
    "building": "teadmata",
    "institute": "Digitehnoloogiate instituut",
    "degree_level": "Bakalaureuseõpe",
    "programme": "Informaatika",
    "specialisation": "Tarkvaraarendus",
    "courses": [{ "code": "IFI6001.DT", "name": "Example course" }]
  }
]
```

### 5.3 Complexity weights (`searches.complexity_weights`)

```ts
type Complexity = "google_form" | "institute_permission" | "university_permission" | "contact_owner" | "other";
type ComplexityWeights = Partial<Record<Complexity, number>>; // 0–1, 2 decimals; missing = default
```

```json
{ "google_form": 1, "university_permission": 0.25 }
```

Meaning (**Unconfirmed**, #22): 1 = no penalty, 0 = rooms of this class are excluded. The defaults are `DEFAULT_COMPLEXITY_WEIGHTS` in `src/lib/matching/types.ts`. Default constant: `google_form` 1.00, `contact_owner` 0.70, `institute_permission` 0.60, `university_permission` 0.40, `other` 0.30.

### 5.4 Time windows (`searches.time_windows`)

Four nested levels, each a real interval with its own `start` and `end`, each 1:N to its children. Level names (**Unconfirmed**): period → day → range → slot.

```ts
type UtcInstant = string; // "2026-12-01T08:00:00Z"
type Interval = { start: UtcInstant; end: UtcInstant };
type Slot = Interval;                                  // level 4: an exact candidate time
type Range = Interval & { slots?: Slot[] };            // level 3: a possible time range in a day
type Day = Interval & { ranges: Range[] };             // level 2: a possible day
type Period = Interval & { source: "tool" | "csv"; days: Day[] }; // level 1
type TimeWindows = Period[];
```

```json
[
  {
    "source": "tool",
    "start": "2026-11-30T22:00:00Z",
    "end": "2026-12-04T22:00:00Z",
    "days": [
      {
        "start": "2026-11-30T22:00:00Z",
        "end": "2026-12-01T22:00:00Z",
        "ranges": [
          { "start": "2026-12-01T08:00:00Z", "end": "2026-12-01T12:00:00Z" },
          {
            "start": "2026-12-01T13:00:00Z",
            "end": "2026-12-01T16:00:00Z",
            "slots": [{ "start": "2026-12-01T14:00:00Z", "end": "2026-12-01T15:30:00Z" }]
          }
        ]
      }
    ]
  }
]
```

A "day" may be any interval inside its period (#31 Decisions: "Any interval"). The manual tool and the `date,start,end` CSV write the user's local (Europe/Tallinn) day expressed in UTC, so 1 December in winter is `2026-11-30T22:00:00Z` to `2026-12-01T22:00:00Z`; the frontend converts at the display boundary. The matching does not use days as a unit: its free time is the union of all ranges, so overlapping or touching ranges of different days join (#31 Decisions: "do not use days internally use intervals", "Join overlapping days"). The order of periods, days and ranges is the preference (#26), and the CSV check keeps the file order (#31). Without slots the backend generates candidates of `duration_minutes` inside each range.

Rules and who checks them:

| Rule | Database (`is_valid_time_windows`) | Application |
|---|---|---|
| Root is a non-empty array (1–50 periods); days, ranges per parent 1–200; slots 0–200 | yes | yes |
| Only the keys above; no fifth level | yes | yes |
| Every time matches exactly `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$` (UTC, no milliseconds, no other offset; see 4.5) | yes | yes, converts from local time and formats to this string |
| `start < end` on every node | yes | yes |
| A child lies inside its parent (`parent.start <= child.start`, `child.end <= parent.end`) | yes | yes |
| `source` is `tool` or `csv` | yes | yes |
| Siblings do not overlap, ranges at least `duration_minutes` long | no (overlaps are harmless: the solver takes the union) | backend decision |
| The date is a real calendar date (no 30 February) | no | yes |

### 5.5 Result (`searches.result`)

```ts
type Result = {
  best: { room_code: string; start: UtcInstant; end: UtcInstant; score: number } | null; // null = nothing fits
  unsuitable_groups: {
    curriculum: CurriculumItem;   // or the course that conflicts
    course?: CourseRef;
    conflicts: Interval[];         // its class times that overlap best
  }[];
  warnings?: ("next_semester")[];
  checked_at?: UtcInstant | null; // when the final ASIO check began to read the oldest of best's pages (#96)
};
```

```json
{
  "best": { "room_code": "A-543", "start": "2026-12-01T14:00:00Z", "end": "2026-12-01T15:30:00Z", "score": 0.92 },
  "unsuitable_groups": [
    {
      "curriculum": { "university": "TLÜ", "building": "teadmata", "institute": "Digitehnoloogiate instituut", "degree_level": "Bakalaureuseõpe", "programme": "Informaatika" },
      "conflicts": [{ "start": "2026-12-01T14:15:00Z", "end": "2026-12-01T15:45:00Z" }]
    }
  ],
  "warnings": [],
  "checked_at": "2026-11-29T10:01:00Z"
}
```

`checked_at` is null when nothing fits, since nothing is checked then. Results stored before #96 have no `checked_at`, so readers treat a missing one as null.

The database only checks that `result` is a JSON object; its content belongs to the backend and is documented here for the frontend.

## 6. Row level security

- **Anonymous sign-in.** Users never create accounts; the only exception is the admins (4.8). `ensureAnonymousSession` gives every browser its own `auth.uid()` and the `authenticated` role. The `anon` role (no session) gets no table access and cannot run `event_type_popularity()`. Decided in #40 (not merged yet): the browser gets its session, kept in a cookie, when the room catalogue is first read as the form loads ("Cookie session on page load"); a returning browser keeps its user.
- **Privileges first, policies second.** As in the previous project, Supabase's default `grant all` to `anon` and `authenticated` is revoked and only the needed privileges are granted, so a wrong policy cannot expose more.
- **Service role** bypasses RLS and is used only in server code: `createAdminClient()` in `src/lib/supabase/admin.ts` (#57), with `SUPABASE_SECRET_KEY` from the server environment (the shell locally, Vercel env when deployed), never in `.env.local`, the repository or the client. The file imports `server-only`, so a Client Component cannot import it.

| Table | `authenticated` privileges | Policies |
|---|---|---|
| `rooms` | `select` | Everyone signed in can read, inactive rooms too. No insert, update or delete from clients; admins write the overrides only through `set_room_overrides()` and `set_room_capacity()` (4.10). |
| `rooms_effective` (view) | `select` | `security_invoker`: the policies of `rooms` and `room_class_rules` apply. `anon` has no access. |
| `room_class_rules` | `select`, `update (complexity, restricted, synced)` | Select: everyone signed in. Update: `using` and `with check` `(select is_admin())`. No insert or delete from clients: rows come from the migration's seed and `apply_room_sync()`. |
| `curriculum_institutes` | `select`, `insert`, `update (university, institute)`, `delete` | Select: everyone signed in. Insert, update, delete: `(select is_admin())`. `anon` has no access. |
| `room_sync_state` | none | RLS on, no policies. Only the service role, through the functions in 4.6 and 4.7; admins write `semester_safe_until` through `set_semester_safe_until()` (4.8) and the event type decisions through the functions in 4.9; everyone reads `semester_safe_until` through `get_semester_safe_until()`. |
| `saved_groups` | `select`, `insert`, `update (name, items)`, `delete` | All four: `owner_id = (select auth.uid())`. Another user's rows are invisible and unchangeable. |
| `searches` | `select`, `insert`, `update (name)`, `delete` | All four: owner only. The insert check also requires `status = 'pending'`, `result is null`, `error is null`, so a client cannot fake a result. `status`, `result`, `error` are changed by the server code with the service role; `started_at` only by its trigger (4.3). |

`event_type_popularity()` is `security definer` so it can count across all users, and it returns only aggregates (section 4.4). It is the only way to see anything derived from other users' searches. `claim_room_sync_attempt()`, `get_room_sync_state()` and `apply_room_sync()` are `security definer` too, but only the service role may execute them (4.6, 4.7). `get_semester_safe_until()` is `security definer` and open to `anon` and `authenticated`, and returns only the admin's warning date (4.6).

**Rule: every `UPDATE` and `DELETE` in a function has a `WHERE` (#67).** Supabase loads the `safeupdate` extension for API (PostgREST) requests. It refuses an `UPDATE` or `DELETE` without a `WHERE` of its own, also inside a function called through `rpc`. A `WHERE` only in a subquery does not count. For a one-row table, write `where id`. PGlite cannot load `safeupdate`, so `tests/db/safeupdate.test.ts` scans the source of every `public` function after all migrations and fails on such a statement. Plain statements in migrations are not affected, because `db push` does not go through the API.

## 7. Data sources

| Data | Source |
|---|---|
| `rooms` | Development: `supabase/seed.sql` (sample rooms marked as sample data, fictional codes allowed). Production (decided in #54, the backend's sync not merged yet): ASIO's room list, synced lazily when it is 30 days old or a semester start has passed, plus a user's refresh at most once per 24 h (#54 Decisions). The database side is built (#53): the columns in 4.1, `room_sync_state` and the functions in 4.6 and 4.7. The seed `DEMO-` rooms are development data only: `20261210120000_remove_demo_rooms.sql` deleted them from the hosted project (#124 Decisions: "delete by migration"), and the seed is no longer pushed there. ~~Open question; working assumption a versioned data migration or a server-side upsert with the service role~~. |
| `saved_groups` | The user, through the frontend (directly with RLS or through backend Server Actions, backend decision). |
| `searches` inputs | The user (1.1–1.3) and the backend (1.4: parsed CSV into `time_windows`, `csv_filename`). |
| `searches.status`, `result`, `error` | The backend with the service role, after the scraper and the solver run (decided in #23, not merged yet): `error` holds a short Estonian message (#23 Decisions: "Estonian text"), and a search still running 300 s after it started is shown as failed ("Tighten + stuck rule"). **Unconfirmed** (#23): the atomic claim, and that the 300 s count from the last change and cover pending searches too. The server-only client exists (`createAdminClient()`, #57), and `searches.started_at` (#57) now records the real start, which a rename no longer resets; the backend's stuck rule still counts from `updated_at` until it switches to `coalesce(started_at, created_at)` (follow-up for the role that owns it). |
| Bookings and class times | ASIO, read live by the scraper; not stored in the database. Cached across searches per (resource, Tallinn week) for 2 hours in Vercel's Runtime Cache (decided in #16: "use caching"; #21: "Vercel remote cache", 2 hours; PR #56). |
| Curriculum and course catalogue | ASIO, read live by the scraper (#48); only the user's choices are stored. |
| Default complexity weights, semester start | Weights: code constants in `src/lib/matching/types.ts` (#22). Semester: the fallback rule in `src/lib/semester/` and an admin-set date in the database (#20, #82). |

## 8. Time rules

- Every time column is `timestamptz`; every time inside `jsonb` is an ISO 8601 UTC string in exactly the form `YYYY-MM-DDTHH:MM:SSZ` (whole seconds, `Z`, no milliseconds, no other offset), enforced by `is_valid_time_windows()` for `time_windows`.
- The server computes in UTC. Tests and CI run with `TZ=UTC`.
- Europe/Tallinn appears only in the user interface; the frontend converts at that boundary, including across daylight saving changes (e.g. a local day is 23 or 25 hours long on the change dates, which the day interval represents exactly).
- Tests cover midnight, day, week and year edges and the 2026 daylight saving dates (a 23-hour and a 25-hour local day).

## 9. Open questions

| # | Question | Working assumption (**Unconfirmed**) | Who answers |
|---|---|---|---|
| Q1 | What are the four nested interval levels? | period → day → range → slot (each a real interval). Issue #6 proposed search → day → range → candidate slot; the search row has no interval of its own, so a period level replaces it. | Backend |
| Q2 | CSV columns | **Answered (#31):** "UTC only", "Excel-friendly (Recommended)", "accept both and make it possible to add more later if needed". Two formats, chosen by the header (`src/lib/csv/formats.ts`): `date,start,end` (or `kuupäev,algus,lõpp`), one range per row with a UTC date and times such as `08:00:00Z`, all rows one `csv` period of Tallinn days; and `period_start,period_end,day_start,day_end,range_start,range_end` ("Parents repeated per row (Recommended)"), full UTC instants, each level inside the one above. `,` or `;`; UTF-8 or Windows-1257. **Unconfirmed (#31):** no slot columns yet. | Backend |
| Q3 | Default complexity weights and meaning | 1 = no penalty, 0 = excluded (#22); values in 5.3; one weight per class per search, no per-room override. | Backend |
| Q4 | Are `rooms.event_types` needed? | Yes, to link a room to suitable event types and to seed the popularity list; can be dropped if unused. | Backend |
| Q5 | Source of semester dates for the next-semester warning | **Answered (#20):** "Admin sets a date", with a fallback ("no warn untill 2 months before"). ~~Code constant or environment variable, or read from ASIO. Not a table.~~ The admin's date is `room_sync_state.semester_safe_until` (#82, 4.6); the rule is in `src/lib/semester/`. The copies in #23 and #54 switch to it after #20 is merged. | Backend |
| Q6 | Source of the curriculum and course list | **Answered (#48):** read live from ASIO; the database stores only the user's choices. A curriculum item is one ASIO group (#32); the picker lists every group of the degree-level tabs. ASIO has no course list per group, so courses come from ASIO's course search by code or name ("Typed course search"). ASIO gives no institute or building. The university and institute now come from `curriculum_institutes` (4.11, #118); the building stays "teadmata" and is no longer shown. | Backend |
| Q7 | History of results | Searches stay until the owner deletes them; no automatic clean-up. | Team |
| Q8 | Event length and attendee count | New columns `duration_minutes` (required) and `attendees` (optional); not in the task text but needed by the solver and the capacity data. | Backend |
| Q9 | Production room catalogue | **Answered (#54):** "beginning of semester, once a month with the option to request a refresh in the frontend once a day", "Lazy, no scheduler", "Keep, mark inactive". Database side built in #53 (4.1, 4.6, 4.7); the backend's sync is not merged yet. | Backend |
| Q10 | Does the search run asynchronously? | **Answered (#23, not merged yet):** yes, within `maxDuration = 300` ("Use Vercel's 300 s"). **Unconfirmed:** `POST /api/searches/[id]/run` claims the search and answers 202; the search runs after the response. | Backend |
| Q11 | Does the backend save the search result in the database (`searches.status`, `result`, `error` with the service role) or only send it to the frontend? | It saves it with the service role: safe, because the client cannot fake a result (clients have no update privilege on these columns). The service role key is used only in server code and never reaches the client or the repository. **Answered in part (#23):** errors are Estonian text ("Estonian text"). The server-only client is built: `createAdminClient()` in `src/lib/supabase/admin.ts` (#57). | Backend |
| Q12 | Which event types may a user see? | Seeded types, types used by at least 2 different users and approved by an admin (#87), and the user's own types; `use_count` counts all users. A single user's free text never reaches others. | Team |
| Q13 | Capacity classes for a room with unknown capacity (#49) | A code constant or enum, not a table (the user's decision: "mahutavusklassid enum'i või koodikonstandina, mitte tabelina"). Which role owns the constant and its values (e.g. "väike 1–10", "keskmine 11–30", "suur 31–100", "saal 101+" in #49) are open. Until then the database stores only `rooms.capacity = null`. | Team |
| Q14 | Where the organiser's answer for an unknown capacity is stored (#49) | Open. #49's working assumption: per search, in the `room_items` snapshot; that would need `is_valid_group_items()` to allow a key besides `room_code`. The answer never updates the shared `rooms` catalogue (#49). | Team |

### Differences from the earlier working assumptions in issue #6

Reported, not silently overridden (Standing rule 1):

| Issue #6 / linked issues | This model | Reason |
|---|---|---|
| About 10–12 tables (risk in #6) | 4 tables, lists in `jsonb` and arrays | Lecturer's guidance on table count; the user's instruction. The fourth, `room_sync_state` (#53), holds the atomic sync-attempt claim that the other three cannot (4.6). |
| Weight per complexity class, overridable per room in a group (#6, #8) | One weight per class, per search | The task ties the weight to the complexity class; the per-room override is not in the task text. |
| Room ↔ event type N:M, popularity counter (#6, #7) | `rooms.event_types text[]` and a computed popularity function | Same relation without extra tables; no counter that can drift. |
| Next-semester dates in a configuration table (#6, #12) | A fallback rule in code plus one admin-set date (#20, #82) | Not user data; only the admin's date is stored. |
| Curriculum and course catalogue tables (#28) | Not stored; live from ASIO | Working assumption Q6. |
| CSV storage bucket (#29) | Not needed; the raw file is not kept | Working assumption in 1.4. |
| Levels search → day → range → slot (#6, #9) | period → day → range → slot | See Q1. |

## 10. Issues (proposal only, GitHub is not changed)

| Issue | Proposal | Why |
|---|---|---|
| #6 docs(db): data model and ERD | Closed by this PR | This document. |
| #7 rooms, aliases, complexity, event types | Closed by this PR | `rooms` migration and tests. |
| #8 user room groups with ranking | Closed by this PR | `saved_groups` (`kind = 'room'`). Per-room weight override dropped (see differences). |
| #9 nested time-window schema | Closed by this PR | `searches.time_windows` and `is_valid_time_windows()`. |
| #10 RLS policies | Closed by this PR | Policies and privileges in each migration. |
| #11 PGlite harness and tests | Closed by this PR | `tests/db/`. |
| #12 seed data | Closed by this PR | `supabase/seed.sql`. Semester configuration moves to a code constant. |
| #13 hosted Supabase project and db:push | Closed by this PR | Linked, migrations and seed pushed, types generated; hosted smoke test 12/12 PASS. |
| #18 search requests and results | Closed by this PR | `searches`. |
| #28 curricula, courses and curriculum groups (database) | Closed by this PR, partly; close the catalogue part as "not planned" | Curriculum groups are `saved_groups` with `kind = 'curriculum'`; the catalogue tables are not built (Q6). The original task list named #30, which is a backend issue; #28 is the matching database issue. |
| #29 CSV storage bucket | Close as "not planned" | The raw CSV is not kept. If the backend needs it later, reopen. |
| #30 curricula and course selection (backend) | Stays open | Backend work; its "Depends on #28" becomes "Depends on this PR". |
| #31 parse CSV into time windows (backend) | Stays open; drop "Depends on #29" | It checks the file and returns its `csv` period (`POST /api/csv/check`, #31 Decisions); the search (#23) writes `searches.time_windows` and `csv_filename`. |
