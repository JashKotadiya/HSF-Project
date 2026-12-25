# Tutorial and Help content

This is the reviewed guidance for the guided tour and the Help guide (issue #98). It describes the volunteer and organization workflows as they work in the current application, and every step names the page and control it refers to.

## Where this content lives

| What | Location |
| --- | --- |
| Full walkthroughs, rules and review checklist | This file, `docs/tutorial-content.md` |
| Short text shown in the guided tour and on the Help guide page | `frontend/src/lib/tutorial/steps.ts` |
| Guided tour | Tour & help button at the bottom left of every signed-in page |
| Plain text Help guide | `/help/tutorial` |
| Help assistant | `/help` |
| Quick answers to simple questions, given without the AI | `frontend/src/lib/help/quickAnswers.ts` |

The tour text in `steps.ts` is a short version of the walkthroughs below. When a workflow changes, update both. If the change is large enough that people who already finished or skipped the tour should see it again, increase `TOUR_VERSION` in `steps.ts`. Small wording fixes do not need a new version.

Writing rules for both places: plain language, short sentences, no em dashes, no emojis. Use the exact label a person sees on screen. The tour only points at controls and opens pages. It never applies, sends messages, approves, rejects or saves anything. `npm run test:tutorial` in `frontend/` checks the tour text against these rules.

## Two kinds of email address

The platform distinguishes your private login email from an optional contact email.

**Login email (private).** The address used to sign in. The platform uses it to send notifications, such as an application decision. It is never shown to the other side of an application. On the application form it appears as Account email, with the note that it is not shown to the organization.

**Contact email (optional).** An extra address a person can add under Contact Preferences and choose to share. Sharing is off by default and can only be turned on once a contact email is entered.

- On applications under review or approved, the organization can see a volunteer's shared email on Applicants, and the volunteer can see the organization's shared email on My Projects. A contact email is optional for both sides.
- A shared email can appear in application notifications. If an application is not selected, neither side can see the other's contact email on its application page.

## Volunteer walkthrough

### 1. Build your profile
Page: My Profile (`/volunteer/profile`).

1. Fill in Name and Bio.
2. Under Technical skills, type your skills separated by commas, for example "React, Python, data analysis".
3. Optionally upload a Resume (PDF, DOC or DOCX, up to 10 MB).
4. Choose Save profile. A notice reading "Unsaved changes" stays until you save.
5. Farther down, under Interests / Cause Areas, select the causes you care about and choose Save interests. This is a separate save from Save profile.

Screen description: a single form with Name and Bio at the top, the Contact Preferences section in the middle, then Technical skills, Resume and the Save profile button. The Interests / Cause Areas section is a separate block below the form with its own Save interests and Clear interests buttons.

### 2. Decide about contact sharing (optional)
Page: My Profile, Contact Preferences section.

1. Optionally enter a Contact Email. This is separate from your login email.
2. Tick "Share my contact email with organizations" only if you want organizations reviewing your applications to see it. It stays off unless you turn it on.
3. Choose Save profile.

You can skip this step entirely. Applying and messaging work without a contact email.

### 3. Find a project
Page: Browse Projects (`/projects`).

1. Search by title, organization or skill in the search box.
2. Narrow the results with the Interests / Cause Areas and Skills Needed filters.
3. Turn on Use my interests to filter by the interests saved on your profile. If you have none saved, the page links back to your profile to add them.

Only Active projects are shown to volunteers.

### 4. Apply
Page: a project page (`/projects/<id>`), then the application form.

1. Open a project card to read the project, the organization's mission and what is needed.
2. Choose Apply now.
3. Enter your Full name, answer the three questions (why you are interested, your relevant experience, your availability) and choose a resume file under Upload Resume (PDF, DOC or DOCX).
4. Choose Submit Application. Nothing is sent until you do.

If you already applied, the project page shows "Your application" with its status and a link to My Projects instead of Apply now.

### 5. Track your application and the decision
Page: My Projects (`/volunteer/projects`).

Applications are grouped into three sections:

| Section | Status badge | Meaning |
| --- | --- | --- |
| Applications under review | Under review | Waiting for the organization to decide. |
| Current projects | Approved | The organization approved you. |
| Not selected | Not selected | The organization decided not to move forward with your application. |

Each card shows Application progress. Choose Show timeline to see saved steps and any available dates, a link to the project page while it is still open, and Open conversation if one exists. Decision history, including reversals, needs the milestone service (issue #96).

When notification delivery is configured, the platform sends the decision to your login email. An approval email includes the organization's contact email only if the organization shares it.

### 6. Message the organization
Page: Messages (`/messages`).

1. Choose New message.
2. Pick the application you want to talk about. Only applications that are under review or approved are listed.
3. Write your message and send it.

You can message while an application is under review, so you do not need to wait for approval. Conversations for applications that were not selected stay readable but you cannot send new messages. Messages stay on the platform. Replying to a notification from your email client does not add a message to the conversation.

## Organization walkthrough

### 1. Describe your organization
Page: Settings (`/nonprofit/settings`).

1. Fill in Organization Name and Mission Statement (both required) and Organization Description. Volunteers see the mission on your project pages.
2. Choose Save Changes.

### 2. Decide about contact sharing (optional)
Page: Settings, Contact Preferences section.

1. Optionally enter a Contact Email. This is separate from your login email.
2. Tick "Share my contact email with applicants" only if you want volunteers with an application under review or approved to see it. It stays off unless you turn it on.
3. Choose Save Changes.

### 3. Create and publish a project
Page: My Projects (`/nonprofit/dashboard`), then the project editor.

1. Choose + Create Project.
2. Fill in the project details.
3. Set Status to Active to publish it now, or leave it as Draft to finish later.
4. Choose Save Project.

Project statuses:

| Status | Who can see it | Accepts applications |
| --- | --- | --- |
| Draft | Only your organization | No |
| Active | Volunteers on Browse Projects | Yes |
| Completed | Only your organization. Existing applicants keep their application and conversation, but the project page is no longer available to them. | No |

On each project card, the actions menu offers View Project, Edit Project, Set as Draft, Set as Active, Set as Completed and Delete Post.

### 4. Review applicants
Page: Applicants (`/nonprofit/dashboard/applicants`). The My Projects header shows Applicants with a count of new ones.

1. Filter the list by project, or use "Search by name or project...".
2. Select an applicant to see their answers, a Download Resume button, and their contact email if they chose to share it.

Screen description: a list of applicants on the left, each with a status badge and project name. The selected applicant's details are on the right: answers, contact email or "Contact email not shared", the decision buttons, and an Email applicant form.

### 5. Confirm a decision
Page: Applicants.

1. With an applicant selected, choose Approve or Reject.
2. Approve asks you to confirm before it is saved. Reject is saved straight away.
3. A message confirms the saved decision, for example "Decision saved for Jane Doe: Approved."

When notification delivery is configured, the platform emails the volunteer about either decision. An approval email includes your contact email if you share one.

### 6. Message a volunteer
Page: Messages (`/messages`), or the Applicants page.

1. On Messages, choose New message and pick the applicant. Applicants under review or approved are listed.
2. Write your message and send it.

You can message before you decide. Email applicant on the Applicants page sends a one-time email to the volunteer instead. If you share a contact email, the volunteer's replies go to that address.

## What each side can do before and after approval

| | Under review (pending) | Approved | Not selected |
| --- | --- | --- | --- |
| Volunteer sees status on My Projects | Yes | Yes, in Current projects | Yes |
| Volunteer and organization can send messages | Yes | Yes | No, read-only |
| Organization can read answers and download the resume | Yes | Yes | Yes |
| Each side sees the other's contact email on the application page | Only if shared | Only if shared | No |
| Platform sends a decision email when delivery is configured | No | Yes | Yes |

Approval moves the project to Current projects for the volunteer and triggers an approval email when notification delivery is configured. Both sides can talk while the application is under review.

## Optional and unavailable features

| Feature | State |
| --- | --- |
| Contact email and sharing | Optional, off by default for both roles. |
| Resume on profile | Optional. A resume file is required on each application form. |
| Interests | Optional. Needed only for Use my interests on Browse Projects. |
| Message notifications in the browser | Optional, per device. When push is configured, use Enable notifications on Messages and grant browser permission. Availability varies by browser. |
| Email for new platform messages | Not available yet (issue #65). Check Messages, or turn on browser notifications. |
| Replying to messages by email | Not supported. Reply on the platform. |
| Help assistant | On `/help`. Its answers are a guide, not a record of your account. |
| Guided tour | Optional. Skip it at any time and replay it from Tour & help. |

## Review checklist

Run through this when the application changes or before a client demo.

- [ ] Every page and label named above still exists with the same wording.
- [ ] The tour reaches each step for both roles with a fresh test account, and skips steps whose control is missing.
- [ ] The text in `steps.ts` still matches this file.
- [ ] Contact sharing is described as optional and separate from the login email.
- [ ] The pending, approved and not selected rules in the table above match `supabase/conversations.sql` and the email functions.
- [ ] Features marked unavailable are still unavailable, or have been moved into the walkthroughs.
- [ ] `npm run test:tutorial` passes.

Last reviewed against the code on December 3, 2026.
