# Email notifications setup (Gmail relay, no domain needed)

The platform emails people when:

| When | Who gets it | Function |
|---|---|---|
| A volunteer applies to a project | The project owner | `send-match-emails` |
| The owner accepts an application | The applicant | `send-match-emails` |
| The owner rejects an application | The applicant | `send-status-email` |
| The owner uses "Email applicant" | The applicant | `send-custom-email` |
| A volunteer applies ("We received your application") | The applicant | `send-status-email` |
| The owner first opens an application ("Your application was viewed") | The applicant | `send-status-email` |
| The owner accepts an application ("Match confirmed" copy) | The project owner | `send-match-emails` |

The last three can be turned off with `DISABLED_EMAILS` (see the settings reference) if the daily limit becomes a problem. The first four are always sent.

Platform messages and organization decisions can also send email through the [scheduled worker](#scheduled-message-and-organization-emails). Those deliveries use the same provider quota.

Sending email "from" a domain of your own (such as `notifications@hsf.org`) requires owning that domain and adding DNS records to prove you may send from it. HSF has no domain, so emails go out through a **Gmail account** instead: a small Google Apps Script web app (the *relay*, `supabase/gmail-relay/Code.gs`) runs under that account and sends each email the Edge Functions ask it to. Google handles the sender verification, so this is free and needs no DNS.

```
applications table ──webhook──▶ Edge Function ──HTTPS + secret──▶ Apps Script relay ──▶ Gmail ──▶ recipient
```

Things to know about the Gmail account:

- Emails come **from that account's address**, with the sender name `HSF` (changeable with `FROM_NAME`).
- **Replies, bounces and out-of-office replies arrive in its inbox**, except when someone has shared a contact email, which then becomes the reply-to address.
- Every email shows up in its **Sent** folder.
- A regular Gmail account can email **100 recipients per day** through Apps Script ([Google's quotas](https://developers.google.com/apps-script/guides/services/quotas)). That allowance is shared with anything else the account automates. An application that is accepted or rejected uses about 4 to 5 emails (new applicant, received, viewed, the decision, and the owner's match confirmation), so that is roughly 20 to 25 applications a day. Turning off the three optional emails with `DISABLED_EMAILS` brings it to about 2 emails per application.
- No code names the account. Switching accounts means deploying the relay under the new account and updating two Supabase secrets.

---

## Part 1: Create the Gmail account and deploy the relay

Do this now with a test account. At handoff, the client repeats these same steps under the account they choose (see Part 4).

### 1.1 Create the Google account

1. Go to <https://accounts.google.com/signup> and create an account. Choose **For my personal use** if asked. Google may ask for a phone number to verify it.
2. Use a dedicated account (for example `hsf.notifications.test@gmail.com` for testing). A shared team member's personal Gmail would send from their name and fill their inbox.
3. Turn on 2-Step Verification (<https://myaccount.google.com/security>) so the account cannot be easily taken over.
4. Store the login somewhere the team (and later the client) can access, such as a shared password manager.

### 1.2 Create the Apps Script project

1. Signed in as that account, go to <https://script.google.com> and click **New project**.
2. Click **Untitled project** at the top and rename it `HSF email relay`.
3. In the editor, select everything in `Code.gs`, delete it, and paste in the full contents of [`supabase/gmail-relay/Code.gs`](../supabase/gmail-relay/Code.gs).
4. Click **Save** (the disk icon, or Ctrl/Cmd+S).

### 1.3 Create the secret

1. In the toolbar, open the function dropdown (it may say `doPost`) and choose **`setup`**. Click **Run**.
2. Google asks for permission:
   1. Click **Review permissions** and choose the account.
   2. You will see **"Google hasn't verified this app"**. This is normal for a script you wrote yourself. Click **Advanced**, then **Go to HSF email relay (unsafe)**.
   3. The only permission requested is **Send email as you**. Click **Allow**.
3. The **Execution log** at the bottom shows:
   - `Relay secret (give this to the developers privately): <64 characters>`
   - `Emails this account can still send today: 100`

   Copy the secret. It is stored in the script's settings (**Project Settings → Script Properties → `RELAY_SECRET`**), so you can always come back to it. Running `setup` again shows the same one.

### 1.4 Deploy it as a web app

1. Click **Deploy → New deployment**.
2. Click the gear next to **Select type** and choose **Web app**.
3. Fill in:
   - **Description:** `HSF email relay`
   - **Execute as:** **Me** (the account's address)
   - **Who has access:** **Anyone**. This is required: the Edge Functions cannot sign in to Google. The secret is what stops anyone else from sending.
4. Click **Deploy**, then copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec`.
5. Open that URL in a private browser window. You should see:
   `{"ok":false,"error":"HSF email relay is running; send a POST request"}`

**The URL and the secret together allow sending email as this account.** Share them only privately (password manager or direct message), never in GitHub, issues or group chats.

---

## Part 2: Test the relay (no Supabase changes)

From the repository root, with Node 18 or newer:

```bash
node supabase/gmail-relay/send-test-email.mjs your.own.address@example.com
```

It asks for the URL and the secret (or reads `GMAIL_RELAY_URL` and `GMAIL_RELAY_SECRET`), then checks three things:

```
PASS  the relay is reachable
PASS  a wrong secret is refused
PASS  test email sent to your.own.address@example.com
      This account can send 99 more emails today.
```

Check the recipient's inbox **and spam folder**. If the test email lands in spam, open it and mark it **Not spam**; Gmail learns from that.

---

## Part 3: Connect Supabase (when the team decides to deploy)

Nothing here has been done yet. The commands use the [Supabase CLI](https://supabase.com/docs/guides/cli) logged in with an account that is a member of the project (`supabase login`). The project ref is `cscgqbfuudafhkgauteq`.

Resend remains the default provider until `EMAIL_PROVIDER` is set to `gmail`. The updated automatic email functions use the new delivery tracking with either provider.

### 3.1 Update the delivery-tracking table

Pause the two automatic notification webhooks and let any in-flight invocations finish before upgrading. Run [`supabase/email_deliveries.sql`](../supabase/email_deliveries.sql) in the Supabase SQL Editor. It adds status email tracking and the pre-send dispatch marker, and marks outstanding claims from older versions for review. Resume those webhooks after both updated automatic functions in step 3.4 are deployed.

### 3.2 Check the webhooks

Each function is triggered by a database webhook on `public.applications` (**Database → Webhooks**). Both need **Insert** and **Update** events and an HTTP header `x-webhook-secret` whose value is the same as the `MATCH_WEBHOOK_SECRET` function secret (or `STATUS_WEBHOOK_SECRET`, if set, for the status webhook).

To check without exposing the secret, run this in the SQL Editor:

```sql
select tgname as trigger,
       pg_get_triggerdef(oid) ~ 'send-match-emails'  as calls_match_fn,
       pg_get_triggerdef(oid) ~ 'send-status-email'  as calls_status_fn,
       pg_get_triggerdef(oid) ~ 'x-webhook-secret'   as sends_secret_header
from pg_trigger
where tgrelid = 'public.applications'::regclass and not tgisinternal;
```

**If the status webhook does not send the header, add it before 3.4.** The updated `send-status-email` refuses requests without it; the version deployed today does not check (issue #37).

### 3.3 Add the relay secrets

Put the values in a temporary file, so the secret does not end up in your shell history:

```bash
cat > /tmp/relay.env <<'EOF'
GMAIL_RELAY_URL=https://script.google.com/macros/s/AKfy.../exec
GMAIL_RELAY_SECRET=paste-the-secret-here
EOF
supabase secrets set --remote=cscgqbfuudafhkgauteq --env-file /tmp/relay.env
rm /tmp/relay.env
```

### 3.4 Deploy the functions

From the repository root (so `supabase/config.toml` and the shared `_shared/` code are included). `--use-api` bundles on Supabase's servers, so Docker is not needed:

```bash
supabase functions deploy send-match-emails send-status-email send-custom-email --use-api --remote=cscgqbfuudafhkgauteq
```

This also replaces the outdated `send-status-email` that is deployed today (issue #37).

### 3.5 Switch to Gmail, still in test mode

Confirm the web app is running the latest `Code.gs`. The updated relay identifies failures that occur before it calls Gmail, such as exhausted quota, so those notifications stay eligible for retry.

`TEST_EMAIL_OVERRIDE` is currently set, so every email goes to one test address with a note saying who it was meant for. Keep it while testing:

```bash
supabase secrets set --remote=cscgqbfuudafhkgauteq EMAIL_PROVIDER=gmail
```

Then, with a test volunteer account and a test nonprofit account on the site:

1. Apply to a project. **Expect:** "New applicant for …" (meant for the owner) and "We received your application" (meant for the applicant).
2. As the owner, open that application on the Applicants page. **Expect:** "Your application was viewed" (meant for the applicant).
3. Accept that application. **Expect:** "You're matched: …" (meant for the applicant) and "Match confirmed: …" (meant for the owner).
4. Apply again with another test volunteer and reject it. **Expect:** "An update on your application" (meant for the applicant), plus the received and viewed emails for that application.
5. Use **Email applicant** on an application. **Expect:** your message (meant for the applicant).

All of them arrive at the `TEST_EMAIL_OVERRIDE` address, sent from the relay's Gmail account. If one is missing, see Troubleshooting.

### 3.6 Go live

```bash
supabase secrets unset --remote=cscgqbfuudafhkgauteq TEST_EMAIL_OVERRIDE
```

From now on, emails go to the real owners and applicants. To undo, set `TEST_EMAIL_OVERRIDE` again, or set `EMAIL_PROVIDER=resend`.

---

## Part 4: Hand off to the client's Gmail account

1. **Client:** follows Part 1 signed in to the account they want to send from, then sends the developers the web app URL and the secret privately.
2. **Developer:** runs Part 2 with those values, then updates the two secrets (3.3). No code change or redeploy is needed.
3. Send one real test (3.5 step 1) to confirm.
4. Retire the team's test relay. Signed in as the test account, open the Apps Script project and choose **Deploy → Manage deployments → Archive**. Its URL stops working.

---

## Scheduled message and organization emails

1. Install the updated organization approval and conversation scripts, then run `supabase/notification_email_jobs.sql`. The queue is derived from saved messages and review decisions. It begins with events saved after installation.
2. Set `HSF_NOTIFICATION_SITE_URL` to the hosted frontend HTTPS origin and store a unique `NOTIFICATION_EMAIL_WORKER_SECRET` of at least 32 bytes as a Supabase function secret. Configure the email provider above. For a local rehearsal use `http://localhost:3000` and set `TEST_EMAIL_OVERRIDE` to a controlled inbox. Local links are rejected without an override. The override affects all email functions, so use a dedicated test environment with fictional accounts.
3. Deploy `send-notification-emails`. Configure Supabase Cron or a trusted scheduler to POST to `/functions/v1/send-notification-emails` once a minute with the `x-notification-email-worker-secret` header. Keep the header value in Vault or the scheduler's secret store. The function uses its own secret check and accepts an empty body.
4. Test with separate controlled accounts. Send a conversation message in each direction and check that the email reaches the other participant's private account address. Open the email link signed out, then confirm login returns to the exact conversation. Record an organization decision and check that its email opens the registration. Replies belong in the platform.

For magic-link sign-in, verify that Supabase Auth allows the site's login URL with the `next` query parameter. Open the link from a signed-out browser and check the exact conversation loads. An organization without access to its messages cannot receive a message email while waiting for approval. Decision emails still go to the organizer.

Monitor `notification_email_jobs` and worker invocations. A 503 before claiming work means the site URL or sender configuration needs attention. A successful invocation reports sent, skipped, retry and uncertain counts. Confirmed failures have up to six attempts, with delays increasing by five minutes per attempt. Jobs older than 48 hours are no longer sent. An uncertain provider result or a worker interruption after dispatch starts requires checking the provider's delivery history. Reset a dispatch marker only after the provider confirms the email was never sent. Message and decision records remain saved independently of email delivery.

## Settings reference

All are Supabase **Edge Function secrets** (`supabase secrets set NAME=value`).

| Secret | Default | Purpose |
|---|---|---|
| `EMAIL_PROVIDER` | `resend` | `gmail` sends through the relay. `resend` needs a verified domain to reach anyone except the Resend account owner. |
| `GMAIL_RELAY_URL` | none | The relay's web app URL (ends in `/exec`). |
| `GMAIL_RELAY_SECRET` | none | The secret `setup()` created. |
| `FROM_NAME` | `HSF` | Sender name shown with the Gmail address. |
| `TEST_EMAIL_OVERRIDE` | none | When set, every email goes to this one address instead. |
| `DISABLED_EMAILS` | none (all on) | Comma-separated emails to turn off: `received` ("We received your application"), `viewed` ("Your application was viewed"), `match_confirmation` (the owner's copy after accepting). Each one left on uses daily quota. The essential emails cannot be turned off. |
| `RESEND_API_KEY`, `FROM_EMAIL` | | Only used with `EMAIL_PROVIDER=resend`. |
| `MATCH_WEBHOOK_SECRET`, `STATUS_WEBHOOK_SECRET` | | Prove a request came from the database webhooks (3.2). |

## Changing the relay code later

Editing `Code.gs` in the Apps Script editor does **not** change the live web app until you publish a new version. Choose **Deploy → Manage deployments**, click the pencil on the existing deployment, set **Version** to **New version**, then **Deploy**. Editing the existing deployment keeps the same URL. **Deploy → New deployment** would create a new URL, which then has to go into `GMAIL_RELAY_URL`.

## Troubleshooting

### Review uncertain automatic deliveries

An email can reach the provider even if the function loses the response or the database write fails. Such rows have a `dispatch_started_at` and no `sent_at`. The worker deliberately skips them on replay. Check older rows with this state against the provider or relay logs. Record confirmed deliveries, and release a claim for replay only after confirming the provider did not accept the email. The same review applies to unfinished claims carried over from the older tracking table.

Look at **Supabase → Edge Functions → (function) → Logs**. Errors from the relay begin with `Gmail relay`.

| Symptom | Cause and fix |
|---|---|
| `Gmail relay 200: the reply was not JSON…` | The web app is not shared with **Anyone**, or the URL is not the `/exec` deployment URL. Fix the deployment (1.4) and run Part 2. |
| `Gmail relay 200: unauthorized` | `GMAIL_RELAY_SECRET` does not match the relay. Run `setup` in the editor to see the current secret and update the Supabase secret. |
| `Gmail relay 200: not configured: run setup()` | `setup` was never run under this account (1.3). |
| `Gmail relay 200: daily email limit reached` | The account used its daily allowance. Sending resumes about 24 hours after the first send of the day. The email that failed is not retried automatically. |
| `EMAIL_PROVIDER is gmail, but GMAIL_RELAY_URL or GMAIL_RELAY_SECRET is not set` | Add the secrets (3.3). |
| Rejection emails fail after deploying | `email_deliveries.sql` was not re-run (3.1), or the status webhook does not send `x-webhook-secret` (3.2). The function log says which (`email_deliveries_kind_check`, or the request was rejected with 401). |
| Emails land in spam | Mark them **Not spam**. Keep the account for these notifications only; sudden bursts of identical emails look like spam to Gmail. |
| Someone else may have the secret | Run `rotateSecret` in the Apps Script editor, then update `GMAIL_RELAY_SECRET` (3.3). The old secret stops working immediately. |
