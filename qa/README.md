# Release checks for #47, #140 and #151

**Local checks passed. Shared-site acceptance is pending.** Tested 14e27e8 on Windows with
Node 24.21, Chrome 159, Python 3.14 and the Next production build. The browser uses
fictional volunteer and nonprofit sessions with intercepted responses. It cannot verify
Supabase permissions, a real inbox, device delivery or saved data on a hosted site.

## Repeat the checks

Use a separate checkout with Chrome installed. Run these PowerShell commands from
the repository root. The build embeds the test URL. Never deploy this build.

```powershell
npm ci
npm --prefix frontend ci
npm --prefix qa ci
$env:NEXT_PUBLIC_SUPABASE_URL = 'https://hsf-qa.example.test'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY = 'qa-public-fixture'
npm --prefix frontend run build
npm --prefix qa test
npm run test:local
Push-Location frontend
node --test tests/*.test.mjs
Pop-Location
python -m unittest discover -s backend/tests
```

Use a Python environment with the backend dependencies. Close the shell and
rebuild with the intended environment before starting the regular site.

| Local check | Result |
| --- | --- |
| Five Chrome journeys, 375 by 740 pixels | Passed. Both roles open Messages first, switch drafts, close with Escape and recover focus. Full Help and Messages have separate launchers. A guest opens FAQ answers by keyboard. |
| Application updates in the same browser | Passed after fixing #165. Checked baseline, view, approval, rejection, reversal, links, closed project, missing decision date, failed reads, recovery, duplicate events, focus and dismissal across tabs and reload. |
| Frontend and function tests | 463 passed |
| Local database tests with PGlite | 96 passed |
| FastAPI with mocked HTTP | 20 passed |

## Shared-site run still needed

Record the release SHA, test site, browser, role aliases, time and result for each
row. Use a test project, controlled inboxes and invented data. Attach redacted
evidence and link distinct bugs. Keep failures and blocked checks open.

| Who | Action and expected result |
| --- | --- |
| Organization | Register, verify email, edit profile and media. Save a draft, publish, edit, then close it. Only published active projects should appear in discovery. |
| Volunteer | Register, verify email, edit profile and resume. Check private file access from another account. Try keyword search, filters and a meaning-based query without the exact words (#9). Open a result and apply once. Invalid and duplicate submissions should fail. |
| Two signed-in roles | With application_history.sql installed, view, approve, reverse and reject. Compare the saved decisions with each timeline and notification. Interrupt a save and verify it creates no milestone or success banner. Switch accounts, check for leaked history and repeat on a phone with a screen reader. |
| Participants and unrelated account | Verify only eligible users can see contact details, messages and uploads. Check unread counts, drafts, page loading and FAQ reading order. Complete the project and compare the impact report with known records. |
| Release tester | Verify signed-in API access and ownership checks. Confirm received, viewed, decision and message emails in controlled inboxes. Check failure and retry behavior. Confirm push on a subscribed device and no delivery after opting out. |

Record HSF acceptance and any agreed limitations separately. No client approval has been recorded here.
