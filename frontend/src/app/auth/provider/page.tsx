"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { finishProviderSignIn } from "@/lib/providerSignIn";

export default function ProviderCallbackPage() {
  const router = useRouter();
  const completion = useRef<Promise<string> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!completion.current) {
      const query = new URLSearchParams(window.location.search);
      const code = query.has("error") ? null : query.get("code");
      window.history.replaceState(null, "", window.location.pathname);
      completion.current = Promise.resolve().then(() => finishProviderSignIn(code, window.sessionStorage));
    }
    let active = true;
    void completion.current.then(
      path => { if (active) router.replace(path); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [router]);

  return (
    <main className="hsf-shell py-12 sm:py-20">
      <section className="mx-auto max-w-lg rounded-2xl border border-[#DDD8ED] bg-white p-6 shadow-sm sm:p-8">
        <h1 className="hsf-heading mb-4 text-3xl font-semibold text-[#092130]">{failed ? "Couldn’t sign in" : "Signing in to HSF"}</h1>
        {failed ? (
          <>
            <p role="alert">Try again with Google or Microsoft. If you already use HSF, choose the account with your HSF email address.</p>
            <Link href="/" className="hsf-link mt-6 inline-block">Back to sign-in</Link>
          </>
        ) : <p role="status">Finishing your sign-in…</p>}
      </section>
    </main>
  );
}
