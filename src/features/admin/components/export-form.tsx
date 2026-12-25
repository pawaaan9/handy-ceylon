"use client";

import { Download } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "#i18n";

import { reportDescriptions, reportKinds, reportLabels, type ReportKind } from "../reports";

/** Downloads a CSV report for the dates on the page. The server records who took it and why before sending it. */
export function ExportForm({ from, to, dates }: { from: string; to: string; dates: string }) {
  const t = useT();
  const id = useId();
  const [kind, setKind] = useState<ReportKind>(reportKinds[0]);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  function download(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason");
    setResult(null);
    startTransition(async () => {
      try {
        const response = await fetch(`/api/admin/reports/${kind}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ from, to, reason }),
        });
        if (!response.ok) {
          const { error } = (await response.json().catch(() => ({}))) as { error?: string };
          setResult({ tone: "error", text: error ?? t("The report couldn't be made. Please try again.") });
          return;
        }
        const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? `${kind}.csv`;
        const url = URL.createObjectURL(await response.blob());
        const link = Object.assign(document.createElement("a"), { href: url, download: name });
        link.click();
        URL.revokeObjectURL(url);
        const rows = Number(response.headers.get("x-report-rows") ?? 0);
        setResult({ tone: "success", text: t.n(rows, "{name} has {n} row.", "{name} has {n} rows.", { name }) });
      } catch {
        setResult({ tone: "error", text: t("You seem to be offline. Check your connection and try again.") });
      }
    });
  }

  return (
    <form onSubmit={download} className="space-y-4 text-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={`${id}-kind`} className="font-medium text-foreground">
            {t("Report#finance")}
          </label>
          <NativeSelect id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>
            {reportKinds.map((k) => (
              <option key={k} value={k}>
                {t(reportLabels[k])}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-reason`} className="font-medium text-foreground">
            {t("What is it for?")}
          </label>
          <Input id={`${id}-reason`} name="reason" required minLength={5} maxLength={300} placeholder={t("December accounts")} />
        </div>
      </div>
      <p className="text-muted-foreground">
        {t("{reportDescription} Covers {dates}. Customers appear by ID only.", { reportDescription: t(reportDescriptions[kind]), dates })}
      </p>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Download data-icon="inline-start" aria-hidden="true" />}
        {t("Download CSV")}
      </Button>
      <div aria-live="polite">{result ? <FormAlert tone={result.tone}>{result.text}</FormAlert> : null}</div>
      <p className="text-xs text-muted-foreground">{t("Every download is recorded in the audit log with your name and reason.")}</p>
    </form>
  );
}
