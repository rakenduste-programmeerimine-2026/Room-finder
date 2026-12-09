# ASIO room classes, buildings and booking rules

What ASIO and two booking guides say about rooms, for the room catalogue (#54, #68, #69), the capacity question (#49, #70) and the room hints in the UI (#71). Each section separates what was **seen** (audit, with the date and source), what was **asked** (quoted requirement) and **our understanding** (not confirmed).

Sources:

- ASIO, room calendars (`kt=tila`), read on 2026-12-01: one room list per class and six room pages, fetched politely (10–60 s apart) by `experiments/asio/fetch-types.sh` and `fetch-buildings.sh`.
- "ASIO juhised", ASIO ver. 15.50, last changed 2018-07-02 (the manual): sections 2.2.1, 2.2.3, 3.1, 3.8.2.
- "Ruumide broneerimine", the student union's room booking guide (the guide).

## Requirement (quoted)

The backend role, 2026-12-01:

> room complexity is determined by the arv button in the ui reffering to computer classes and all of them need institute premission, try to determine what the other prefixes mean there was an asio manual maybe they are documented there use the info in this file to augment the ui or backend with useful info

## Room classes ("Ressursi klass")

**Seen.** The room calendar lists the classes as filter links (`laji=<class>||%`). Its legend says: "\* tärniga gruppidele ja ruumidele neis gruppides kehtivad kasutuspiirangud" (groups and rooms marked \* have usage restrictions). The manual's room info box shows the class as "Ressursi klass" (example: A-002, AUDyle100, 401 seats).

| Class | ASIO's legend | Restricted (\*) | Rooms on 2026-12-01 | Capacities seen | Seen in names |
|---|---|---|---|---|---|
| ARV | arvutiklassid | yes | 12 | 7–36, none unknown | Arvutiklass, Arvutilabor |
| AUD10-20 | auditooriumid 10-20 kohta | no | 19 | 10–20 | Seminariruum, Auditoorium |
| AUD21-25 | auditooriumid 21-25 kohta | no | 21 | 21–26 | |
| AUD26-30 | auditooriumid 25-30 kohta | no | 9 | 26–30 | |
| AUD31-40 | auditooriumid 31-40 kohta | no | 16 | 32–40 | |
| AUD41-50 | auditooriumid 41-50 kohta | no | 6 | 42–50 | |
| AUD51-70 | auditooriumid 51-70 kohta | no | 10 | 50–68 | |
| AUD71-100 | auditooriumid 71-100 kohta | no | 2 | 83–94 | |
| AUDyle100 | auditooriumid 100+ kohta | no | 6 | 111–329 | Auditorium Maximum, Aula |
| NOU | nõupidamisruumid | yes | 23 | 6–45, 5 unknown | Seminariruum, Ruum |
| RAK | Rakvere kolledž | yes | 0 | | |
| SPE | spetsiaalotstarbelised ruumid | yes | 52 | 4–87, 46 unknown | labs, workshops, studios |
| VÄLIS | ülikooliväline tegevuskoht | yes | 105 | 18–96, 87 unknown | other institutions, schools, a Helsinki conference centre, field trips ("Õppekäik"), e-learning, "JÄÄB ÄRA" |
| ÜLD | üldruumid | yes | 13 | none known | atriums, galleries, foyers |

The manual (2018) also shows `ZZ_nonstrukt`, which ASIO no longer lists.

**Our understanding.**

- The AUD classes are ASIO's own capacity bands, so they suit #49's capacity classes (#70). Every AUD and ARV room has a capacity; the 109 rooms without one are SPE, ÜLD, NOU and VÄLIS.
- Every class except AUD is restricted as a whole, also for rooms whose name has no `*`.
- VÄLIS is not a university room: it should not be offered in the search. The sync (#54) drops e-learning and "JÄÄB ÄRA" entries by name. Since #68 ("Do not sync them") VÄLIS is a class that is not synced: its places are stored as ASIO lists them but read as inactive through `rooms_effective` (#69), so an admin can turn the class on at once (#74: "Immediately").
- ARV needs institute permission (the requirement above); the computer classes' own notes agree (for example "Digitehnoloogiate instituut. Tasuline broneerimine …").

## Buildings

**Seen.** The room code starts with the building: the manual's room header reads "Kõik tüübid / ASTRA / A-002 …"; room names "MARE aatrium", "MARE fuajee" have codes `M-…`; room N-416's note gives a `nova-…@tlu.ee` booking address. Prefixes on 2026-12-01: A 32 rooms, M 30, N 32, S 31, T 33, V 14, Li12 16, ELU 1.

| Prefix | Building | Basis |
|---|---|---|
| A | Astra | seen (manual) |
| M | Mare | seen (room names) |
| N | Nova | seen (booking address) |
| S | Silva | our understanding (TLÜ campus building names) |
| T | Terra | our understanding |
| V | Vita | our understanding; the guide names the "Vita pallisaal" |
| Li12, ELU | unknown | not seen |

## Room notes

**Seen.** A room page shows the room's note from ASIO under the legend, for example "Digitehnoloogiate instituut. Tasuline broneerimine e-post: …. Hinnakiri ruumi infos." for the DTI computer classes, or the Nova rooms' booking address. The manual's room info box also has the area (M²), the description ("Kirjeldus") and the equipment ("Varustus").

**Our understanding.** The note names who manages the room and how to ask for it; storing it with the room (#69) would let the UI show it next to a restricted room (#71).

## Booking rules

**Seen in the manual.**

- 2.2.3: if the event is teaching, ask the institute's study adviser ("õppenõustaja"); if it is an institute's event that is not teaching, ask the institute's office; otherwise the university's conference centre helps.
- 3.1: rooms are in special use ("erikasutuses") or priority use ("eeliskasutuses"). A special-use room has `*` in its name; before booking, ask whether the time suits; whom to ask is in the room's info. All other teaching rooms are in someone's priority use for teaching.
- 3.8.2: a cancelled class moves to a "JÄÄB ÄRA" room, which frees the original room (already handled by the scraper, #21).

**Seen in the guide** (student union units only):

- Book through the student union's form at least 3 working days before the event; check first that the room is free in mASIO.
- Technical equipment: ask at least 3 working days ahead as well.
- A vague description such as "koosviibimine" is not accepted.
- Several dates in the same room: one form, with the dates in the comments.
- The Vita ball hall: agree with the sports club first (it has priority). The Astra atrium in the evening: consent from every institute's administrative head.

**Our understanding.**

- These map onto the complexity classes: the guide's form is `google_form` (for student union units), a restricted room is at least `contact_owner`, ARV is `institute_permission` (required above). Which class every other room gets is for the team (#68).
- The booking route and the guide's rules are hints for the result page (#71).
