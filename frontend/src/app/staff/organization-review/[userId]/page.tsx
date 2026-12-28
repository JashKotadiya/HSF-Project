"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import PageHeader from "@/components/layout/PageHeader";
import OrganizationReviewCriteria from "@/components/OrganizationReviewCriteria";
import { loginPathFor } from "@/lib/returnPath";
import { decideOrganizationRequest, getOrganizationRequest, organizationStatusLabel, type OrganizationReview } from "@/lib/organizationApproval";

const queuePath = "/staff/organization-review";
const inputClass = "mt-1 w-full rounded-lg border border-[#AEC0CF] bg-white px-3 py-2";

export default function OrganizationReviewDetail() {
  const { userId } = useParams<{ userId: string }>();
  const { loading, user } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; request?: OrganizationReview; error?: string }>();
  const [decision, setDecision] = useState<"approved" | "declined">("approved");
  const [feedback, setFeedback] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const key = `${user?.id}:${userId}:${attempt}`;
  const current = result?.key === key ? result : undefined;
  const request = current?.request;

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    getOrganizationRequest(userId).then((request) => {
      if (!cancelled) setResult(request ? { key, request } : { key, error: "Request not found." });
    }, (error) => {
      if (!cancelled) setResult({
        key, error: error?.code === "42501" ? "You don’t have permission to open this request." : "We couldn’t load this request.",
      });
    });
    return () => { cancelled = true; };
  }, [key, user?.id, userId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request || inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const message = String(form.get("message")).trim();
    if (decision === "declined" && !message) {
      setSaveFailed(true);
      setFeedback("Enter a reason the organizer can see.");
      return;
    }
    if (!window.confirm(`${decision === "approved" ? "Approve" : "Decline"} the request from ${request.organization_name}?`)) return;
    inFlight.current = true;
    setSaving(true);
    setFeedback("");
    setSaveFailed(false);
    try {
      await decideOrganizationRequest(request, decision, message, String(form.get("notes")));
      setFeedback(`Decision saved. Registration ${decision}.`);
      setAttempt(attempt + 1);
    } catch {
      setSaveFailed(true);
      setFeedback("We couldn’t save this decision. Try again, or refresh the request if another reviewer changed it.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <main>
    <PageHeader title={request?.organization_name ?? "Review organization request"} backHref={queuePath} backLabel="Review queue" />
    <div className="hsf-shell max-w-4xl space-y-5 py-8">
      {!loading && !user && <Link className="hsf-link" href={loginPathFor(`${queuePath}/${userId}`)}>Sign in to review this request</Link>}
      {(loading || (user && !current)) && <p role="status">Loading request…</p>}
      {current?.error && <p role="alert">{current.error}</p>}
      {feedback && <p role={saveFailed ? "alert" : "status"}>{feedback}</p>}
      {(current?.error || saveFailed) && <button className="application-action application-action-secondary" onClick={() => setAttempt(attempt + 1)}>Refresh request</button>}
      {request && <>
        <section className="hsf-card space-y-3 p-5" aria-label="Organization details">
          <h2 className="text-lg font-semibold">{organizationStatusLabel[request.status]}{request.status === "declined" && request.needs_review ? " · Correction pending" : ""}</h2>
          <dl className="grid gap-3 break-words">
            <div><dt className="font-semibold">Submitted</dt><dd>{new Date(request.submitted_at).toLocaleString()}</dd></div>
            <div><dt className="font-semibold">Public reference</dt><dd>{request.public_reference}</dd></div>
            <div><dt className="font-semibold">Description</dt><dd className="whitespace-pre-wrap">{request.description}</dd></div>
            <div><dt className="font-semibold">Organizer</dt><dd>{request.organizer_name} · {request.work_email}</dd></div>
          </dl>
        </section>
        {request.needs_review && <OrganizationReviewCriteria />}
        {request.needs_review && request.user_id === user?.id && <p>Another staff member must review your registration.</p>}
        {request.needs_review && request.user_id !== user?.id && <section className="hsf-card p-5">
          <h2 className="mb-3 text-lg font-semibold">Record a decision</h2>
          <form onSubmit={submit}>
            <fieldset disabled={saving} className="space-y-4">
              <label className="block text-sm font-semibold">Decision
                <select className={inputClass} value={decision} onChange={(event) => setDecision(event.target.value as typeof decision)}>
                  <option value="approved">Approve</option><option value="declined">Decline</option>
                </select>
              </label>
              <label className="block text-sm font-semibold">
                {decision === "declined" ? "Reason shown to the organizer (required)" : "Message to the organizer (optional)"}
                <textarea name="message" className={inputClass} rows={3} maxLength={1500} required={decision === "declined"} />
              </label>
              <label className="block text-sm font-semibold">Internal notes (optional)
                <textarea name="notes" className={inputClass} rows={3} maxLength={3000} />
              </label>
              <button className="application-action application-action-primary" type="submit">{saving ? "Saving…" : "Save decision"}</button>
            </fieldset>
          </form>
        </section>}
        {request.decisions.length > 0 && <section className="hsf-card p-5">
          <h2 className="mb-3 text-lg font-semibold">Decision history</h2>
          <ul className="space-y-3">
            {request.decisions.map((item) => <li key={item.id} className="border-t border-[#D9E2EC] pt-3">
              <p className="font-semibold">{organizationStatusLabel[item.status]} · {new Date(item.decided_at).toLocaleString()}</p>
              <p>Reviewer {item.reviewer_email ?? "account unavailable"}</p>
              {item.decision_message && <p className="whitespace-pre-wrap">Organizer message: {item.decision_message}</p>}
              {item.internal_notes && <p className="whitespace-pre-wrap">Internal notes: {item.internal_notes}</p>}
            </li>)}
          </ul>
        </section>}
      </>}
    </div>
  </main>;
}
