"use client";
import { Dialog } from "radix-ui";
import Link from "next/link";
export function CreditNotice({ balance }: { balance: number }) {
  if (balance > 3) return null;
  return (
    <aside className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-5 py-3 text-sm">
      <p>
        {balance === 0
          ? "Your design credits are used up."
          : `${balance} credits left. Three draft ideas use 3 credits.`}
      </p>
      <Dialog.Root>
        <Dialog.Trigger className="font-medium underline">Credits &amp; plans</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80] bg-foreground/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-[81] w-[calc(100%_-_2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-5 rounded-xl border border-border bg-card p-6 shadow-lg">
            <Dialog.Title className="text-xl font-semibold">Continue designing</Dialog.Title>
            <Dialog.Description className="text-sm text-muted-foreground">
              Draft images use 1 credit each. Best quality and edits use 3. Review plans or add
              credits in Billing. Your room and selected design stay here.
            </Dialog.Description>
            <Link
              target="_blank"
              rel="noopener"
              href="/settings/billing"
              className="inline-block rounded-lg bg-primary px-4 py-3 text-sm font-medium text-white"
            >
              Open billing in a new tab
            </Link>
            <Dialog.Close className="block text-sm underline">Back to my design</Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </aside>
  );
}
