"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import PageHeader from "@/components/layout/PageHeader";
import OrganizationReviewCriteria from "@/components/OrganizationReviewCriteria";
import { loginPathFor } from "@/lib/returnPath";
import {
  getOrganizationReviewPermissions, listOrganizationRequests, organizationStatusLabel,
  setOrganizationReviewer, type OrganizationQueueEntry, type OrganizationStatus,
} from "@/lib/organizationApproval";

const queuePath = "/staff/organization-review";
const pageSize = 50;

export default function OrganizationReviewQueue() {
  const { loading, user } = useAuth();
  const [filter, setFilter] = useState<OrganizationStatus>("pending");
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    admin?: boolean;
    rows?: OrganizationQueueEntry[];
    error?: string;
  }>();
  const [accessFeedback, setAccessFeedback] = useState("");
  const [accessFailed, setAccessFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const key = `${user?.id}:${filter}:${offset}:${attempt}`;
  const current = result?.key === key ? result : undefined;
  const hasQueueAccess = Boolean(user && result?.key.startsWith(`${user.id}:`) && result.rows);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    async function loadQueue() {
      try {
        const { reviewer, admin } = await getOrganizationReviewPermissions();
        const rows = reviewer ? await listOrganizationRequests(filter, offset) : undefined;
        if (!cancelled) setResult({
          key, admin, rows, error: reviewer ? undefined : "You don’t have permission to review organizations.",
        });
      } catch {
        if (!cancelled) setResult({ key, error: "We couldn’t load the review queue." });
      }
    }
    void loadQueue();
    return () => { cancelled = true; };
  }, [key, user?.id, filter, offset]);

  async function updateAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const enabled = form.get("access") === "grant";
    inFlight.current = true;
    setSaving(true);
    setAccessFeedback("");
    setAccessFailed(false);
    try {
      await setOrganizationReviewer(String(form.get("account")).trim(), enabled);
      setAccessFeedback(enabled ? "Reviewer access granted." : "Reviewer access revoked.");
    } catch {
      setAccessFailed(true);
      setAccessFeedback("Couldn’t save reviewer access. Check the account ID and try again.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <main>
    <PageHeader title="Organization review" subtitle="Review organization requests and their decisions." />
    <div className="hsf-shell space-y-5 py-8">
      {!loading && !user && <Link className="hsf-link" href={loginPathFor(queuePath)}>Sign in to review organizations</Link>}
      {(loading || (user && !current)) && <p role="status">Loading review queue…</p>}
      {user && current?.error && <>
        <p role="alert">{current.error}</p>
        <button className="application-action application-action-secondary" onClick={() => setAttempt(attempt + 1)}>Try again</button>
      </>}
      {hasQueueAccess && <OrganizationReviewCriteria />}
      {hasQueueAccess &&
        <label className="flex items-center gap-3 font-semibold">Filter by status
          <select className="rounded-lg border border-[#AEC0CF] bg-white px-3 py-2" value={filter}
            onChange={(event) => { setFilter(event.target.value as OrganizationStatus); setOffset(0); }}>
            {Object.entries(organizationStatusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      }
      {user && current?.rows && <>
        {current.rows.length === 0 && <p>No {filter} requests on this page.</p>}
        <ul className="space-y-2">
          {current.rows.slice(0, pageSize).map((row) => <li key={row.user_id} className="hsf-card flex flex-wrap justify-between gap-2 p-4">
            <div>
              <Link className="hsf-link font-semibold" href={`${queuePath}/${row.user_id}`}>{row.organization_name}</Link>
              <p className="text-sm">Submitted {new Date(row.submitted_at).toLocaleDateString()}</p>
              {row.reviewer_email && <p className="text-sm">Last reviewed by {row.reviewer_email}</p>}
            </div>
            <span>{row.needs_review && row.status === "declined" ? "Correction pending" : organizationStatusLabel[row.status]}</span>
          </li>)}
        </ul>
        {(offset > 0 || current.rows.length > pageSize) && <div className="flex gap-3">
          <button className="application-action application-action-secondary" disabled={offset === 0} onClick={() => setOffset(offset - pageSize)}>Previous</button>
          <button className="application-action application-action-secondary" disabled={current.rows.length <= pageSize} onClick={() => setOffset(offset + pageSize)}>Next</button>
        </div>}
      </>}
      {user && current?.admin && <section className="hsf-card space-y-3 p-5" aria-label="Reviewer access">
        <h2 className="text-lg font-semibold">Reviewer access</h2>
        <p>Everyone with HSF Impact access can review requests. These controls manage additional reviewers. Revoking a separate grant leaves HSF Impact access in place.</p>
        <p className="text-sm">Use the reviewer’s account ID from the Supabase Auth user list.</p>
        <form onSubmit={updateAccess}>
          <fieldset disabled={saving} className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm font-semibold">Account ID
              <input name="account" required pattern="[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}"
                className="rounded-lg border border-[#AEC0CF] bg-white px-3 py-2 font-normal" />
            </label>
            <label className="grid gap-1 text-sm font-semibold">Action
              <select name="access" className="rounded-lg border border-[#AEC0CF] bg-white px-3 py-2 font-normal">
                <option value="grant">Grant</option><option value="revoke">Revoke</option>
              </select>
            </label>
            <button type="submit" className="application-action application-action-primary">{saving ? "Saving…" : "Save access"}</button>
          </fieldset>
        </form>
        {accessFeedback && <p role={accessFailed ? "alert" : "status"}>{accessFeedback}</p>}
      </section>}
    </div>
  </main>;
}
