"use client";
import { useState, useTransition } from "react";
import { checkoutAction, billingPortalAction } from "@/server/actions/billing";
import { Button } from "@/components/ui/button";
type Offer = "HOME_PLUS" | "PRO" | "CREDIT_24";
export function BillingButton({
  offer,
  disabled,
  children,
}: {
  offer?: Offer;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        disabled={disabled || pending}
        onClick={() => {
          setError(null);
          start(async () => {
            try {
              const result = offer ? await checkoutAction(offer) : await billingPortalAction();
              if (result.url) window.location.assign(result.url);
              else setError(result.error ?? "Unable to open billing.");
            } catch {
              setError("Unable to confirm this request. Check Billing before trying again.");
            }
          });
        }}
      >
        {pending ? "Opening…" : children}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
