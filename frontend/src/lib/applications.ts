export type ApplicationStatus = "pending" | "approved" | "rejected";

/** Row shape of the `applications` table (see supabase/applications.sql). */
export interface Application {
  id: string;
  project_id: string;
  volunteer_id: string;
  status: ApplicationStatus;
  created_at: string;
  resume_path?: string | null;
  answers?: { q: string; a: string }[] | null;
  applicant_name?: string | null;
  /** Cleared and private. Notifications use the account email; shared contacts use profiles.contact_email. */
  applicant_email?: string | null;
}

export const APPLICATION_QUESTIONS = [
  "Why are you interested in this project?",
  "What relevant experience do you have?",
  "What is your availability over the next few weeks?",
];

export const RESUME_BUCKET = "resumes";

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  pending: "Under review",
  approved: "Approved",
  rejected: "Not selected",
};

export const STATUS_STYLES: Record<ApplicationStatus, string> = {
  pending: "text-[#4A0E99]",
  approved: "text-[#175E8F]",
  rejected: "text-[#5B6B7C]",
};

export const SETUP_HINT =
  "Applications aren't fully set up in Supabase yet. Run supabase/applications.sql in the Supabase SQL Editor.";
