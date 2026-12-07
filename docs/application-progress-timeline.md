# Application progress timeline

My Projects (#97) shows each volunteer application's progress in two places:

- A compact summary on every application card, below the existing status badge: a one-line headline and three steps (Submitted, Review, Decision). Each step has a label, a distinct shape and screen-reader text, not only a color.
- A detailed timeline behind **Show timeline** on the same card. It lists the recorded milestones in order with their timestamps, the next expected step for pending applications, a link to the project page while the project is Active, and a link to the application's conversation when one already exists.

The timeline ends at the application decision. The matched project's later work lifecycle belongs to the separate project tracker (#22).

## What each state means

| Saved data | Summary | Timeline |
| --- | --- | --- |
| `pending`, no first view | Submitted. Waiting for the organization's first review | Submitted, then "Waiting for the organization to review" and "Decision not made yet" as upcoming steps. Never labeled as viewed. |
| `pending`, first view recorded | Under review, with the first-view date | Submitted, Organization viewed your application, Decision not made yet |
| `approved` | Approved | Submitted, reviewed or viewed, Approved |
| `rejected` | Not selected | Submitted, reviewed or viewed, Not selected. No step toward approval is shown. |
| `pending` after an earlier decision | Back under review | Each saved decision in order, including "Moved back to review" |

When a date was never recorded, the step stays in the timeline with a short explanation instead of a timestamp. Approval and rejection dates are never derived from the submission time. A decision with no recorded first view appears as "Reviewed by the organization" without a date.

## Data sources

Progress is built only from persisted data. Decisions are never shown optimistically, so a decision that failed to save never appears as a timeline event.

1. `applications.created_at`, `viewed_at` and `status` for the signed-in volunteer. These are always available.
2. Saved milestones from the #96 RPC below, when it is installed. They add decision timestamps and the history of reversals.

The saved `status` is the source of truth for the current outcome. When the history and application reads disagree, the timeline omits decision history and uses the current outcome without a date. A move back to review appears only when the history has a recorded reversal.

The page reloads this data when it opens, when the window regains focus, when the tab becomes visible again, when the status banner reports a saved update (`hsf:application-status-updated`), and on **Try again**. Results are tagged with the signed-in account, so switching accounts never shows another volunteer's applications. If a refresh fails, the last successfully loaded progress stays on screen with a retry notice.

Project details (title, organization, location and whether the project is Active) are read separately. A project the read doesn't return is shown as no longer available. If the read itself fails, the card says the details couldn't load and offers **Reload project details**, and the page shows a retry notice; it never labels the project as removed. A failed refresh keeps the project details from the last successful load.

A failed history refresh also keeps the last loaded milestones for the same account, with a retry notice. The summary shows the saved status without a decision date until history refreshes successfully.

## Proposed #96 integration contract

Expose an authenticated RPC named `list_my_application_milestones()` that returns rows of this shape:

```json
[
  {
    "event_id": "stable-milestone-id",
    "application_id": "application-id",
    "kind": "decision",
    "status": "approved",
    "occurred_at": "2026-11-20T15:04:05Z"
  }
]
```

- Resolve the volunteer from `auth.uid()` and return only milestones for their own applications. Return a milestone only after its application update commits.
- `kind` is `submitted`, `viewed` (the first recorded view) or `decision` (each saved status change, including reversals back to `pending`). `status` is the application status saved with that milestone.
- Order rows by application, then by the order the milestones happened. Event IDs must be stable across calls.
- Use `null` for `occurred_at` only when a backfilled milestone has no supported timestamp. Never fill it from another field.
- Return a database error for failed reads.

While the RPC is not installed (`PGRST202` or `42883`), the page uses the saved application fields only and shows no error. Any other RPC failure shows a retry notice, and progress falls back to the saved fields.
