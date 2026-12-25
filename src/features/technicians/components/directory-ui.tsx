import { BadgeCheck, Briefcase, CalendarCheck, Languages, MapPin, Radio, Star } from "lucide-react";
import Link from "next/link";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { sriLankaDistricts } from "@/features/bookings/schemas";
import { addDays, colomboToday } from "@/lib/dates";
import { formatLkr, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Translator } from "@/i18n/translate";
import { useT } from "#i18n";

import { DIRECTORY_DATE_DAYS, type DirectoryFilters } from "../directory";
import type { DirectoryTechnicianView } from "../server/directory";
import { languageLabels, shortWeekdayLabels, weekdays } from "../types";

export type CatalogueNames = {
  category: (id: string) => string;
  service: (id: string) => string;
};

/** "Plumbing (Leak repair, Drain cleaning) · Electrical" — every service a technician offers. */
export function servicesSummary(tech: DirectoryTechnicianView, names: CatalogueNames, t: Translator, onlyCategory?: string | null): string {
  return tech.categoryIds
    .filter((c) => !onlyCategory || c === onlyCategory)
    .map((c) => {
      const chosen = tech.servicesByCategory[c] ?? [];
      return chosen.length ? `${names.category(c)} (${chosen.map(names.service).join(", ")})` : t("{category} — all services", { category: names.category(c) });
    })
    .join(" · ");
}

export function RatingSummary({ tech, className }: { tech: Pick<DirectoryTechnicianView, "ratingAverage" | "ratingCount">; className?: string }) {
  const t = useT();
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <Star className="size-4 text-clay" aria-hidden="true" />
      {tech.ratingCount > 0
        ? t.n(tech.ratingCount, "{ratingAverage} from {n} review", "{ratingAverage} from {n} reviews", { ratingAverage: tech.ratingAverage.toFixed(1) })
        : t("No reviews yet")}
    </span>
  );
}

export function scheduleSummary(tech: Pick<DirectoryTechnicianView, "workingDays" | "workingHours">, t: Translator): string {
  if (tech.workingDays.length === 0) return t("Working hours not set yet");
  const days = weekdays.filter((d) => tech.workingDays.includes(d)).map((d) => t(shortWeekdayLabels[d])).join(", ");
  return tech.workingHours ? `${days}, ${tech.workingHours.start}–${tech.workingHours.end}` : days;
}

export function TechnicianAvatar({ tech, size = "md" }: { tech: Pick<DirectoryTechnicianView, "photoURL" | "displayName">; size?: "md" | "lg" }) {
  return (
    <Avatar className={cn("shrink-0 border bg-card", size === "lg" ? "size-20" : "size-14")}>
      {tech.photoURL ? <AvatarImage src={tech.photoURL} alt="" className="object-cover" /> : null}
      <AvatarFallback className="bg-brand-soft text-lg font-semibold text-primary">{initials(tech.displayName)}</AvatarFallback>
    </Avatar>
  );
}

export function VerifiedBadge() {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-success/10 px-2.5 py-0.5 text-xs font-semibold text-success">
      <BadgeCheck className="size-3.5" aria-hidden="true" />
      {t("Verified by Handy Ceylon")}
    </span>
  );
}

/** One directory result. `compareName` adds a "Compare" checkbox for the surrounding compare form. */
export function DirectoryCard({
  tech,
  names,
  filters,
  compareName,
}: {
  tech: DirectoryTechnicianView;
  names: CatalogueNames;
  filters: DirectoryFilters;
  compareName?: string;
}) {
  const t = useT();
  const profileHref = `/customer/technicians/${tech.uid}`;
  return (
    <article className="rounded-lg border bg-card p-4 sm:p-5" aria-labelledby={`tech-${tech.uid}`}>
      <div className="flex gap-4">
        <TechnicianAvatar tech={tech} />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`tech-${tech.uid}`} className="text-base font-semibold text-foreground">
              <Link href={profileHref} className="hover:underline">
                {tech.displayName}
              </Link>
            </h2>
            <VerifiedBadge />
            {tech.online ? (
              <span className="inline-flex items-center gap-1 rounded-sm bg-urgent-soft px-2.5 py-0.5 text-xs font-semibold text-urgent">
                <Radio className="size-3.5" aria-hidden="true" />
                {t("Online for urgent jobs")}
              </span>
            ) : null}
          </div>
          <p className="text-sm text-foreground">{servicesSummary(tech, names, t, filters.categoryId)}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
            <RatingSummary tech={tech} />
            <span className="inline-flex items-center gap-1.5">
              <Briefcase className="size-4" aria-hidden="true" />
              {t("{yearsOfExperience} years’ experience · {value}", { yearsOfExperience: tech.yearsOfExperience, value: tech.completedJobs > 0 ? t.n(tech.completedJobs, "{n} job completed", "{n} jobs completed") : t("No jobs completed here yet") })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden="true" />
              {t.n(tech.serviceDistricts.length, "Based in {city}, {district} · serves {n} district", "Based in {city}, {district} · serves {n} districts", { city: tech.city, district: t(tech.district) })}
            </span>
            {tech.languages.length ? (
              <span className="inline-flex items-center gap-1.5">
                <Languages className="size-4" aria-hidden="true" />
                {tech.languages.map((l) => t(languageLabels[l])).join(", ")}
              </span>
            ) : null}
            {filters.date ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarCheck className="size-4" aria-hidden="true" />
                {t("Scheduled to work that day")}
              </span>
            ) : null}
          </div>
          {tech.baseVisitFeeLkr !== null ? (
            <p className="text-sm text-muted-foreground">
              {t("Usual visit fee {baseVisitFee} — their offer states the actual fee.", { baseVisitFee: tech.baseVisitFeeLkr > 0 ? formatLkr(tech.baseVisitFeeLkr) : t("free") })}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button asChild variant="outline" size="sm">
              <Link href={profileHref}>{t("View profile")}</Link>
            </Button>
            {compareName ? (
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                <Switch name={compareName} value={tech.uid} />
                {t("Compare")}
              </label>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}

type Option = { id: string; name: string; categoryId?: string };

/** The directory's filters: a GET form, so it works without JavaScript and results are linkable. */
export function DirectoryFilterForm({
  action,
  filters,
  categories,
  services,
}: {
  action: string;
  filters: DirectoryFilters;
  categories: Option[];
  services: Option[];
}) {
  const t = useT();
  const today = colomboToday();
  const shown = filters.categoryId ? services.filter((s) => s.categoryId === filters.categoryId) : [];
  const active = Object.values(filters).some(Boolean);
  return (
    <form method="get" action={action} className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3">
      <Labelled id="dir-category" label={t("Service category")}>
        <NativeSelect id="dir-category" name="category" defaultValue={filters.categoryId ?? ""}>
          <option value="">{t("Any category")}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {t(c.name)}
            </option>
          ))}
        </NativeSelect>
      </Labelled>
      <Labelled id="dir-service" label={t("Specific service")}>
        <NativeSelect id="dir-service" name="service" defaultValue={filters.serviceId ?? ""} disabled={!filters.categoryId}>
          <option value="">{filters.categoryId ? t("Any service") : t("Choose a category and apply first")}</option>
          {shown.map((s) => (
            <option key={s.id} value={s.id}>
              {t(s.name)}
            </option>
          ))}
        </NativeSelect>
      </Labelled>
      <Labelled id="dir-area" label={t("Serves district")}>
        <NativeSelect id="dir-area" name="area" defaultValue={filters.area ?? ""}>
          <option value="">{t("Any district")}</option>
          {sriLankaDistricts.map((d) => (
            <option key={d} value={d}>
              {t(d)}
            </option>
          ))}
        </NativeSelect>
      </Labelled>
      <Labelled id="dir-base" label={t("Based in")}>
        <NativeSelect id="dir-base" name="base" defaultValue={filters.base ?? ""}>
          <option value="">{t("Anywhere")}</option>
          {sriLankaDistricts.map((d) => (
            <option key={d} value={d}>
              {t(d)}
            </option>
          ))}
        </NativeSelect>
      </Labelled>
      <Labelled id="dir-availability" label={t("Availability")}>
        <NativeSelect id="dir-availability" name="availability" defaultValue={filters.availability ?? ""}>
          <option value="">{t("Any")}</option>
          <option value="online">{t("Online now for urgent jobs")}</option>
        </NativeSelect>
      </Labelled>
      <Labelled id="dir-date" label={t("Works on (optional)")}>
        <Input
          id="dir-date"
          name="date"
          type="date"
          min={today}
          max={addDays(today, DIRECTORY_DATE_DAYS)}
          defaultValue={filters.date ?? ""}
        />
      </Labelled>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-3">
        <Button type="submit" size="lg">
          {t("Show technicians")}
        </Button>
        {active ? (
          <Link href={action} className="text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">
            {t("Clear filters")}
          </Link>
        ) : null}
      </div>
    </form>
  );
}

function Labelled({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
