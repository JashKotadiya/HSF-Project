"use client";

import { useEffect, useState, type FormEvent } from "react";
import supabase from "@/lib/supabase";

export default function ConsultationReport() {
  const [count, setCount] = useState<number | null>(null);
  const [reference, setReference] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase.rpc("get_completed_consultations");
      if (!active) return;
      if (error || !Number.isSafeInteger(data) || data < 0) {
        setFailure("Consultation totals are unavailable. Refresh the report to try again.");
        return;
      }
      setCount(data);
    }
    void load();
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ref = reference.trim().toUpperCase();
    if (!/^HSF-[1-9][0-9]{0,11}$/.test(ref) || !status || saving) return;
    setSaving(true);
    setNotice("");
    setFailure("");
    const { data, error } = await supabase.rpc("save_consultation", {
      p_reference: ref, p_completed: status === "completed",
    });
    setSaving(false);
    if (error || !Number.isSafeInteger(data) || data < 0) {
      setCount(null);
      setFailure("Could not confirm the change. Refresh the report and check the total before retrying.");
      return;
    }
    setCount(data);
    setNotice(`Saved ${ref} as ${status}.`);
    setReference("");
    setStatus("");
  }

  return (
    <section aria-labelledby="consultation-heading" className="hsf-panel space-y-3 p-6">
      <h2 id="consultation-heading" className="text-xl font-bold text-[#092130]">Completed consultations</h2>
      {failure && <p role="alert">{failure}</p>}
      {count !== null ? (
        <>
          <p className="hsf-metric text-3xl font-semibold">{count.toLocaleString()}</p>
          <p>Count each advising session once, even if it leads to a project. Projects are counted separately.</p>
          <details>
            <summary className="cursor-pointer font-semibold text-[#114160]">Record or correct a consultation</summary>
            <p className="mt-3 text-sm">Use the session reference from the HSF log. Reusing a reference updates its status. Leave out names and contact details.</p>
            <form className="mt-4 flex flex-wrap items-end gap-4" onSubmit={save}>
              <label className="grid gap-1">Session reference
                <input required pattern="[Hh][Ss][Ff]-[1-9][0-9]{0,11}" placeholder="HSF-123" maxLength={16}
                  className="min-h-11 rounded-lg border p-2" disabled={saving} value={reference}
                  onChange={event => setReference(event.target.value)} />
              </label>
              <label className="grid gap-1">Status
                <select required value={status} disabled={saving} className="min-h-11 rounded-lg border p-2"
                  onChange={event => setStatus(event.target.value)}>
                  <option value="">Choose a status</option>
                  <option value="completed">Completed</option>
                  <option value="incomplete">Incomplete</option>
                </select>
              </label>
              <button type="submit" disabled={saving} className="min-h-11 rounded-lg bg-[#114160] px-4 font-semibold text-white">
                {saving ? "Saving..." : "Save consultation"}
              </button>
            </form>
          </details>
        </>
      ) : !failure && <p>Loading consultations...</p>}
      <p role="status">{notice}</p>
    </section>
  );
}
