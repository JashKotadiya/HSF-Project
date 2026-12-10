/** Placeholder shown instantly while a server-rendered page loads, matching the PageHeader layout. */
export default function PageSkeleton({ variant = "grid" }: { variant?: "grid" | "detail" | "form" }) {
  return (
    <main className="hsf-page">
      <div className="hsf-page-header">
        <div className="hsf-shell relative animate-pulse space-y-3 motion-reduce:animate-none">
          <div className="h-3 w-24 rounded bg-[#EDE9FF]" />
          <div className="h-9 w-2/3 max-w-xl rounded bg-[#E5E8F6]" />
          <div className="h-4 w-1/2 max-w-lg rounded bg-[#E5E8F6]" />
        </div>
      </div>

      {variant === "grid" && (
        <div className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-10 lg:flex-row">
          <div className="h-80 w-full shrink-0 animate-pulse rounded-[12px] border border-[#D9E2EC] bg-[#E5E8F6] lg:w-72" />
          <div className="flex-1 divide-y divide-[#D9E2EC] border-t border-[#D9E2EC]">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-24 animate-pulse bg-[#E5E8F6]" />
            ))}
          </div>
        </div>
      )}

      {variant === "detail" && (
        <div className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-10 lg:flex-row">
          <div className="h-[28rem] flex-1 animate-pulse rounded-[12px] border border-[#D9E2EC] bg-[#E5E8F6]" />
          <div className="h-56 w-full shrink-0 animate-pulse rounded-[12px] border border-[#D9E2EC] bg-[#E5E8F6] lg:w-80" />
        </div>
      )}

      {variant === "form" && (
        <div className="mx-auto max-w-4xl px-6 py-10">
          <div className="h-[28rem] animate-pulse rounded-[12px] border border-[#D9E2EC] bg-[#E5E8F6]" />
        </div>
      )}
    </main>
  );
}
