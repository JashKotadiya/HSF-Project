# Google sign-in for HSF

You can test on localhost using the existing HSF Supabase project. Enabling a provider affects every site sharing that project. Use a separate development project if the change should only affect testers.

## 1. Prepare Supabase

Check that the project reference is `cscgqbfuudafhkgauteq`. For a different project, use the callback shown in its dashboard.

| Where to enter it | What to enter |
| --- | --- |
| [Supabase URL Configuration](https://supabase.com/dashboard/project/cscgqbfuudafhkgauteq/auth/url-configuration) under Redirect URLs | `http://localhost:3000/auth/provider` |
| Google under Authorized JavaScript origins | `http://localhost:3000` |
| Google under Authorized redirect URIs | `https://cscgqbfuudafhkgauteq.supabase.co/auth/v1/callback` |

Keep the existing email and password reset URLs. Before enabling Google, have the database owner apply the current [profile setup SQL](../supabase/profiles_signup.sql) in the [SQL editor](https://supabase.com/dashboard/project/cscgqbfuudafhkgauteq/sql/new). It lets a new user pick their role once and keeps an existing user's role. Check that new signups are allowed. If the old preview hook `hsf_require_existing_provider_account` is still active, remove that hook before testing new accounts.

## 2. Register the Google web app

Open [Google Auth Platform](https://console.cloud.google.com/auth/clients) in the project chosen for HSF. Set the app name and support email. For testing with outside accounts, choose External and add the testers under Audience. Include only the basic OpenID, email and profile scopes. Create a **Web application** client using the two Google entries above. [Google setup instructions](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

Microsoft sign-in is on hold. You only need Google for this setup.

## 3. Connect and test Google

1. Open [Supabase Sign In / Providers](https://supabase.com/dashboard/project/cscgqbfuudafhkgauteq/auth/providers). Choose **Google** and enter the client ID and secret directly there. Keep secrets out of chat, Git and the frontend.
2. Enable and save the provider. Reload [HSF](http://localhost:3000/). Both sign-in and sign-up check Google availability automatically. If a button stays disabled, check the Supabase project and provider settings and any explicit `false` override in the frontend environment.
3. Test with separate volunteer and organization emails. Verify new users get the selected role and returning users keep their original role. Where organization review is active, a new organization must still register and wait for approval. Cancel a sign-in and verify you can retry. Check password and magic link sign-in too.
4. Before launch, add the hosted HTTPS origin to Google and its exact `/auth/provider` address to Supabase. Confirm the production site URL, audience and account ownership. Remove unused local test URLs from production.
