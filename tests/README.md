# Local application regression checks

From the repository root:

```bash
npm ci
npm --prefix frontend ci
npm run test:local
```

These tests require no Supabase credentials. They execute the application SQL in an in-memory PostgreSQL instance and exercise the application form with isolated React hooks and the real Supabase JavaScript client using mocked HTTP responses. They do not replace browser end-to-end tests or verification against the deployed database.

Coverage includes repeated database setup, migration from an enum status column, preservation of existing application data, RLS boundaries, normal submissions, duplicate submissions, project closure during upload, upload permission failures, failed status checks, project discovery filtering, and application conversation messaging access (participant roles, unauthorized access, ordering, retries, empty and whitespace-only message rejection, rejected read-only history, and read cursors). Application history (#96) is covered by `tests/application-history.test.cjs`: milestone recording, repeated and reversed decisions, failed writes, read access, backfill of existing records, rerunnable setup, and the status-update feed cursor.

The existing root `npm test` command runs the separate hosted database checks in `supabase/tests/test-application-rls.mjs`. That command requires the configuration in `supabase/.env` and creates and cleans up test records in the configured project.
