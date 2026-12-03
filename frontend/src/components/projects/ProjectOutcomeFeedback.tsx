"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import supabase from "@/lib/supabase";

const actionClass = "min-h-11 rounded-lg bg-[#114160] px-5 py-2 text-sm font-semibold text-white hover:bg-[#092130] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2182BF] disabled:opacity-50";

export default function ProjectOutcomeFeedback({ projectId }: { projectId: string }) {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase.rpc("get_my_completed_project_outcome", { p_project_id: projectId });
      if (!active) return;
      if (error || (data !== null && typeof data !== "boolean")) {
        setLoadError(true);
        return;
      }
      setSaved(data);
      setDraft(data);
      setLoaded(true);
    }
    void load();
    return () => { active = false; };
  }, [projectId, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loaded || draft === null || draft === saved || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setSaveError(false);
    try {
      const { data, error } = await supabase.rpc("save_my_completed_project_outcome", {
        p_project_id: projectId, p_useful: draft,
      });
      if (error || data !== draft) throw new Error("Response could not be verified");
      setSaved(data);
      setConfirmed(true);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
      inFlight.current = false;
    }
  }

  return (
    <section className="rounded-xl border border-[#E2E8F0] bg-white p-5 sm:p-6" aria-labelledby="project-outcome-heading">
      <h2 id="project-outcome-heading" className="text-xl font-bold text-[#092130]">Project outcome</h2>
      <p className="mt-2 text-sm text-[#475569]">Your optional response helps HSF understand what organizations received from completed projects.</p>
      {!loaded && !loadError && <p role="status" className="mt-4 text-sm">Loading your response...</p>}
      {loadError && (
        <div className="mt-4 space-y-2">
          <p role="alert" className="text-sm text-red-700">Couldn&apos;t load your response. It may be unavailable for this project.</p>
          <button type="button" className={actionClass} onClick={() => { setLoadError(false); setRevision(value => value + 1); }}>Retry</button>
        </div>
      )}
      {loaded && (
        <form onSubmit={save} className="mt-4 space-y-3">
          <fieldset disabled={saving} className="space-y-2">
            <legend className="text-sm font-semibold text-[#092130]">Did this project deliver something useful for your organization?</legend>
            <div className="flex flex-wrap gap-3">
              {[true, false].map(value => (
                <label key={String(value)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#CBD5E1] px-4 text-sm">
                  <input
                    type="radio"
                    name="useful-outcome"
                    checked={draft === value}
                    onChange={() => { setDraft(value); setConfirmed(false); setSaveError(false); }}
                    className="accent-[#114160]"
                  />
                  {value ? "Yes" : "No"}
                </label>
              ))}
            </div>
          </fieldset>
          <button className={actionClass} type="submit" disabled={saving || draft === null || draft === saved}>
            {saving ? "Saving response..." : "Save response"}
          </button>
          {saveError && <p role="alert" className="text-sm text-red-700">Couldn&apos;t confirm that your response saved. Please try again.</p>}
          {confirmed && <p role="status" className="text-sm text-emerald-800">Response saved.</p>}
          {saved !== null && !confirmed && draft === saved && <p className="text-sm text-[#475569]">You can update your saved response here.</p>}
        </form>
      )}
    </section>
  );
}
