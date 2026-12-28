# Organization approval rollout

After activation, a new organization can verify its email, sign in, and submit a registration from **Registration**. Project and applicant tools unlock after approval. An organizer can update a pending request or submit a correction after a decline. The previous decision remains visible while HSF reviews the correction.

## Stage the release

The frontend leaves review off by default. Until HSF chooses a rollout, leave
`NEXT_PUBLIC_ORGANIZATION_APPROVAL_ENABLED` unset and skip database activation.
The dashboard then needs no registration lookup and both review and registration
pages are hidden. For a rollout, install the SQL first, set the flag to `true`
and rebuild the frontend before activating the database checks. Keep the flag on
after activation so organizers can reach registration. Removing it does not undo
database access restrictions.

1. Use a controlled Supabase project first. Turn on email confirmation for email signups and use separate organizer, staff, and volunteer accounts. Confirm the final registration fields and support contact with HSF. The application currently requires an organization name, website or public reference, short description, organizer name, and verified work email.
2. Apply `profiles_signup.sql`, `applications.sql`, and `nonprofit_settings.sql` before `organization_approval.sql`. Reapply `conversations.sql`, `application_history.sql`, `contact_email_preferences.sql`, and `project_outcomes.sql` for their approval checks. Deploy the updated `send-custom-email` function and frontend before activation. For the optional decision email, also apply `notification_email_jobs.sql` and follow the [email worker setup](email-setup.md#scheduled-message-and-organization-emails).
3. The Supabase database owner designates the first review administrator using the administrator's Auth user UUID.

   ```sql
   insert into public.organization_review_staff (user_id, is_admin)
   values ('<administrator-auth-user-uuid>', true)
   on conflict (user_id) do update set is_admin = true;
   ```

   The administrator can grant or revoke ordinary reviewer access from **Organization Review** using the account UUID. Changes to administrator access are handled by the database owner. HSF Impact permissions do not grant review access.

## Activate the agreed rollout

Before running one of the commands below, confirm with HSF how existing organization accounts should be handled. Capture the current organizations and active listings for verification. Neither mode unpublishes a listing.

| HSF decision | Run as the database owner |
| --- | --- |
| Keep existing organization accounts active | `select public.activate_organization_approval(true);` |
| Require existing accounts to register and be reviewed | `select public.activate_organization_approval(false);` |

The first option saves a one-time snapshot of current organization accounts. The second option means owners of existing listings cannot manage applicants or update listings until approved. Have staff available to process those requests if HSF chooses this option. Rerunning the same command does not resnapshot accounts. The command rejects a different choice after activation.

Verify pending and declined organizers can sign in and see their own request. Check that they cannot write projects, read or update project applications, download another applicant's resume, or use organization messaging and applicant email. Verify a volunteer can still read their own application. Use a separate reviewer to approve a request and verify organization access. Confirm that another reviewer cannot save a second decision on the same version, and that a decline reason is visible to the organizer while internal notes are visible only to reviewers.

Record the chosen mode, test results, revision, and any unresolved launch checks in the client handoff checklist.
