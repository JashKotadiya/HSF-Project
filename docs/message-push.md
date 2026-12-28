# Message Web Push

New messages queue a generic notification for each opted-in device of the other conversation participant. PostgreSQL derives the recipient from the saved message, application, and project. The scheduler cannot specify a recipient or insert an event. The message stays saved if push delivery fails.

## Browser integration for #102

Sign in as a volunteer or organization, open **Messages**, and expand **Message notifications**. Choose **Enable notifications** to opt in or **Turn off on this device** to unsubscribe. If the worker is unavailable, messaging still works and the panel offers a configuration check.

The volunteer or organization opts in before the browser requests permission. Use the public VAPID key as the browser subscription's `applicationServerKey`. These RPCs use the signed-in account and do not take an account ID.

| RPC | Arguments | Result |
| --- | --- | --- |
| `register_message_push_subscription` | `p_endpoint`, `p_p256dh`, `p_auth` from the browser subscription | Device subscription UUID |
| `get_my_message_push_subscription` | `p_endpoint` | Device subscription UUID or null |
| `revoke_message_push_subscription` | `p_subscription_id` | Whether the caller's subscription was removed |

Registration can be repeated for the same endpoint by its owner. To stop sharing a device, revoke the registration while the old session is available and unsubscribe the browser. On account change or registration conflict, unsubscribe the old browser subscription, then obtain a fresh endpoint on the new account's next opt-in. An endpoint registered to one account cannot be reassigned by another account. Each account can register up to ten devices.

The service worker receives encrypted JSON with `title`, `body`, `url`, and `tag`. The URL is an app-relative `/messages?application=<id>` route. Display the generic text and use the provided tag to replace duplicate notifications. Resolve the path against the app origin and use the existing messaging authorization when the user opens it. Issue #102 owns permission, service worker, click handling, and return after sign-in.

## Setup and verification

1. Apply `supabase/message_push.sql` after `supabase/organization_approval.sql` and `supabase/conversations.sql`. Reapply it to existing installations to check that an organization still has access when its alerts are claimed.
2. Reuse the existing VAPID pair for an existing deployment. For a new deployment, generate it once with `npx web-push@4.0.0 generate-vapid-keys`. Set `MESSAGE_PUSH_VAPID_PUBLIC_KEY`, `MESSAGE_PUSH_VAPID_PRIVATE_KEY`, and `MESSAGE_PUSH_VAPID_SUBJECT` in Edge Function secrets. Use a real `mailto:` contact or public HTTPS URL for the subject. Set a separate random `MESSAGE_PUSH_WORKER_SECRET` of at least 32 bytes.
3. Deploy `send-message-push`. The checked-in config disables gateway JWT verification for this scheduler endpoint. The function verifies the shared secret itself before it accesses the queue. The browser uses `GET /functions/v1/send-message-push/public-key` to read only the public key. A 405 means the previous worker may still be deployed. A 503 means the worker configuration needs attention. For an older worker, set `NEXT_PUBLIC_MESSAGE_PUSH_VAPID_PUBLIC_KEY` to the same public key before building the frontend. Never put the private key or worker secret in the browser.
4. Use Supabase Cron or a trusted scheduler to POST to `/functions/v1/send-message-push` every minute with `x-push-worker-secret`. Store the scheduler copy in Vault or the scheduler's secret store. An empty request body is sufficient. Monitor failed invocations and terminal delivery states.
5. For local tests, use `npm run test:local`, `npm --prefix frontend run test:functions` and `npm --prefix frontend run test:messaging`. Run `deno test --no-lock --node-modules-dir=none --allow-env --allow-read=supabase/functions supabase/tests/message-push-worker.test.mjs` from the repository root to check worker startup, public key discovery and encrypted request creation with a simulated destination. To serve the function locally, use `supabase functions serve send-message-push --env-file <local-secrets-file>`. Use HTTPS for browser push except on trusted localhost. Real devices use their browser's push service, including when the Edge Function is local.

The function supports FCM, Mozilla Autopush, Apple Web Push, and Windows notification endpoints. It does not follow redirects. Each run claims up to 12 jobs, with a five-minute lease. Network failures, throttling, and transient provider errors retry with backoff. A 404 or 410 removes the expired registration and its queued deliveries. Dispatch is limited to six attempts and messages less than 24 hours old. An attempt accepted by the provider before the worker can record success can be retried. The stable push topic and service-worker tag coalesce duplicates where supported.

If delivery history grows, schedule a maintenance job to remove `message_push_deliveries` rows for messages older than the retention period. Keep that period longer than the 24-hour retry window. Subscription revocation and message deletion also remove related delivery rows.

[Supabase Cron setup](https://supabase.com/docs/guides/cron/quickstart) · [Web Push library](https://github.com/web-push-libs/web-push)
