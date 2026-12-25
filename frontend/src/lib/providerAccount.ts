import type { SupabaseClient, User } from "@supabase/supabase-js";
import { normalizeRole, type AppRole } from "@/lib/roles";

export function isProviderAccount(user: User) {
  const provider = user.app_metadata.provider;
  return provider === "google" || provider === "azure";
}

export async function completeProviderSignup(client: SupabaseClient, role: AppRole) {
  const { data, error } = await client.rpc("hsf_complete_provider_signup", { account_role: role });
  if (error || typeof data !== "string" || !data) {
    throw new Error("We couldn’t save your account type. Try again.");
  }
  return normalizeRole(data);
}
