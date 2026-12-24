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

export const metadata: Metadata = { title: "Profile and services" };

export default function TechnicianProfilePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianProfileContent />
    </Suspense>
  );
}

async function TechnicianProfileContent() {
  const user = await requireRole(["technician"], { from: "/technician/profile" });
  let profile;
  try {
    profile = await getTechnicianProfileView(user.uid);
  } catch (error) {
    console.error("[technician] profile failed to load", error);
    return <FormAlert tone="error">We couldn&apos;t load your profile. Refresh the page to try again.</FormAlert>;
  }
  if (!profile) {
    return (
      <FormAlert tone="error" title="Technician profile not found">
        Contact Handy Ceylon support.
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
        title="Profile and services"
        description="What customers see when they compare technicians, and what decides which requests reach you."
        actions={<VerificationBadge status={profile.verificationStatus} />}
      />

      <div className="grid grid-cols-1 gap-5 md:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-5">
          <VerificationPanel status={profile.verificationStatus} approvedAt={profile.approvedAt} suspension={profile.suspension} />
          <section aria-label="Track record" className="flex flex-1 flex-wrap content-center gap-x-6 gap-y-2 rounded-lg border bg-card px-5 py-4 text-sm">
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <BadgeCheck className="size-4 text-primary" aria-hidden="true" />
              {profile.completedJobs} completed job{profile.completedJobs === 1 ? "" : "s"} on Handy Ceylon
            </span>
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <Star className="size-4 text-clay" aria-hidden="true" />
              {profile.ratingCount > 0
                ? `${profile.ratingAverage.toFixed(1)} from ${profile.ratingCount} review${profile.ratingCount === 1 ? "" : "s"}`
                : "No reviews yet — ratings come only from customers after completed jobs"}
            </span>
          </section>
        </div>
        <CompletionCard {...profile.completion} />
      </div>

      <Panel
        title="Personal and contact details"
        description="Your photo and name are shown to customers."
        action={<EditContact defaultValues={{ fullName: profile.displayName, phoneNumber: formatLocalMobile(profile.phoneNumber) }} />}
      >
        <div id="details" className="scroll-mt-24 space-y-6">
          <AvatarUploader uid={user.uid} name={profile.displayName} photoURL={profile.photoURL} removable={false} />
          <div className="flex flex-col gap-2 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">Email address</p>
              <p className="text-sm break-all text-muted-foreground">{user.email ?? "No email"}</p>
            </div>
            {user.emailVerified ? (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-success">
                <BadgeCheck className="size-4" aria-hidden="true" /> Verified
              </span>
            ) : (
              <Link href={authRoutes.verifyEmail} className="inline-flex items-center gap-1.5 text-sm font-medium text-urgent hover:underline">
                <MailWarning className="size-4" aria-hidden="true" /> Verify email
              </Link>
            )}
          </div>
          <div className="border-t pt-5">
            <Facts
              items={[
                ["Full name", profile.displayName],
                ["Mobile number", profile.phoneNumber ? formatPhone(profile.phoneNumber) : "Not added"],
              ]}
            />
          </div>
        </div>
      </Panel>

      <Panel
        title="About you"
        description="Biography, experience, home base and languages."
        action={
          <EditAbout
            defaultValues={{
              bio: profile.bio,
              yearsOfExperience: profile.yearsOfExperience,
              district: profile.district,
              city: profile.city,
              languages: profile.languages,
              skills: profile.skills.join(", "),
            }}
          />
        }
      >
        <div id="about" className="scroll-mt-24 space-y-4">
          <p className="text-sm break-words whitespace-pre-line text-foreground">{profile.bio || "No biography yet."}</p>
          <Facts
            items={[
              ["Experience", `${profile.yearsOfExperience} year${profile.yearsOfExperience === 1 ? "" : "s"}`],
              ["Home base", [profile.city, profile.district].filter(Boolean).join(", ") || "Not added"],
              ["Languages", profile.languages.map((l) => languageLabels[l]).join(", ") || "Not added"],
              ["Skills", profile.skills.join(", ") || "Not added"],
            ]}
          />
        </div>
      </Panel>

      <Panel
        title="Services and service area"
        description="Requests are matched on these categories, services and districts."
        action={
          categories.length > 0 ? (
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
          ) : undefined
        }
      >
        <div id="services" className="scroll-mt-24">
          {categories.length === 0 ? (
            <FormAlert tone="error">The service list couldn&apos;t load. Refresh the page to edit your services.</FormAlert>
          ) : (
            <Facts
              items={[
                ...categories
                  .filter((c) => profile.categoryIds.includes(c.id))
                  .map((c): [string, string] => [
                    c.name,
                    c.services.filter((s) => chosenServiceIds.includes(s.id)).map((s) => s.name).join(", ") || "All services",
                  ]),
                ["Districts", profile.serviceDistricts.join(", ") || "Not added"],
                ["Travel radius", profile.travelRadiusKm ? `${profile.travelRadiusKm} km` : "Not set"],
                ["Usual visit fee", profile.baseVisitFeeLkr === null ? "Not set" : profile.baseVisitFeeLkr === 0 ? "Free" : formatLkr(profile.baseVisitFeeLkr)],
              ]}
            />
          )}
        </div>
      </Panel>

      <Panel
        title="Qualifications and certifications"
        action={
          <EditCredentials
            defaultValues={{
              qualifications: profile.qualifications ?? "",
              certifications: profile.certifications.map((c) => ({
                name: c.name,
                issuer: c.issuer ?? "",
                year: c.year ?? "",
              })),
            }}
          />
        }
      >
        <div id="credentials" className="scroll-mt-24 space-y-4 text-sm">
          <p className="break-words whitespace-pre-line text-foreground">{profile.qualifications || "No qualifications added."}</p>
          {profile.certifications.length > 0 ? (
            <ul className="divide-y border-t">
              {profile.certifications.map((c, i) => (
                <li key={i} className="py-2.5 last:pb-0">
                  <span className="font-medium text-foreground">{c.name}</span>
                  <span className="text-muted-foreground">{[c.issuer, c.year].filter(Boolean).map((x) => ` · ${x}`).join("")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No certifications added.</p>
          )}
        </div>
      </Panel>

      <Panel title="Supporting documents">
        <ProfileDocuments uid={user.uid} documents={documents} applicationDocuments={applicationDocuments} />
      </Panel>
    </div>
  );
}
