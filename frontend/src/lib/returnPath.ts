const BASE = "https://hsf.invalid";

/**
 * Returns `value` only if it is a path on this site (e.g. "/messages?application=…"),
 * so a crafted `?next=` link can never send someone to another website after sign-in.
 */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/")) return null;
  try {
    const url = new URL(value, BASE);
    if (url.origin !== BASE || url.pathname === "/" || url.pathname.startsWith("//")) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/** The login page, remembering where to go after sign-in. */
export function loginPathFor(returnPath: string | null | undefined): string {
  const safe = safeReturnPath(returnPath);
  return safe ? `/?next=${encodeURIComponent(safe)}` : "/";
}
