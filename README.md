# HSF Project

HSF Project is a volunteer opportunity platform for the Human Service Forum. It connects nonprofit organizations with volunteers who can contribute technical skills to community projects. Organizations can publish their needs, review applications, and manage project listings. Volunteers can discover opportunities, apply with a resume, and track their application status.

For the client guide, see the [single Google Doc](https://docs.google.com/document/d/1TeMQZ9ZKmMRR6eXrI6Ral0KacD80-sR5VdMtc0Y32K4/edit) or the [local quick start](docs/client-website-guide.md).

## Features

- Email and password registration and login with volunteer and nonprofit roles.
- Project discovery with keyword search and filters for causes and technical skills.
- Nonprofit dashboards for creating, editing, and managing Draft, Active, and Closed listings.
- Volunteer applications with short answers and resume uploads.
- Applicant review tools for nonprofits to view applications, download resumes, and approve or reject applicants.
- A volunteer dashboard for tracking submitted applications.

## Technology

| Component | Technology |
| --- | --- |
| Frontend | Next.js, React, TypeScript, Tailwind CSS |
| Backend | Python, FastAPI, Uvicorn |
| Authentication, database, and file storage | Supabase |

The frontend currently connects directly to Supabase for authentication, project data, applications, and resume uploads. The FastAPI backend also provides endpoints for browsing active projects and managing project posts.

## Project structure

```text
HSF-Project/
  frontend/    Next.js application
  backend/     FastAPI application
  supabase/    Database and storage setup scripts
```

## Getting started

### 1. Install prerequisites

- Git
- Node.js 20.9 or later and npm, as required by [Next.js](https://nextjs.org/docs/app/getting-started/installation#system-requirements)
- Python 3 with pip and the venv module
- Access to a configured development Supabase project

### 2. Clone the repository

```bash
git clone https://github.com/JashKotadiya/HSF-Project.git
cd HSF-Project
```

If you already have a local checkout, open its `HSF-Project` folder instead. The commands below start from this repository root unless stated otherwise.

### 3. Configure Supabase

Ask a project maintainer for access to the development Supabase project and its configuration. The application expects existing `profiles`, `posts`, and `applications` tables.

The scripts in `supabase/` extend that existing schema:

- [profiles_signup.sql](supabase/profiles_signup.sql) configures profile access policies and creates profiles when users sign up.
- [applications.sql](supabase/applications.sql) configures application fields, access policies, and the private `resumes` storage bucket.
- [nonprofit_settings.sql](supabase/nonprofit_settings.sql) adds organization profile fields and blocks volunteers from editing them.
- [organization_approval.sql](supabase/organization_approval.sql) installs organization registration, staff review, and approval access checks. Run it before the conversation, application history, and contact email scripts. Follow the [rollout guide](docs/organization-approval.md), then run [activate_organization_approval.sql](supabase/activate_organization_approval.sql) to keep existing test accounts active and require review for new organizations. HSF Impact staff can review requests under **Organization Review**.
- [conversations.sql](supabase/conversations.sql) configures per-application messaging tables, access policies, and RPCs for listing, sending, and marking messages read.
- [message_push.sql](supabase/message_push.sql) queues private alerts for opted-in devices. Run it after the organization approval and conversation scripts. See [push setup](docs/message-push.md).
- [application_history.sql](supabase/application_history.sql) records application milestones and exposes the timeline to participants.
- [contact_email_preferences.sql](supabase/contact_email_preferences.sql) adds optional contact email sharing for volunteers and nonprofits.
- [project_outcomes.sql](supabase/project_outcomes.sql) records completed project feedback and provides staff outcome totals.
- [notification_email_jobs.sql](supabase/notification_email_jobs.sql) queues platform message and organization decision emails. Run it after the conversation and organization approval scripts. See [notification worker setup](docs/email-setup.md#scheduled-message-and-organization-emails).
- [email_deliveries.sql](supabase/email_deliveries.sql) tracks each automatic notification. Confirmed failures can retry, and unconfirmed sends are held for review. Rerun it before deploying the updated `send-match-emails` and `send-status-email` functions. See [email setup](docs/email-setup.md) for the rollout steps.
- [contact_sharing_cleanup.sql](supabase/contact_sharing_cleanup.sql) clears `applications.applicant_email` after status emails deliver to account addresses. Run it only after the updated edge functions are deployed.
- [volunteer_profiles.sql](supabase/volunteer_profiles.sql) adds editable profile details and resume policies.
- [interests.sql](supabase/interests.sql) adds the shared cause-category list and private saved volunteer preferences. Run it after `profiles_signup.sql`. Existing project causes are retained and registered, and new project causes are registered automatically.
- [search_projects.sql](supabase/search_projects.sql) provides cause/skill/status/keyword filtering and stable server-side sorting and pagination. It replaces the earlier search signatures while preserving the original five positional arguments and named calls.
- [recommend_projects.sql](supabase/recommend_projects.sql) ranks Active projects for a signed-in volunteer using interests, skills, and similar-profile participation. See [docs/matching-algorithm.md](docs/matching-algorithm.md).

Notification emails (new applications, acceptances, rejections, and the "Email applicant" form) are sent by the Edge Functions in `supabase/functions/` through a free Gmail relay, so no domain is needed. See [docs/email-setup.md](docs/email-setup.md) to create the Gmail account, deploy the relay, test it, and connect it to Supabase.

Apply `interests.sql` and the updated `search_projects.sql` **before deploying the frontend changes for PR #81**. Both scripts run in transactions and can be rerun. Without the updated search function, the browser shows a retryable error rather than returning incomplete matches. Volunteers save their preferences in the **Interests / Cause Areas** section of their profile; those selections are independent of technical skills.

Local regression checks (no production database needed):

```bash
npm ci
npm run test:local
cd frontend
npm ci
npm run test:applications
npm run test:auth
npx tsc --noEmit --incremental false
```

These scripts assume the base tables already exist. For a new Supabase project, obtain the base schema from a maintainer before applying these scripts in the SQL Editor.

#### Project outcomes report

For issue #46, the project measure is the number of completed projects whose current nonprofit owner answers Yes to “Did this project deliver something useful for your organization?” Response coverage counts both Yes and No answers. Each project counts once. For example, 10 completed projects with 5 Yes and 1 No produce 5 confirmed useful outcomes, 6 of 10 responses, and 4 awaiting response. An unanswered project has an unknown outcome. If no one has replied, the report says so. If people replied but all said No, it displays zero confirmed outcomes.

Apply `supabase/project_outcomes.sql` after the base `posts` schema. Organizations can open **Report outcome** from a completed card in My Projects and save or update their answer. The report uses the app's existing `Closed` status, displayed as Completed. Reopened projects are excluded while active. Responses from a previous owner are ignored after a transfer, and deleting a project removes its response. This is a self-reported project metric. Consultation reporting is deferred until HSF requests it (#45). Hours and dollar estimates are outside this measure. The full definition, its inputs and the status of HSF's agreement are in [docs/value-received-metric.md](docs/value-received-metric.md).

HSF staff sign in to the regular HSF website and use **Admin site** at `/admin`. The [admin guide](docs/client-admin-guide.md) covers access. **Organization review** and **HSF Impact** use separate permission checks on the server. A trusted Supabase administrator must grant approved staff accounts the boolean `hsf_impact_admin: true` in server-managed `app_metadata`. Staff can sign in again to refresh the navigation link. The reporting RPC checks the current staff grant each time and returns aggregate counts. Use the [Supabase Auth Admin API](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid) from a trusted server when setting the grant.

Enable email and password authentication and configure authentication redirects for your local frontend URL, normally `http://localhost:3000`. If email confirmation is enabled, confirm your email before signing in.

For email sign-in and password reset, set Supabase **Authentication → URL Configuration → Site URL** to the hosted frontend. Add the exact frontend root and `/reset-password` URLs for each test or hosted environment. For local development, add `http://localhost:3000/` and `http://localhost:3000/reset-password`. Keep the `{{ .ConfirmationURL }}` links in both the Magic Link and Reset Password email templates. The frontend uses Supabase's browser (implicit) email flow.

Set up [custom SMTP for Supabase Auth](https://supabase.com/docs/guides/auth/auth-smtp) before sending these emails to client accounts. This setting is separate from the application notification email relay. With test volunteer and organization accounts, verify **Sign in without a password (magic link)** opens the correct dashboard and **Forgot password?** lets users set a new password and sign in with it. Test an expired link and one that has already been used.

### 4. Add environment variables

Create `frontend/.env.local`:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Create `backend/.env`:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_KEY=YOUR_SUPABASE_ANON_KEY
```

Use the same development Supabase project for both files. Use the project's public anon key for this configuration. A service role or secret key must never be placed in frontend environment variables because those variables are exposed to the browser. See the [Supabase API key documentation](https://supabase.com/docs/guides/getting-started/api-keys).

Both environment files are excluded from Git. Restart the relevant server after changing its environment variables.

### 5. Install frontend dependencies

```bash
cd frontend
npm ci
cd ..
```

### 6. Set up the backend environment

Create a virtual environment and install the backend's runtime dependencies.

Windows PowerShell:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..
```

macOS or Linux:

```bash
cd backend
python3 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
cd ..
```

These commands use the virtual environment's Python directly, so activating it is optional. Dependencies are listed in the commands because a backend requirements file is not currently tracked in the repository.

## Running locally

Open two terminals in the repository root, one for each server.

### Terminal 1: Frontend

```bash
cd frontend
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To use port 3001 instead:

```bash
npm run dev -- --port 3001
```

### Terminal 2: Backend

Windows PowerShell:

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```

macOS or Linux:

```bash
cd backend
./.venv/bin/python -m uvicorn main:app --reload --port 8000
```

The backend runs at `http://localhost:8000`. Open [http://localhost:8000/docs](http://localhost:8000/docs) for interactive API documentation. The backend has no route at `/`, so use `/docs` to check that it is running.

Keep both terminals open while developing. Press `Ctrl+C` in either terminal to stop that server. The `--reload` option restarts the backend when its Python files change and is intended for development. See the [FastAPI server documentation](https://fastapi.tiangolo.com/deployment/manually/).

For hosted environments, configure `HSF_FRONTEND_ORIGINS` and follow the [deployment checks](docs/deployment-checks.md).

## Frontend commands

Run these commands from `frontend/`:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm start` | Serve the production build after running `npm run build` |
| `npm run lint` | Run the configured ESLint check |

## Common setup issues

- **Missing Supabase configuration:** Check that `backend/.env` contains `SUPABASE_URL` and `SUPABASE_KEY`, then restart the backend.
- **Missing Python package:** Run the backend dependency installation command with the same virtual environment Python used to start Uvicorn.
- **Database table, column, or storage errors:** Confirm that the development Supabase project has the base schema and the required setup scripts applied.
- **PowerShell blocks npm:** Use `npm.cmd` in place of `npm`, for example `npm.cmd run dev`.
- **Port 3000 is occupied:** Start the frontend on port 3001 and use that URL in the browser and your Supabase authentication redirect configuration.

## Client handoff source files

The [Google Doc](https://docs.google.com/document/d/1TeMQZ9ZKmMRR6eXrI6Ral0KacD80-sR5VdMtc0Y32K4/edit) combines these sections in this order. Its volunteer screenshots were captured from the local website. Check them again after hosting. The organization menu picture still needs an organization account screenshot.

1. [Quick start guide](docs/client-website-guide.md)
2. [Feature guide](docs/client-feature-guide.md)
3. [Admin and maintenance guide](docs/client-admin-guide.md)
4. [Troubleshooting and support guide](docs/client-support-guide.md)
5. [Technical overview](docs/client-technical-overview.md)
6. [Handoff checklist](docs/client-handoff-checklist.md)
