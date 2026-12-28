"use client";

import Link from "next/link";
import { useContext } from "react";
import { AdminTools } from "@/components/layout/AdminSite";
import PageHeader from "@/components/layout/PageHeader";

export default function AdminHome() {
  const { reviewer, impact } = useContext(AdminTools);
  return <main className="hsf-page">
    <PageHeader title="Staff overview" eyebrow="Human Service Forum" />
    <div className="hsf-shell grid gap-6 py-8 md:grid-cols-2">
      {reviewer && <Link href="/admin/organizations" className="hsf-card flex flex-col gap-3 border-t-4 border-t-[#307E81] p-7 hover:shadow-md">
        <h2 className="hsf-heading text-2xl font-semibold">Organization review</h2>
        <p className="flex-1 text-[#304B62]">Verify new organizations, review corrections and look up previous decisions.</p>
        <span className="hsf-link">Open review queue →</span>
      </Link>}
      {impact && <Link href="/admin/impact" className="hsf-card flex flex-col gap-3 border-t-4 border-t-[#6545A5] p-7 hover:shadow-md">
        <h2 className="hsf-heading text-2xl font-semibold">HSF Impact</h2>
        <p className="flex-1 text-[#304B62]">See how many completed projects helped organizations and how many are waiting for feedback.</p>
        <span className="hsf-link">View project outcomes →</span>
      </Link>}
    </div>
  </main>;
}
