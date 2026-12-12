import supabase, { createProviderClient } from "@/lib/supabase";
import { loginPathFor, safeReturnPath } from "@/lib/returnPath";
import { completeProviderSignup, isProviderAccount } from "@/lib/providerAccount";
import type { AppRole } from "@/lib/roles";

export const signInProviders = [
  { id: "google", label: "Google", enabled: process.env.NEXT_PUBLIC_AUTH_GOOGLE_ENABLED === "true" },
  { id: "azure", label: "Microsoft", enabled: process.env.NEXT_PUBLIC_AUTH_MICROSOFT_ENABLED === "true" },
] as const;

type Provider = (typeof signInProviders)[number]["id"];
const returnPathKey = "hsf-provider-return-path";
const signupRoleKey = "hsf-provider-signup-role";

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
        ...(provider === "azure" ? { scopes: "email" } : {}),
      },
    });
    if (error || !data.url) throw new Error("Couldn’t start provider sign-in.");
    return data.url;
  } finally {
    await client.auth.stopAutoRefresh();
  }
}

export async function finishProviderSignIn(code: string | null, storage: Storage) {
  const next = storage.getItem(returnPathKey);
  const signupRole = storage.getItem(signupRoleKey);
  storage.removeItem(returnPathKey);
  storage.removeItem(signupRoleKey);
  if (!code) throw new Error("Missing provider sign-in code.");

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
    await client.auth.stopAutoRefresh();
  }
}
