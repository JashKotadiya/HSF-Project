# HSF admin and maintenance guide

This guide separates tasks available on the website from tasks that require the person managing its accounts and hosting.

## Who can see what

| Role | Main access |
| --- | --- |
| Volunteer | Own profile and applications, active projects, and eligible conversations. |
| Organization | Own settings and projects, applicants to its projects, and eligible conversations. |
| HSF reporting staff | Admin site, organization review and HSF Impact, plus their regular account pages. |
| Additional organization reviewer | Admin site and organization review only, plus their regular account pages. |
| Technical administrator | Supabase and hosting controls, depending on account permissions. This is outside the website. |

## Sign in to the admin site

Sign in to HSF with your own account email and password. Choose **Admin site** in the top menu or visit `/admin`. Choose **Organization review** to check a registration and record a decision. Reporting staff can also choose **HSF Impact** for project results. Use **Back to HSF** to return to your regular dashboard. **Sign out** ends the session for both areas.

If you do not see the button, ask the technical administrator to check your account. Sharing the URL does not grant access. Self-registration as a volunteer or an organization gives no staff permissions.

## Grant or remove staff access

The technical administrator should verify the employee and match the employee's email to their Supabase Auth user ID. For reporting and review, set the boolean `hsf_impact_admin` in that account's server-managed app metadata. Preserve all other metadata. Remove the grant when the person leaves. Reapply `supabase/organization_approval.sql` when upgrading so the permission check includes both tools.

For review alone, a review administrator can grant access by account ID in **Organization review**. To remove all access, check both grants. See the [organization approval guide](organization-approval.md). Never share passwords or put staff credentials in the website code.

## Add or remove a user

People can create a volunteer or organization account from the sign-in page with **Sign up**. There is no website screen where HSF staff can create or remove someone else's account. For a mistaken, duplicate, or departing account, send the account email and the requested action to the designated technical administrator. Confirm whether the person's project, application, and message history must be retained before removal.

## Update public content

An organization changes its description in **Settings** and its own project posts in **My Projects → project actions → Edit Project**. It can change Draft and Active status there. HSF does not currently have a general page for editing website text, the Help questions, or another organization's post. Ask the website maintainer for those changes.

## Export data

The website has no general CSV or spreadsheet export button. An organization can download an applicant's resume from **Applicants**. HSF Impact displays summary counts. For a broader export, tell the technical administrator what fields, date range, and purpose are needed. They should export from the database with appropriate access and protect personal information.

## Reset a password

Ask the account holder to choose **Forgot password?** on the sign-in page. They can request a link and choose a new password themselves. They can also use **Sign in without a password (magic link)**. If they cannot access the email on their account or neither email arrives, refer them to the designated technical administrator. Never ask someone to share their password or email link.

## Routine checks

Each week, check new applications, unanswered Messages, and any completed projects waiting for an outcome response. Before a public launch or major update, ask the maintainer to test sign-in, application submission, decisions, messages, email delivery, and the HSF Impact report with test accounts.

## Things you should never do

- Do not delete a project or account just to hide an old record. Ask first how its application and message history will be kept.
- Do not share passwords, Supabase secret keys, or private resumes in a public document.
- Do not use the HSF Impact Yes count as a measure of volunteer hours or money saved.
