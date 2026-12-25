"use client";

import { useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "#i18n";

import { sendTestEmailAction } from "../server/actions";

/** Sends one real email to the administrator's own address and shows what the server answered. */
export function TestEmailButton() {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-3">
      <Button
        type="button"
        variant="outline"
        size="lg"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const r = await sendTestEmailAction().catch(() => ({ ok: false as const, error: t("We couldn't reach Handy Ceylon. Try again.") }));
            setResult(
              r.ok
                ? { ok: true, text: t("Your email server accepted the test. Check your inbox, and the spam folder.") }
                : { ok: false, text: r.error },
            );
          })
        }
      >
        {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
        {t("Send a test email to me")}
      </Button>
      {result ? <FormAlert tone={result.ok ? "success" : "error"}>{result.text}</FormAlert> : null}
    </div>
  );
}
