import supabase, { createLoginClient } from "@/lib/supabase";
import { loginPathFor } from "@/lib/returnPath";

export async function requestEmailLink(mode: "magic" | "recovery", email: string, origin: string, next?: string | null) {
  const address = email.trim();
  if (mode === "recovery") {
    const { error } = await supabase.auth.resetPasswordForEmail(address, {
      redirectTo: new URL("/reset-password", origin).href,
    });
    if (error) throw emailRequestError(error.status);
    return "If an account uses that email, you’ll receive a password reset link. Check your spam folder too.";
  }

  const { error } = await supabase.auth.signInWithOtp({
    email: address,
    options: { shouldCreateUser: false, emailRedirectTo: new URL(loginPathFor(next), origin).href },
  });
  // Supabase may return this error when signup is disabled and the address is unknown.
  if (error && error.code !== "otp_disabled" && error.code !== "user_not_found") {
    throw emailRequestError(error.status);
  }
  return "If an account uses that email, you’ll receive a magic link to sign in. Check your spam folder too.";
}

function emailRequestError(status?: number) {
  return new Error(status === 429
    ? "Too many link requests. Wait a minute and try again."
    : "We couldn’t send the link. Check your email address and try again.");
}

export async function openRecoverySession(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (params.get("type") !== "recovery" || !access_token || !refresh_token) return null;

  // Keep the recovery account separate from any volunteer or organization already signed in.
  const client = createLoginClient();
  const { data, error } = await client.auth.setSession({ access_token, refresh_token });
  if (error || !data.session) {
    await client.auth.stopAutoRefresh();
    return null;
  }
  return client;
}

export async function saveRecoveredPassword(client: NonNullable<Awaited<ReturnType<typeof openRecoverySession>>>, password: string) {
  const { error } = await client.auth.updateUser({ password });
  if (error) throw error;
  // The password has already been saved. A logout failure must not ask the user to change it again.
  await client.auth.signOut({ scope: "local" }).catch(() => undefined);
  await client.auth.stopAutoRefresh();
}
