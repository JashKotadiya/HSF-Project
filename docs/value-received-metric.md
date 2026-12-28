# Value-received metric (#46)

## HSF agreement

**Status: not recorded.** The definition below is implemented, but the repository has no record that HSF agreed to it. Fill this in once HSF confirms.

| Item | Record |
| --- | --- |
| Agreed by (name and role) | |
| Date | |
| Where it was agreed (meeting notes or email) | |
| Changes requested | |

## Definition

**Confirmed useful outcomes** is the number of completed projects whose current owner answered Yes to "Did this project deliver something useful for your organization?"

- **Unit:** projects. Each completed project counts once.
- **Calculation:** completed projects with a Yes answer.
- **Response coverage:** projects with a Yes or No answer, out of all completed projects.
- **Awaiting response:** completed projects minus responses.

`get_project_outcome_metrics()` in `supabase/project_outcomes.sql` returns the counts. HSF staff see them at `/admin/impact`.

## Inputs

| Input | Source | Reliability | When it is missing |
| --- | --- | --- | --- |
| Completed project | `posts.status` is `Closed`, set by the organization | Depends on organizations closing projects. `Closed` doesn't record why a project ended or whether a volunteer worked on it. | Projects that aren't closed are not counted. |
| Useful, Yes or No | `project_outcomes.useful`, saved by the project's current owner | Self-reported and not independently checked. The owner can change it. | Unknown. It counts as awaiting response, never as No. |

## Measured results and estimates

The report contains no estimates. Every figure is a count of saved records, and the page says the outcomes are self-reported. Unanswered projects are not filled in or projected from the answers received.

Volunteer hours are not used. The `volunteer_hours` table exists, but the app has no screen for logging hours, so there is no reliable source yet. Dollar values are not used either.

## Examples

| Completed | Yes | No | Confirmed useful outcomes | Responses received | Awaiting response |
| --- | --- | --- | --- | --- | --- |
| 10 | 5 | 1 | 5 | 6 of 10 | 4 |
| 3 | 0 | 0 | No responses yet | 0 of 3 | 3 |
| 2 | 0 | 2 | 0 | 2 of 2 | 0 |
| 0 | 0 | 0 | No responses yet | 0 of 0 | 0 |

If the report can't be loaded, the page shows an error and a retry button instead of figures.

These cases are covered by `tests/project-outcomes.test.cjs` and `frontend/tests/impact-report.test.mjs`.

## Assumptions and limitations

- A project that was cancelled, or closed without ever having a volunteer, still counts as completed.
- Organizations that answer may differ from those that don't, so read the count together with response coverage.
- A Yes doesn't measure how much value was received.
- Reopened projects are left out while they are active. An answer from a previous owner is ignored after a transfer, and deleting a project deletes its answer.
- Consultation reporting is deferred until HSF requests it. [Issue #45](https://github.com/JashKotadiya/HSF-Project/issues/45) tracks the decision. [PR #167](https://github.com/JashKotadiya/HSF-Project/pull/167) preserves the prototype. Before enabling it, agree on which sessions count, who records them and how to avoid duplicates.
