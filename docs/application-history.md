# Application history (issue #96)

Backend contract for the milestones shown in the progress timeline (#97) and the status banners (#103).
Setup: run `supabase/application_history.sql` in the Supabase SQL Editor after `applications.sql`. It is safe to re-run.

## What is recorded

One row per event in `public.application_events`, written only by database triggers on `public.applications`, in the same transaction as the saved change. If the write fails or is rolled back, no event exists.

| kind | When it is recorded | `status` on the event |
| --- | --- | --- |
| `submitted` | The application is created. Exactly one per application. | `pending` |
| `viewed` | `viewed_at` first changes from empty to set. Exactly one per application; later or repeated `viewed_at` writes add nothing. | the status when it was viewed |
| `decision` | `status` changes to a different value, including a move back to `pending`. Saving the same status again adds nothing. | the new status |

`applications.status` still holds only `pending`, `approved` or `rejected`; existing clients are unaffected.

Event times (`occurred_at`) are the database clock at the time of the write. A client-supplied `viewed_at` never becomes an event time.

## Ordering

Events for one application are ordered by an internal increasing sequence, so the order is the order the changes were saved, even if two events share a timestamp. Functions return them already ordered; clients should keep that order and not re-sort by time. Row locks serialize overlapping updates to one application, and two changes in one transaction produce two ordered events.

## Honest gaps (`source`)

Applications that existed before this setup are backfilled from the fields that exist:

- `submitted` at `created_at`, `viewed` at `viewed_at`, and one `decision` for an already approved or rejected application.
- The decision time was never recorded, so a backfilled decision has `occurred_at = null` and `source = 'backfilled'`. Show it as "date unavailable"; never substitute the creation time.
- A backfilled application's earlier reversals are unknowable and are not invented.

Recorded events have `source = 'recorded'` and always have a time.

## Reading (RPC only; the table is not readable by clients)

All return `event_id` (stable uuid as text), `application_id`, `kind`, `status`, `occurred_at` (nullable), `source`.

- `list_my_application_milestones()` - every event of the signed-in volunteer's applications, grouped by application, each in order. Signed-out: error `42501`.
- `list_application_milestones(p_application_id text)` - one application, in order. Only the applicant or the owner of the project may call it. Anyone else, or a missing id, gets error `42501` ("Application history unavailable").

## Status-update feed

`list_my_application_status_updates(p_cursor text)` returns `{ next_cursor, events: [{ event_id, application_id, project_title, kind, status }] }`.

- `p_cursor = null`: returns the current position and no events (a first visit shows no history). Store `next_cursor`.
- Otherwise returns up to 25 events after the cursor, oldest first, with a cursor through the last one. If there is nothing new the same cursor is returned.
- Only `viewed` and `decision` events with `source = 'recorded'` are returned: never submissions, never backfilled history, never someone else's events.
- Events become visible once their transaction has finished, so a slow transaction that commits late is delivered later rather than skipped. A just-saved change may take a moment to appear.
- A malformed cursor returns error `22023`; keep the old cursor and retry.
- Cursors are opaque (`v1.<n>.<n>`). Do not parse them.

## Not covered here

The frontend does not yet read a consistent snapshot of status plus history in one call (see #128).
