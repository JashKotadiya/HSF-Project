# Counting consultations

**Proposal for #45.** Before launch, HSF needs to confirm the staff owner,
the source log, the reference format and what qualifies as completed.

A consultation is one advising session that took place. Count it once even
if several people attended. A booking, cancellation or unanswered message
does not count. A later project counts separately when it is completed.
Do not add the two numbers to estimate people served.

## Record a session

1. Assign the session one stable reference in the proposed HSF log, such as
   **HSF-42**. Use a positive number with up to 12 digits and no leading zeros.
   Never use personal details. Use a different number for each new session.
2. With reporting access, open **/impact** and expand **Record or correct a consultation**.
3. Enter the reference, select **Completed** or **Incomplete**, and save.
   Check the confirmation and the count. To correct a mistake, save the same
   reference again with the correct status. The latest status wins.

For example, HSF-42 was a 30 minute planning call. The volunteer later finished
the organization's website. The report shows one consultation and one project.
Entering HSF-42 again does not add a second consultation. Using a new reference
for the same call would count it twice, so check the log first.

## Setup and limits

Consultation reporting is off by default. Leave `NEXT_PUBLIC_CONSULTATION_REPORTING_ENABLED`
unset until HSF agrees on the counting rules and staff workflow. After installing
the database functions below, set it to `true` and rebuild the frontend to show
the form and total. Database permissions still determine who can use them.

Apply [project_outcomes.sql](../supabase/project_outcomes.sql) and then
[consultations.sql](../supabase/consultations.sql) in a test project. Use
the same server-managed reporting permission as the [project report](value-received-metric.md).
Only reporting staff can read the total or record changes through the functions.
The database keeps the reference, current status, last editor and update time.
The count covers all time. The update time is not the date the meeting took place.
No one has imported historical sessions. Compare against the approved source
before relying on the report.
