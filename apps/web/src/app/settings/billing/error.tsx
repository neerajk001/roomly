"use client";
import Link from "next/link";
export default function Error({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-5xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold">Billing could not load</h1>
      <p role="alert">Your designs are saved. Try again in a moment.</p>
      <button onClick={reset} className="rounded-lg border border-border px-4 py-2">
        Try again
      </button>
      <Link className="ml-4 underline" href="/settings">
        Settings
      </Link>
    </main>
  );
}
