import supabase from "@/lib/supabase";
import { RESUME_BUCKET } from "@/lib/applications";

export const MAX_RESUME_MB = 10;

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const NETWORK_ERROR = /load failed|failed to fetch|networkerror|network request failed/i;

export function resumeValidationError(file: Pick<File, "name" | "size">) {
  if (!/\.(pdf|docx?)$/i.test(file.name)) return "Your resume must be a PDF, DOC, or DOCX file.";
  if (file.size > MAX_RESUME_MB * 1024 * 1024) return `Your resume must be smaller than ${MAX_RESUME_MB} MB.`;
  return null;
}

export async function uploadResume(userId: string, folder: string, file: File) {
  let bytes: ArrayBuffer;
  try {
    // Raw bytes avoid Safari's unreliable multipart uploads for document files.
    bytes = await file.arrayBuffer();
  } catch {
    throw new Error("Couldn't read that file. If it's stored in iCloud or another cloud drive, download it to your computer and choose it again.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const contentType = CONTENT_TYPES[extension] ?? "application/octet-stream";
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const bucket = supabase.storage.from(RESUME_BUCKET);
  for (let attempt = 0; attempt < 2; attempt++) {
    const path = `${userId}/${folder}/${crypto.randomUUID()}-${safeName}`;
    const { error } = await bucket.upload(path, bytes, { contentType });
    if (!error) return path;
    if (!NETWORK_ERROR.test(error.message)) throw error;
  }
  throw new Error("Couldn't upload your resume because the connection to the server dropped. Check your internet connection and try again.");
}
