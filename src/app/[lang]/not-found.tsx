import { ArrowLeft, SearchX } from "lucide-react";
import Link from "next/link";

import { StatusMessage } from "@/components/feedback/status-message";
import { Button } from "@/components/ui/button";
import { useT } from "#i18n";

export default function NotFound() {
  const t = useT();
  return (
    <main className="flex flex-1 items-center justify-center">
      <StatusMessage
        icon={SearchX}
        title={t("Page not found")}
        description={t("The page you're looking for doesn't exist or has moved.")}
      >
        <Button asChild size="xl">
          <Link href="/">
            <ArrowLeft data-icon="inline-start" aria-hidden="true" />
            {t("Back to home")}
          </Link>
        </Button>
      </StatusMessage>
    </main>
  );
}
