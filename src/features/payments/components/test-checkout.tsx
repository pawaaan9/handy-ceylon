"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { useT } from "#i18n";

import { simulatePaymentAction } from "../server/actions";

const outcomes = [
  { value: "successful", label: "Simulate success" },
  { value: "failed", label: "Simulate a declined card" },
  { value: "pending", label: "Simulate still processing" },
  { value: "cancelled", label: "Simulate cancelling" },
] as const;

export function TestCheckout({ orderId }: { orderId: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {outcomes.map((o) => (
          <Button
            key={o.value}
            size="lg"
            variant={o.value === "successful" ? "default" : "outline"}
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await simulatePaymentAction({ orderId, outcome: o.value }).catch(() => ({ ok: false as const, error: t("Try again.") }));
                if (result.ok) router.push(`/customer/payments/${orderId}`);
                else setError(result.error);
              })
            }
          >
            {t(o.label)}
          </Button>
        ))}
      </div>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
    </div>
  );
}
