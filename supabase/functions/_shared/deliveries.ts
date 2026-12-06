// Delivery tracking for notification emails (see supabase/email_deliveries.sql).
// A notification can retry after a confirmed failure. Once dispatch starts, an
// uncertain outcome stays on record for reconciliation instead of automatic resend.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { EmailNotSentError, sendEmail } from "./email.ts";

export type Delivery =
  | "new_application_organization"
  | "new_application_volunteer"
  | "match_volunteer"
  | "match_organization"
  | "status_received"
  | "status_viewed"
  | "status_rejected";

// Only a claim that has not started dispatch can expire.
const CLAIM_LEASE_MS = 5 * 60 * 1000;

type PrepareEmail = () => Promise<Parameters<typeof sendEmail> | null>;
export type Step = { kind: Delivery; prepare: PrepareEmail };

export function createDeliveries(supabase: SupabaseClient) {
  // The returned timestamp identifies the claim. A replaced worker can neither
  // authorize its own dispatch nor release the new worker's claim.
  async function claimDelivery(applicationId: string, kind: Delivery) {
    const now = new Date();
    const claimedAt = now.toISOString();
    const { data: inserted, error } = await supabase
      .from("email_deliveries")
      .upsert(
        { application_id: applicationId, kind, claimed_at: claimedAt },
        { onConflict: "application_id,kind", ignoreDuplicates: true },
      )
      .select("kind");
    if (error) throw error;
    if (inserted?.length) return claimedAt;

    const staleBefore = new Date(now.getTime() - CLAIM_LEASE_MS).toISOString();
    const { data: takenOver, error: takeoverError } = await supabase
      .from("email_deliveries")
      .update({ claimed_at: claimedAt })
      .eq("application_id", applicationId)
      .eq("kind", kind)
      .is("sent_at", null)
      .is("dispatch_started_at", null)
      .lt("claimed_at", staleBefore)
      .select("kind");
    if (takeoverError) throw takeoverError;
    return takenOver?.length ? claimedAt : null;
  }

  async function releaseDelivery(applicationId: string, kind: Delivery, claimedAt: string) {
    const { error } = await supabase
      .from("email_deliveries")
      .delete()
      .eq("application_id", applicationId)
      .eq("kind", kind)
      .eq("claimed_at", claimedAt)
      .is("sent_at", null);
    if (error) {
      // A confirmed failure is safe to retry once the lease expires if the
      // dispatch marker can be cleared even when deletion is unavailable.
      const { error: resetError } = await supabase
        .from("email_deliveries")
        .update({ dispatch_started_at: null })
        .eq("application_id", applicationId)
        .eq("kind", kind)
        .eq("claimed_at", claimedAt)
        .is("sent_at", null);
      if (resetError) console.error(`Could not release ${kind} for application ${applicationId}`, resetError);
    }
  }

  async function startDispatch(applicationId: string, kind: Delivery, claimedAt: string) {
    const { data, error } = await supabase
      .from("email_deliveries")
      .update({ dispatch_started_at: new Date().toISOString() })
      .eq("application_id", applicationId)
      .eq("kind", kind)
      .eq("claimed_at", claimedAt)
      .is("sent_at", null)
      .is("dispatch_started_at", null)
      .select("kind");
    if (error) throw error;
    return Boolean(data?.length);
  }

  // Marks a sent email as sent. Tried twice, because the email is already out by now.
  async function recordSent(applicationId: string, kind: Delivery, claimedAt: string) {
    for (let attempt = 1; ; attempt++) {
      const { error } = await supabase
        .from("email_deliveries")
        .update({ sent_at: new Date().toISOString() })
        .eq("application_id", applicationId)
        .eq("kind", kind)
        .eq("claimed_at", claimedAt);
      if (!error) return;
      if (attempt === 2) throw error;
    }
  }

  async function deliverOnce(
    applicationId: string,
    kind: Delivery,
    prepare: PrepareEmail,
    stillValid: () => Promise<boolean> = async () => true,
  ) {
    const claimedAt = await claimDelivery(applicationId, kind);
    if (!claimedAt) return false;

    let message: Awaited<ReturnType<PrepareEmail>>;
    try {
      message = (await stillValid()) ? await prepare() : null;
      if (message && !(await startDispatch(applicationId, kind, claimedAt))) return false;
    } catch (err) {
      await releaseDelivery(applicationId, kind, claimedAt);
      throw err;
    }
    if (!message) {
      await releaseDelivery(applicationId, kind, claimedAt);
      return false;
    }

    try {
      await sendEmail(...message);
    } catch (err) {
      if (err instanceof EmailNotSentError) await releaseDelivery(applicationId, kind, claimedAt);
      throw err;
    }
    await recordSent(applicationId, kind, claimedAt);
    return true;
  }

  // Runs each email on its own: one failing does not stop the others, and one that was
  // already delivered is skipped. After every email has been tried, the first failure (if
  // any) is thrown so the caller sees that something still needs a retry.
  async function runDeliveries(
    applicationId: string,
    steps: Step[],
    stillValid?: () => Promise<boolean>,
  ) {
    let sent = 0;
    const failures: unknown[] = [];
    for (const step of steps) {
      try {
        if (await deliverOnce(applicationId, step.kind, step.prepare, stillValid)) sent++;
      } catch (err) {
        console.error(`Could not confirm ${step.kind} for application ${applicationId}`, err);
        failures.push(err);
      }
    }
    if (failures.length) throw failures[0];
    return sent;
  }

  return { deliverOnce, runDeliveries };
}
