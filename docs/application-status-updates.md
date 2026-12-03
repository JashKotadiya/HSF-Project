# Application status banners

The volunteer banner for #103 consumes persisted first-view and decision events from #96. It polls every 30 seconds while visible and refreshes on return to the tab. It displays the latest undismissed update per application, links to the application card, and offers messaging after approval. Review and decision reversals replace an older banner for the same application.

## Proposed #96 integration contract

Expose an authenticated RPC named `list_my_application_status_updates(p_cursor text)` returning one JSON object with this shape.

```json
{
  "next_cursor": "opaque-server-cursor",
  "events": [
    {
      "event_id": "stable-milestone-id",
      "application_id": "application-id",
      "project_title": "Community tutoring website",
      "kind": "decision",
      "status": "approved"
    }
  ]
}
```

- Resolve the volunteer from `auth.uid()` and return only their applications. An event is observable only after its application update commits.
- With a null cursor, return the current high-water mark and an empty event list. The first visit on a browser establishes a baseline without showing historical banners.
- Otherwise return at most 25 newer, committed events in ascending order with a cursor through that page. Return the same cursor when there are no updates. The cursor must avoid skipping events that commit after an earlier poll, including transactions that start in a different order. A caller-supplied cursor never grants access.
- Use globally stable event IDs. Include `viewed` for the first recorded review and `decision` for status changes, including reversals. Use the current saved status (`pending`, `approved`, or `rejected`). Return the project title through the application's authorized relationship, or null when unavailable.
- Return a database error for failed reads so the client can retry without advancing its cursor.

The client keeps its cursor, recent event IDs, and pending banners in browser storage scoped to the signed-in volunteer. Returning on the same browser resumes from that cursor. Dismissing an update keeps it dismissed across reloads. This preference is local to the browser. With storage blocked, the current tab can show and dismiss updates in memory until reload.

The UI remains hidden when the RPC is not installed. #96 must supply the RPC and verify its authorization and cursor behavior before this feature can show live banners.
