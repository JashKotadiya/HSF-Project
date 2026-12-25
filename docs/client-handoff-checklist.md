# HSF handoff checklist

Complete this with HSF and the hosting owner before the public launch. The boxes are open until someone checks them with evidence.

## People and accounts

- [ ] Write down the live website URL, domain owner, hosting owner, Supabase owner, and billing contact.
- [ ] Name a primary support contact and a backup. Agree on how to reach them and the response window.
- [ ] Give HSF access to the GitHub repository and the service accounts it will own.
- [ ] Store passwords, recovery codes, and API keys in an approved password manager. Record who can access each item. Do not place secrets in these guides or in GitHub.
- [ ] Decide who can grant or remove HSF Impact access and who can help people who lose access to their account email.

## Data and recovery

- [ ] Confirm the Supabase backup method, frequency, retention period, owner, and restore steps from the chosen plan.
- [ ] Test one restore in a safe environment and record the date and result.
- [ ] Decide how long to keep applications, resumes, messages, and deleted account records.
- [ ] Record how HSF can request a data export and who approves it.

## Changes and launch check

- [ ] Record the hosting URL, required environment settings, and the person who can deploy changes.
- [ ] Document the deployment sequence for database scripts, email functions, backend, and frontend. Test it in a nonproduction environment first.
- [ ] Test sign-up, sign-in, project creation, applying, decisions, messages, outcome reporting, and HSF Impact with separate test accounts on the hosted site.
- [ ] Configure Supabase Auth email and verify magic links and password reset on the hosted site with both account types.
- [ ] Follow the [Google setup guide](provider-setup.md). Check new accounts and returning users for both account types.
- [ ] At handoff, create the Google registration under HSF ownership. Confirm an HSF administrator can manage it.
- [ ] Send test application and decision emails. Confirm who monitors failed delivery.
- [ ] Check these guides and screenshots against the hosted screens. Replace any picture that no longer matches the website.

## Open decisions and known limits

- [ ] Choose the hosting provider, domain, account owners, costs, and renewals.
- [ ] Agree with HSF on the official meaning of the HSF Impact measure. It currently counts completed projects with a self-reported useful Yes answer.
- [ ] Decide whether HSF needs a staff screen for account management, content editing, and exports. Those screens do not currently exist.
- [ ] Decide whether message email alerts, browser alerts, and other planned improvements are needed for launch. The current Messages page must be checked for replies.
- [ ] Review the open [GitHub issues](https://github.com/JashKotadiya/HSF-Project/issues) for remaining testing and planned work. Assign an owner and launch decision to each relevant issue.

**Handoff completed by:** [names and roles]  **Date:** [date]  **Next review:** [date]
