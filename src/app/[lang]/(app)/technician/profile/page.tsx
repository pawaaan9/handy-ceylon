import { BadgeCheck, MailWarning, Star } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Facts } from "@/components/app-shell/facts";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { formatPhone } from "@/features/addresses/format";
import { authRoutes } from "@/features/auth/redirects";
import { requireRole } from "@/features/auth/server/dal";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { EditAbout, EditContact, EditCredentials, EditServices, type CategoryOption } from "@/features/technicians/components/profile-forms";
import { ProfileDocuments } from "@/features/technicians/components/profile-documents";
import { CompletionCard, VerificationBadge, VerificationPanel } from "@/features/technicians/components/workspace-ui";
import { getTechnicianProfileView, signDocumentLinks } from "@/features/technicians/server/workspace";
import { AvatarUploader } from "@/features/users/components/avatar-uploader";
import { languageLabels } from "@/features/technicians/types";
import { formatLkr, formatLocalMobile } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Profile and services") };
}

export default function TechnicianProfilePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianProfileContent />
    </Suspense>
  );
}

async function TechnicianProfileContent() {
  const t = await getT();
  const user = await requireRole(["technician"], { from: "/technician/profile" });
  let profile;
  try {
    profile = await getTechnicianProfileView(user.uid);
  } catch (error) {
    console.error("[technician] profile failed to load", error);
    return <FormAlert tone="error">{t("We couldn't load your profile. Refresh the page to try again.")}</FormAlert>;
  }
  if (!profile) {
    return (
      <FormAlert tone="error" title={t("Technician profile not found")}>
        {t("Contact Handy Ceylon support.")}
      </FormAlert>
    );
  }

  const [catalogue, documents, applicationDocuments] = await Promise.all([
    getCatalogue(),
    signDocumentLinks(profile.documents.map((d) => d.path)),
    signDocumentLinks(profile.applicationDocuments.map((d) => d.path)),
  ]);
  const categories: CategoryOption[] =
    catalogue.status === "ok"
      ? catalogue.catalogue.categories.map((c) => ({
          id: c.id,
          name: c.name,
          services: catalogue.catalogue.services
            .filter((s) => s.categoryId === c.id)
            .map((s) => ({ id: s.id, name: s.name })),
        }))
      : [];
  const activeCategoryIds = new Set(categories.map((c) => c.id));
  const chosenServiceIds = Object.values(profile.servicesByCategory).flat();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={t("Profile and services")}
        description={t("What customers see when they compare technicians, and what decides which requests reach you.")}
        actions={<VerificationBadge status={profile.verificationStatus} />}
      />

      <div className="grid grid-cols-1 gap-5 md:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-5">
          <VerificationPanel status={profile.verificationStatus} approvedAt={profile.approvedAt} suspension={profile.suspension} />
          <section aria-label={t("Track record")} className="flex flex-1 flex-wrap content-center gap-x-6 gap-y-2 rounded-lg border bg-card px-5 py-4 text-sm">
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <BadgeCheck className="size-4 text-primary" aria-hidden="true" />
              {t.n(profile.completedJobs, "{n} completed job on Handy Ceylon", "{n} completed jobs on Handy Ceylon")}
            </span>
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <Star className="size-4 text-clay" aria-hidden="true" />
              {profile.ratingCount > 0
                ? t.n(profile.ratingCount, "{ratingAverage} from {n} review", "{ratingAverage} from {n} reviews", { ratingAverage: profile.ratingAverage.toFixed(1) })
                : t("No reviews yet — ratings come only from customers after completed jobs")}
            </span>
          </section>
        </div>
        <CompletionCard {...profile.completion} />
      </div>

      <Panel
        title={t("Personal and contact details")}
        description={t("Your photo and name are shown to customers.")}
        action={<EditContact defaultValues={{ fullName: profile.displayName, phoneNumber: formatLocalMobile(profile.phoneNumber) }} />}
      >
        <div id="details" className="scroll-mt-24 space-y-6">
          <AvatarUploader uid={user.uid} name={profile.displayName} photoURL={profile.photoURL} removable={false} />
          <div className="flex flex-col gap-2 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">{t("Email address")}</p>
              <p className="text-sm break-all text-muted-foreground">{user.email ?? t("No email")}</p>
            </div>
            {user.emailVerified ? (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-success">
                <BadgeCheck className="size-4" aria-hidden="true" />{" "}{t("Verified")}
              </span>
            ) : (
              <Link href={authRoutes.verifyEmail} className="inline-flex items-center gap-1.5 text-sm font-medium text-urgent hover:underline">
                <MailWarning className="size-4" aria-hidden="true" />{" "}{t("Verify email")}
              </Link>
            )}
          </div>
          <div className="border-t pt-5">
            <Facts
              items={[
                [t("Full name"), profile.displayName],
                [t("Mobile number"), profile.phoneNumber ? formatPhone(profile.phoneNumber) : t("Not added")],
              ]}
            />
          </div>
        </div>
      </Panel>

      <Panel
        title={t("About you")}
        description={t("Biography, experience, home base and languages.")}
        action={<EditAbout
            defaultValues={{
              bio: profile.bio,
              yearsOfExperience: profile.yearsOfExperience,
              district: profile.district,
              city: profile.city,
              languages: profile.languages,
              skills: profile.skills.join(", "),
            }}
          />}
      >
        <div id="about" className="scroll-mt-24 space-y-4">
          <p className="text-sm break-words whitespace-pre-line text-foreground">{profile.bio || t("No biography yet.")}</p>
          <Facts
            items={[
              [t("Experience"), t.n(profile.yearsOfExperience, "{n} year", "{n} years")],
              [t("Home base"), [profile.city, profile.district && t(profile.district)].filter(Boolean).join(", ") || t("Not added")],
              [t("Languages"), profile.languages.map((l) => t(languageLabels[l])).join(", ") || t("Not added")],
              [t("Skills"), profile.skills.join(", ") || t("Not added")],
            ]}
          />
        </div>
      </Panel>

      <Panel
        title={t("Services and service area")}
        description={t("Requests are matched on these categories, services and districts.")}
        action={categories.length > 0 ? (
            <EditServices
              categories={categories}
              defaultValues={{
                // Categories switched off since are dropped; saving removes them.
                categoryIds: profile.categoryIds.filter((id) => activeCategoryIds.has(id)),
                serviceIds: chosenServiceIds,
                serviceDistricts: profile.serviceDistricts,
                travelRadiusKm: profile.travelRadiusKm ?? "",
                baseVisitFeeLkr: profile.baseVisitFeeLkr ?? "",
              }}
            />
          ) : undefined}
      >
        <div id="services" className="scroll-mt-24">
          {categories.length === 0 ? (
            <FormAlert tone="error">{t("The service list couldn't load. Refresh the page to edit your services.")}</FormAlert>
          ) : (
            <Facts
              items={[
                ...categories
                  .filter((c) => profile.categoryIds.includes(c.id))
                  .map((c): [string, string] => [
                    c.name,
                    c.services.filter((s) => chosenServiceIds.includes(s.id)).map((s) => s.name).join(", ") || t("All services"),
                  ]),
                [t("Districts"), profile.serviceDistricts.map((d) => t(d)).join(", ") || t("Not added")],
                [t("Travel radius"), profile.travelRadiusKm ? t("{travelRadiusKm} km", { travelRadiusKm: profile.travelRadiusKm }) : t("Not set")],
                [t("Usual visit fee"), profile.baseVisitFeeLkr === null ? t("Not set") : profile.baseVisitFeeLkr === 0 ? t("Free") : formatLkr(profile.baseVisitFeeLkr)],
              ]}
            />
          )}
        </div>
      </Panel>

      <Panel
        title={t("Qualifications and certifications")}
        action={<EditCredentials
            defaultValues={{
              qualifications: profile.qualifications ?? "",
              certifications: profile.certifications.map((c) => ({
                name: c.name,
                issuer: c.issuer ?? "",
                year: c.year ?? "",
              })),
            }}
          />}
      >
        <div id="credentials" className="scroll-mt-24 space-y-4 text-sm">
          <p className="break-words whitespace-pre-line text-foreground">{profile.qualifications || t("No qualifications added.")}</p>
          {profile.certifications.length > 0 ? (
            <ul className="divide-y border-t">
              {profile.certifications.map((c, i) => (
                <li key={i} className="py-2.5 last:pb-0">
                  <span className="font-medium text-foreground">{t(c.name)}</span>
                  <span className="text-muted-foreground">{[c.issuer, c.year].filter(Boolean).map((x) => ` · ${x}`).join("")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">{t("No certifications added.")}</p>
          )}
        </div>
      </Panel>

      <Panel title={t("Supporting documents")}>
        <ProfileDocuments uid={user.uid} documents={documents} applicationDocuments={applicationDocuments} />
      </Panel>
    </div>
  );
}
