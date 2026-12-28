# HSF technical overview

This page is for HSF and the next developer. The [GitHub repository](https://github.com/JashKotadiya/HSF-Project) has the code and setup instructions.

## How the pieces fit together

![Illustration of people using the website, which connects to Supabase, FastAPI, and optional AI help](images/system-overview.png)

The website usually talks directly to Supabase for sign-in, projects, applications, messages, and file uploads. The Python backend also has project endpoints. Email and AI help use separate services. The live hosting provider has not been chosen.

Supabase Auth sends magic links and password reset links. It handles Google sign-in once enabled. The Gmail relay handles application notifications separately. See the [provider setup guide](provider-setup.md).

| Technology | What it does | Why it is here |
| --- | --- | --- |
| Next.js and React | Draw the website and its pages | Lets the team build an interactive browser experience. |
| FastAPI | Runs Python project endpoints | Keeps server-side project functions available. |
| Supabase | Holds accounts, records, and uploaded files | Provides the shared data and access rules. |
| Supabase Edge Functions and Gmail relay | Send application and decision email, once configured | Lets the site send notification email. |
| Google Gemini | Answers help questions that the built-in quick answers do not cover | Gives visitors another way to find website guidance. |

## Accounts and renewals to record before launch

| Service | Owner and backup | Cost or plan | Renewal or review date |
| --- | --- | --- | --- |
| Domain name and registrar | To decide | To confirm | To confirm |
| Frontend and backend hosting | To decide | To confirm | To confirm |
| Supabase project | To confirm | To confirm | To confirm |
| Gmail relay account | To confirm if used | To confirm | To confirm |
| Gemini account or API key | To confirm if used | To confirm | To confirm |
| GitHub repository | To confirm | To confirm | To confirm |

Record the actual account owner, billing contact, plan, and renewal date from each provider's dashboard. Do not put passwords or API keys in this document. The next developer should follow the [repository README](https://github.com/JashKotadiya/HSF-Project#readme) and [email setup guide](https://github.com/JashKotadiya/HSF-Project/blob/main/docs/email-setup.md) when deploying or changing services.
