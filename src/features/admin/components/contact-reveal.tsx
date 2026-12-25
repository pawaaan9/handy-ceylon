"use client";

import { Eye, Mail, MapPin, Phone } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { runFormAction } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "#i18n";

import { contactReasons } from "../schemas";
import { revealContactAction } from "../server/actions";
import type { MaskedContact, RevealedContact } from "../server/people";

/**
 * Contact details stay masked until an administrator says why they need
 * them. The full details come from the server, which records the request, and
 * are gone again when the page is left.
 */
export function ContactReveal({
  type,
  id,
  contact,
  what,
}: {
  type: "customer" | "technician" | "application" | "request";
  id: string;
  contact: MaskedContact;
  /** Named on the button, e.g. "contact details and address". */
  what?: string;
}) {
  const t = useT();
  const reasonId = useId();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useState<RevealedContact | null>(null);
  const [error, setError] = useState<string | null>(null);

  function reveal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason");
    setError(null);
    startTransition(async () => {
      const result = await runFormAction(revealContactAction, { type, id, reason });
      if (result.ok) setShown(result.data);
      else setError(result.fieldErrors?.reason ?? result.error);
    });
  }

  return (
    <div className="space-y-3 text-sm text-muted-foreground">
      <div className="space-y-2" aria-live="polite">
        <Line icon={Mail} label={t("Email")}>{(shown ?? contact).email ?? t("No email address")}</Line>
        <Line icon={Phone} label={t("Mobile")}>{(shown ?? contact).phoneNumber ?? t("No mobile number")}</Line>
        {shown?.address ? (
          <Line icon={MapPin} label={t("Address")}>
            {shown.address.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </Line>
        ) : null}
        {shown?.accessInstructions ? <p className="border-t pt-2 break-words whitespace-pre-line">{shown.accessInstructions}</p> : null}
      </div>
      {shown ? null : (
        <form onSubmit={reveal} className="space-y-2 border-t pt-3">
          <label htmlFor={reasonId} className="block font-medium text-foreground">
            {t("Why do you need the {what}?", { what: what ?? t("contact details") })}
          </label>
          <div className="flex flex-wrap gap-2">
            <div className="min-w-0 flex-1 basis-48">
              <NativeSelect id={reasonId} name="reason" defaultValue="">
                <option value="">{t("Choose a reason")}</option>
                {Object.entries(contactReasons).map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button type="submit" size="lg" variant="outline" disabled={pending}>
              {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Eye data-icon="inline-start" aria-hidden="true" />}
              {t("Show")}
            </Button>
          </div>
          {error ? <FormAlert tone="error">{error}</FormAlert> : null}
          <p className="text-xs">{t("Showing them is recorded in the audit log with your name.")}</p>
        </form>
      )}
    </div>
  );
}

function Line({ icon: Icon, label, children }: { icon: typeof Mail; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 break-words">
        <span className="sr-only">{label}: </span>
        {children}
      </div>
    </div>
  );
}
