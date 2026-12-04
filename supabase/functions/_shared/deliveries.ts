// Delivery tracking for notification emails (see supabase/email_deliveries.sql).
// Each email is tracked on its own, per application, so it is sent at most once and a
// retry sends only what is still missing.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type Delivery =
  | "new_application_organization"
  | "new_application_volunteer"
  | "match_volunteer"
  | "match_organization"
  | "status_received"
  | "status_viewed"
  | "status_rejected";

// A claim that was never completed (the function crashed or timed out mid-send) can be
// taken over after this long, so a notification is not lost for good.
const CLAIM_LEASE_MS = 5 * 60 * 1000;

export type Step = { kind: Delivery; send: () => Promise<boolean> };

export function createDeliveries(supabase: SupabaseClient) {
  // Claims one email for one application. Returns true only if this request may send it:
  // no row exists yet (the new row is the claim), or an earlier claim was never completed
  // and has gone stale. A database error is thrown, never read as "already sent".
  async function claimDelivery(applicationId: string, kind: Delivery) {
    const now = new Date();
    const { data: inserted, error } = await supabase
      .from("email_deliveries")
      .upsert(
        { application_id: applicationId, kind, claimed_at: now.toISOString() },
        { onConflict: "application_id,kind", ignoreDuplicates: true },
      )
      .select("kind");
    if (error) throw error;
    if (inserted?.length) return true;

    const staleBefore = new Date(now.getTime() - CLAIM_LEASE_MS).toISOString();
    const { data: takenOver, error: takeoverError } = await supabase
      .from("email_deliveries")
      .update({ claimed_at: now.toISOString() })
      .eq("application_id", applicationId)
      .eq("kind", kind)
      .is("sent_at", null)
      .lt("claimed_at", staleBefore)
      .select("kind");
    if (takeoverError) throw takeoverError;
    return Boolean(takenOver?.length);
  }

  // Gives up a claim after a failed send so a retry can send it. If this fails too, the
  // claim simply expires and can be taken over (see CLAIM_LEASE_MS).
  async function releaseDelivery(applicationId: string, kind: Delivery) {
    const { error } = await supabase
      .from("email_deliveries")
      .delete()
      .eq("application_id", applicationId)
      .eq("kind", kind)
      .is("sent_at", null);
    if (error) console.error(`Could not release the ${kind} claim; it can be retried once the claim expires`, error);
  }

  // Marks a sent email as sent. Tried twice, because the email is already out by now.
  async function recordSent(applicationId: string, kind: Delivery) {
    for (let attempt = 1; ; attempt++) {
      const { error } = await supabase
        .from("email_deliveries")
        .update({ sent_at: new Date().toISOString() })
        .eq("application_id", applicationId)
        .eq("kind", kind);
      if (!error) return;
      if (attempt === 2) throw error;
    }
  }

  // Sends one email at most once. `send` returns true if it sent something, or false if
  // there turned out to be nothing to send. `stillValid` is checked after the claim, just
  // before sending.
  async function deliverOnce(
    applicationId: string,
    kind: Delivery,
    send: () => Promise<boolean>,
    stillValid: () => Promise<boolean> = async () => true,
  ) {
    if (!(await claimDelivery(applicationId, kind))) return false;

    let delivered: boolean;
    try {
      delivered = (await stillValid()) && (await send());
    } catch (err) {
      await releaseDelivery(applicationId, kind);
      throw err;
    }
    if (!delivered) {
      await releaseDelivery(applicationId, kind);
      return false;
    }
    // The email is out: from here the claim is never released, so it cannot be sent twice.
    await recordSent(applicationId, kind);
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
        if (await deliverOnce(applicationId, step.kind, step.send, stillValid)) sent++;
      } catch (err) {
        console.error(`${step.kind} was not delivered`, err);
        failures.push(err);
      }
    }
    if (failures.length) throw failures[0];
    return sent;
  }

  return { deliverOnce, runDeliveries };
}
