"use client";

import { Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { formatLkr } from "@/lib/format";
import { useT } from "#i18n";

import { startCheckoutAction } from "../server/actions";

/** Opens the provider's hosted page with the order the server built and signed. */
export function PayButton({ bookingId, amountLkr }: { bookingId: string; amountLkr: number }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pay() {
    setError(null);
    startTransition(async () => {
      const result = await startCheckoutAction({ bookingId, expectedAmountLkr: amountLkr }).catch(() => ({
        ok: false as const,
        error: t("We couldn't reach Handy Ceylon. You haven't been charged. Try again."),
      }));
      if (!result.ok) {
        setError(result.error);
        router.refresh(); // the amount or status may have changed
        return;
      }
      setLeaving(true);
      const { url, method, fields } = result.data;
      if (method === "GET") {
        router.push(url);
        return;
      }
      const form = document.createElement("form");
      form.method = "post";
      form.action = url;
      for (const [name, value] of Object.entries(fields)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.append(input);
      }
      document.body.append(form);
      form.submit();
    });
  }

  const busy = pending || leaving;
  return (
    <div className="space-y-3">
      <Button size="lg" onClick={pay} disabled={busy} className="max-[22rem]:h-auto max-[22rem]:py-2 max-[22rem]:whitespace-normal">
        {busy ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Lock data-icon="inline-start" aria-hidden="true" />}
        {leaving ? t("Opening secure payment page…") : t("Pay {amount} online", { amount: formatLkr(amountLkr) })}
      </Button>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
    </div>
  );
}
