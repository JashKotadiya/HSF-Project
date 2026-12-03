"use client";

import Link from "next/link";
import PageHeader from "@/components/layout/PageHeader";
import { useAuth } from "@/components/auth/AuthProvider";
import type { AppRole } from "@/lib/roles";
import { ROLE_LABELS, stepsForRole } from "@/lib/tutorial/steps";

/**
 * The same guide as the tour, as plain readable text. It works without any overlay, so
 * it is the alternative for screen magnifiers, small screens and anyone who prefers it.
 * It needs no account, so it is also useful before signing in.
 */
export default function TutorialGuidePage() {
  const { role } = useAuth();
  // Show the signed-in person's own guide first.
  const roles: AppRole[] = role === "nonprofit" ? ["nonprofit", "volunteer"] : ["volunteer", "nonprofit"];

  return (
    <main className="min-h-screen bg-[#F8FAFC]">
      <PageHeader title="Help guide" subtitle="The main tasks on Human Service Forum, step by step." />
      <div className="mx-auto max-w-3xl space-y-12 px-6 py-12">
        <p className="text-sm text-[#475569]">
          This is the same guide as the guided tour, as plain text. To take the tour, use the Tour & help button at the bottom left of the
          page. Nothing in this guide applies, messages or changes anything for you.
        </p>

        {roles.map((guideRole) => (
          <section key={guideRole} aria-labelledby={`guide-${guideRole}`}>
            <h2 id={`guide-${guideRole}`} className="text-2xl font-bold text-[#092130]">
              {ROLE_LABELS[guideRole]}
            </h2>
            <ol className="mt-6 space-y-6">
              {stepsForRole(guideRole)
                .filter((step) => step.where)
                .map((step, number) => (
                  <li key={step.id} className="rounded-xl border border-[#E2E8F0] bg-white p-5">
                    <h3 className="text-lg font-bold text-[#092130]">
                      {number + 1}. {step.title}
                    </h3>
                    <p className="mt-2 text-[#334155]">{step.body}</p>
                    {step.where && (
                      <p className="mt-3 text-sm">
                        <Link href={step.where.href} className="font-semibold text-[#4A0E99] underline">
                          Go to {step.where.label}
                        </Link>
                      </p>
                    )}
                  </li>
                ))}
            </ol>
          </section>
        ))}
      </div>
    </main>
  );
}
