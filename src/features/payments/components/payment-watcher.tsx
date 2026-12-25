"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "#i18n";

import { refreshPaymentAction } from "../server/actions";

const EVERY_MS = 5_000;
const MAX_CHECKS = 24;

/** Re-reads a pending payment for two minutes, then leaves it to the button. */
export function PaymentWatcher({ orderId }: { orderId: string }) {
  const t = useT();
  const router = useRouter();
  const checks = useRef(0);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(() => {
    startTransition(async () => {
      const result = await refreshPaymentAction({ orderId }).catch(() => ({ ok: false as const, error: t("We couldn't check just now. Try again.") }));
      setError(result.ok ? null : result.error);
      router.refresh();
    });
  }, [orderId, router, t]);

  useEffect(() => {
    const timer = setInterval(() => {
      checks.current += 1;
      if (checks.current >= MAX_CHECKS) clearInterval(timer);
      check();
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [check]);

  return (
    <div className="space-y-3">
      <Button variant="outline" size="lg" onClick={check} disabled={pending}>
        {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <RefreshCw data-icon="inline-start" aria-hidden="true" />}
        {t("Check again")}
      </Button>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
    </div>
  );
}
