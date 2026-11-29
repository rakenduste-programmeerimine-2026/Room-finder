# Bug log

Every fixed bug, newest first. Follow the `fix-bug` skill to add one. Dates are in UTC.

## Types

| Type | Meaning |
|---|---|
| implicit-state-machine | State spread across flags, fields or columns allowed an invalid combination |
| logic | Wrong condition, calculation or branch |
| time | Time zone, daylight saving or date boundary handled wrongly |
| concurrency | Race condition, ordering or stale data |
| validation | Bad input accepted or good input rejected, including boundaries |
| integration | Mismatch with another layer, service or dependency, such as ASIO |
| database | Schema, migration, query or Supabase policy problem |
| configuration | Environment, build or tooling settings |
| ui | Layout, styling or interaction problem |
| performance | Too slow or too much memory or CPU |
| security | Exposure of data or access |

## Log

| Date | Type | Description | Fix | Issue | State machine |
|---|---|---|---|---|---|
| 2026-11-29 | integration | The ASIO parser read a course code starting with Õ, Ä, Ö or Ü without its first letter ("ÕIG1234.DT" became "IG1234.DT"), because `` treats only ASCII as letters; found by an independent test audit before the Pull Request. | `COURSE` in `src/lib/asio/parse.ts` uses Unicode-aware lookarounds (`p{L}`) instead of ``; table tests cover the four letters, a 5-letter prefix, a lower-case suffix and a glued code. | #21 | – |
| 2026-11-29 | integration | The ASIO parser took the first time-like text in a booking, so a course name such as "Demo 9:00-9:30 seminar" (which precedes the time on room pages) would set the booking time; found by an independent test audit. | `TIME` now matches only a text of its own ended by `<br/>`, as on real room and group pages; a new group-page fixture and a course name with a time pin it; all 98 sampled real pages give the same bookings. | #21 | – |
| 2026-11-29 | integration | A cancelled-event room listed after a booking link was missed when the cell had no `</td>`, and an unclosed cell could borrow the next booking's cancelled room; found by an independent test audit. | The parser looks after the link only up to the next `<td>` or `</td>`, at most 2,000 characters; tests cover an unclosed cell and a neighbouring cancelled booking. | #21 | – |
| 2026-11-29 | validation | `retryAfterMs` read a Retry-After of "3.5" or "-1" as a date in 2001 and returned 0, so the retry ran at once instead of after 1 s; found by an independent test audit. | Only whole seconds or an HTTP date ("Sun, …") are accepted, anything else is null; table tests cover decimals, negatives, exponent form and padding. | #21 | – |
| 2026-11-28 | ui | While the form was hidden (a group editor, the loading screen or a result), the page registered no drag listeners, so the browser would open a CSV file dropped there and leave the page with every input; found by the prompt-compliance-reviewer before the first commit. | `PageFileDrop` in `csv-upload.tsx` always prevents the default of file drags and hands a file over only while the form is shown; component tests check that the drop is prevented and ignored. Not an implicit state machine: one `active` flag decided both listening and taking. | #33 | – |
| 2026-11-28 | logic | In the curriculum group editor, a place filter chosen on one degree level tab stayed set on the next tab, which lists other values, so the list could be empty while the dropdown showed "Kõik"; found by the prompt-compliance-reviewer before the first commit. | Changing the tab clears the place filters (`selectLevel` in `curriculum-group-editor.tsx`); a component test reproduces it. Not an implicit state machine: one record of independent filters, whose tab change missed the reset. | #32 | – |
| 2026-11-27 | integration | Wrapping the new search form in React's `<Activity>`, to keep its inputs while the room group editor is open, froze the page in Chrome right after loading; found in the browser check before the first commit, while the jsdom tests passed. | The form is hidden with the `hidden` attribute instead, which also keeps every input; the comment in `search-form.tsx` warns against `<Activity>`. Isolated by removing parts of the page one at a time in the dev server; the cause inside React or Next.js was not identified. No automated test: jsdom does not reproduce it. | #25 | – |
