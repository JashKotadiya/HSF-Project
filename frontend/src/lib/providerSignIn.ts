import supabase, { createProviderClient, providerVerifierKey } from "@/lib/supabase";
import { loginPathFor, safeReturnPath } from "@/lib/returnPath";
import { completeProviderSignup, isProviderAccount } from "@/lib/providerAccount";
import type { AppRole } from "@/lib/roles";

export const signInProviders = [
  { id: "google", label: "Google" },
] as const;

type Provider = (typeof signInProviders)[number]["id"];
const returnPathKey = "hsf-provider-return-path";
const signupRoleKey = "hsf-provider-signup-role";

function clearProviderAttempt(storage: Storage) {
  storage.removeItem(returnPathKey);
  storage.removeItem(signupRoleKey);
  storage.removeItem(providerVerifierKey);
}

export async function startProviderSignIn(provider: Provider, origin: string, storage: Storage, next: string | null, signupRole?: AppRole) {
  const client = createProviderClient(storage);
  try {
    const path = safeReturnPath(next);
    if (path) storage.setItem(returnPathKey, path);
    else storage.removeItem(returnPathKey);
    if (signupRole) storage.setItem(signupRoleKey, signupRole);
    else storage.removeItem(signupRoleKey);

    const { data, error } = await client.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: new URL("/auth/provider", origin).href,
        skipBrowserRedirect: true,
      },
    });
    if (error || !data.url) throw new Error("Couldn’t start provider sign-in.");
    return data.url;
  } catch (error) {
    clearProviderAttempt(storage);
    throw error;
  } finally {
    await client.auth.stopAutoRefresh();
  }
}

export async function finishProviderSignIn(code: string | null, storage: Storage) {
  const next = storage.getItem(returnPathKey);
  const signupRole = storage.getItem(signupRoleKey);
  if (!code) {
    clearProviderAttempt(storage);
    throw new Error("Missing provider sign-in code.");
  }

  const client = createProviderClient(storage);
  try {
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.session) throw new Error("Couldn’t verify provider sign-in.");

    if ((signupRole === "volunteer" || signupRole === "nonprofit") && isProviderAccount(data.session.user)) {
      await completeProviderSignup(client, signupRole);
    }

    const { access_token, refresh_token } = data.session;
    const { data: active, error: sessionError } = await supabase.auth.setSession({ access_token, refresh_token });
    if (sessionError || !active.session) throw new Error("Couldn’t open an HSF session.");
    return loginPathFor(next);
  } finally {
    clearProviderAttempt(storage);
    await client.auth.stopAutoRefresh();
  }
}
