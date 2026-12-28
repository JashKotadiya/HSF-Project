"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import PageHeader from "@/components/layout/PageHeader";
import { getOrganizationRegistration, organizationStatusLabel, saveOrganizationRegistration } from "@/lib/organizationApproval";

const fields = [
  { name: "organization_name", label: "Organization name", maxLength: 150 },
  { name: "public_reference", label: "Official website or public directory listing", maxLength: 500 },
  { name: "description", label: "Who do you serve and how will volunteers help?", maxLength: 1500 },
  { name: "organizer_name", label: "Your full name", maxLength: 150 },
] as const;
const inputClass = "mt-1 w-full rounded-lg border border-[#AEC0CF] bg-white px-3 py-2";

export default function OrganizationRegistrationPage() {
  const { user } = useAuth();
  const [registration, setRegistration] = useState<Awaited<ReturnType<typeof getOrganizationRegistration>>>();
  const [attempt, setAttempt] = useState(0);
  const [readFailed, setReadFailed] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getOrganizationRegistration().then((result) => {
      if (!cancelled) setRegistration(result);
    }, () => {
      if (!cancelled) setReadFailed(true);
    });
    return () => { cancelled = true; };
  }, [attempt, user?.id]);

  function reload() {
    setReadFailed(false);
    setAttempt(attempt + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !registration || !user?.email) return;
    const form = new FormData(event.currentTarget);
    inFlight.current = true;
    setSaving(true);
    setFeedback("");
    setSaveFailed(false);
    try {
      await saveOrganizationRegistration({
        organization_name: String(form.get("organization_name")),
        public_reference: String(form.get("public_reference")),
        description: String(form.get("description")),
        organizer_name: String(form.get("organizer_name")),
        work_email: user.email,
      }, registration.request?.revision ?? null);
      setFeedback("Your registration was saved.");
      reload();
    } catch {
      setSaveFailed(true);
      setFeedback("We couldn’t save your registration. Try again, or refresh the status if it changed.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const request = registration?.request;
  const canEdit = registration?.enabled && (!registration.can_manage || (request && request.status !== "approved"));

  return <main>
    <PageHeader title="Organization registration" subtitle="Submit your organization for review by Human Service Forum." />
    <div className="hsf-shell py-8">
      <section className="hsf-card max-w-2xl space-y-4 p-6" aria-label="Registration status and details">
        {readFailed && <>
          <p role="alert">We couldn&apos;t load your registration status.</p>
          <button className="application-action application-action-secondary" onClick={reload}>Refresh status</button>
        </>}
        {!registration && !readFailed && <p role="status">Loading registration…</p>}
        {registration && <>
          {!registration.enabled && <p>Organization registration is currently unavailable.</p>}
          {registration.enabled && (request || registration.can_manage) && <>
            <h2 className="text-xl font-semibold">{request ? organizationStatusLabel[request.status] : "Organization access active"}</h2>
            {request?.decision_message && <p className="whitespace-pre-wrap">{request.decision_message}</p>}
            {request?.status === "declined" && request.needs_review && <p>Your correction is waiting for review.</p>}
          </>}
          {registration.can_manage && <Link className="hsf-link inline-block" href="/nonprofit/dashboard">Go to My Projects</Link>}
          {registration.enabled && !registration.can_manage && <p>
            You can sign in and check your request while HSF reviews it. Approval is required to publish projects and manage applicants.
            {" "}<a className="hsf-link" href="https://www.humanserviceforum.org/contact-us/">Contact HSF about your request</a>.
          </p>}
          {canEdit && (user?.email_confirmed_at ? <form key={request?.revision ?? 0} className="space-y-4" onSubmit={submit}>
            <p>HSF checks your public listing, your connection to the organization and the work volunteers will do. Use a work email and leave out private client information.</p>
            <fieldset disabled={saving} className="space-y-4">
              {fields.map(({ name, label, maxLength }) => <label key={name} className="block text-sm font-semibold">
                {label}
                {name === "description"
                  ? <textarea className={inputClass} name={name} maxLength={maxLength} required rows={4} defaultValue={request?.[name]} />
                  : <input className={inputClass} name={name} maxLength={maxLength} required defaultValue={request?.[name]} />}
              </label>)}
              <label className="block text-sm font-semibold">Verified work email
                <input type="email" className={inputClass} readOnly value={user.email ?? ""} />
              </label>
              <button className="application-action application-action-primary" type="submit">
                {saving ? "Saving…" : request?.status === "declined" ? "Submit correction" : request ? "Save changes" : "Submit for review"}
              </button>
            </fieldset>
          </form> : <p>Verify the work email you used to sign up, then sign in again to submit your request.</p>)}
          {feedback && <p role={saveFailed ? "alert" : "status"}>{feedback}</p>}
          {saveFailed && !readFailed && <button className="application-action application-action-secondary" onClick={reload}>Refresh status</button>}
        </>}
      </section>
    </div>
  </main>;
}
