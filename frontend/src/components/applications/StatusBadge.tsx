import { ApplicationStatus, STATUS_LABELS, STATUS_STYLES } from "@/lib/applications";

export default function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span
      className={`inline-flex text-xs font-semibold ${
        STATUS_STYLES[status] ?? STATUS_STYLES.pending
      }`}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}
