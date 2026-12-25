# Deployment checks for #49

**Release status is pending.** HSF has not selected the website or API host.
Record the approved site origin, API origin, Supabase project reference, owner,
release commit and rollback contact here before deploying. Keep secrets in the
host's configuration. Never paste them into this file.

## Local evidence

Tested the backend and release script at b0241a3 with Python 3.14 and Node 24
on Windows. Used the local Next production build from the #166 browser checks
and temporary servers on 127.0.0.1. The HSF homepage, push worker response
and cache settings, allowed browser origin and anonymous rejection all passed.
All 22 backend tests passed with simulated HTTP, including authenticated reads,
expired credentials and blocked origins. The backend environment passed pip check.

The hosted message email endpoint returned 404 on a read-only check. The public
push key route returned 405. Verify the intended functions and their versions
before rollout. Neither observation verifies automatic delivery.

## Prepare a test release

1. Choose one candidate commit. Save the previous working build and confirm
   that the database backup can be restored. Check which migrations are already
   installed. Follow the [setup order](../README.md) on an isolated test project.
   The SQL files extend existing tables. Do not run every script blindly.
2. Set the frontend's NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
   explicitly before building. The site talks directly to Supabase. Check the
   compiled client uses the intended project. The source has development
   fallbacks, so a successful build alone is insufficient. Keep service role,
   relay, scheduler, private push and AI keys out of browser code and logs.
3. In frontend, run `npm ci`, `npm run build` and `npm start`. Use the HTTPS
   origin provided by the host. In Supabase Auth, check the site URL and allow
   the correct destinations for confirmation, magic links and /reset-password.
4. In backend, create a virtual environment and run
   `python -m pip install -r requirements.txt` and `python -m pip check`.
   Set SUPABASE_URL and SUPABASE_KEY to the same project and public key as
   the frontend. Set HSF_FRONTEND_ORIGINS to the exact HTTPS site origin, with
   commas between approved sites. Omission keeps local development defaults.
   Start `python -m uvicorn main:app --host 0.0.0.0 --port 8000`, replacing
   8000 with the host's assigned port. Expose it through the host's HTTPS endpoint.
5. From the repository root, set HSF_SITE_URL and HSF_API_URL to the two
   public origins and run `node scripts/check-release.mjs`. It performs GET
   and OPTIONS requests only. It fails on redirects, missing configuration
   and unexpected status or headers. Never send credentials to the script.

## Before calling it live

- Sign in with controlled accounts for both roles. Verify the API accepts a
  valid user token, honors ownership and rejects expired tokens. Confirm a
  private resume upload cannot be opened by an unrelated account.
- Submit an application and verify its saved status, history, conversation
  and access policies. Test sign-out and reset links on the actual host.
- Check [email triggers and relay](email-setup.md) and the [push worker](message-push.md).
  Verify deployed versions, secrets, schedules, consent and retry handling.
  Observe real delivery to one controlled inbox and one subscribed browser.
  Opt out and repeat. Avoid releasing a backlog to real recipients.
- Record the commit, environment, results and unresolved issues for #47 and #49.
  If a check fails, hold the release. Restore the previous compatible build,
  pause failed delivery jobs and review database changes with the owner
  before any rollback. Do not replay uncertain sends.
