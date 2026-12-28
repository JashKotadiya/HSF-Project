# Organization approval rollout

After activation, a new organization can verify its email, sign in, and submit a registration from **Registration**. Project and applicant tools unlock after approval. An organizer can update a pending request or submit a correction after a decline. The previous decision remains visible while HSF reviews the correction.

## Stage the release

Every HSF Impact staff account can open **Admin site** → **Organization review** and decide another account's request. The database checks the current server-managed boolean `hsf_impact_admin` each time. Staff check the organization against a public website or directory, verify the organizer's connection and review the proposed volunteer work. If information is missing, explain how to correct it in the decline reason. Use internal notes for private verification details.

1. Use a controlled Supabase project first. Turn on email confirmation for email signups. Check that an HSF Impact user can open the queue before admitting new organizations. The frontend enables registration by default. Only set `NEXT_PUBLIC_ORGANIZATION_APPROVAL_ENABLED=false` on builds that will never use the approval database checks.
2. Apply `profiles_signup.sql`, `applications.sql`, and `nonprofit_settings.sql` before `organization_approval.sql`. Reapply `conversations.sql`, `application_history.sql`, `contact_email_preferences.sql`, and `project_outcomes.sql` for their approval checks. Deploy the updated `send-custom-email` function and frontend before activation. For the optional decision email, also apply `notification_email_jobs.sql` and follow the [email worker setup](email-setup.md#scheduled-message-and-organization-emails).
3. Optional for managing additional reviewers only. The Supabase database owner designates the first review administrator using the administrator's Auth user UUID.

   ```sql
   insert into public.organization_review_staff (user_id, is_admin)
   values ('<administrator-auth-user-uuid>', true)
   on conflict (user_id) do update set is_admin = true;
   ```

   The administrator can grant or revoke ordinary reviewer access from **Organization Review** using the account UUID. Changes to administrator access are handled by the database owner. To remove all review access, remove both the direct grant and any HSF Impact grant.

## Activate the agreed rollout

Run [activate_organization_approval.sql](../supabase/activate_organization_approval.sql) as the database owner after deploying the frontend and server checks. The one-time snapshot preserves the existing test organizations and their listings. Every organization created after activation must submit a registration and be approved. Repeating activation never exempts later accounts. Leave the frontend enabled once the database checks are active.

Verify pending and declined organizers can sign in and see their own request. Check that they cannot write projects, read or update project applications, download another applicant's resume, or use organization messaging and applicant email. Verify a volunteer can still read their own application. Use a separate reviewer to approve a request and verify organization access. Confirm that another reviewer cannot save a second decision on the same version, and that a decline reason is visible to the organizer while internal notes are visible only to reviewers.

Record the chosen mode, test results, revision, and any unresolved launch checks in the client handoff checklist.
