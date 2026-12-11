"use client";

import PageHeader from "@/components/layout/PageHeader";
import HelpAssistant from "@/components/help/HelpAssistant";
import HelpFaq from "@/components/help/HelpFaq";

export default function HelpPage() {
  return (
    <main className="hsf-page">
      <PageHeader
        title="Help"
        subtitle="Find answers to common questions or ask the AI assistant."
      />
      <div className="mx-auto max-w-3xl space-y-12 px-6 py-12">
        <HelpFaq />
        <HelpAssistant />
      </div>
    </main>
  );
}
