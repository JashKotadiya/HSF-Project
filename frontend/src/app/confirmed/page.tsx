import Link from "next/link";

export default function ConfirmedPage() {
  return (
    <main className="flex min-h-[calc(100dvh-4rem)] items-center justify-center px-4">
      <div className="hsf-card hsf-card-feature hsf-card-still w-full max-w-md overflow-hidden text-center">
        <div className="border-b border-[#D9E2EC] px-8 py-8">
          <h1 className="hsf-heading text-2xl font-semibold tracking-tight text-[#1A1A1A]">Email Confirmed</h1>
        </div>
        <div className="p-8">
          <p className="text-sm text-[#5B6B7C]">Your account has been successfully verified.</p>
          <Link
            href="/"
            className="application-action application-action-primary mt-6 inline-flex"
          >
            Go to Login
          </Link>
        </div>
      </div>
    </main>
  );
}
