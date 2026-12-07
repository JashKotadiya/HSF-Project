import Link from "next/link";

export default function PageHeader({
  title,
  subtitle,
  eyebrow,
  backHref,
  backLabel = "Back",
  actions,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  eyebrow?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="hsf-page-header">
      <div className="hsf-shell relative">
        {backHref && (
          <Link
            href={backHref}
            className="mb-4 inline-flex items-center gap-1 text-sm hsf-link"
          >
            ← {backLabel}
          </Link>
        )}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 max-w-3xl">
            {eyebrow && (
              <p className="hsf-label mb-1">
                {eyebrow}
              </p>
            )}
            <h1 className="hsf-heading text-3xl font-semibold text-[#092130] [overflow-wrap:anywhere] sm:text-[2.65rem] sm:leading-tight">{title}</h1>
            {subtitle && <p className="mt-2 max-w-[65ch] text-base leading-relaxed text-[#304B62] [overflow-wrap:anywhere]">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-3 md:shrink-0">{actions}</div>}
        </div>
        {children}
      </div>
    </header>
  );
}
