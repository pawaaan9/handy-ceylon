import { describe, expect, it } from "vitest";

import { profileCompletion, type CompletionInput } from "./completion";

/** What a newly approved technician has: only what their application provided. */
const justApproved: CompletionInput = {
  photoURL: null,
  phoneNumber: "+94771234567",
  bio: "I have fixed leaking pipes and installed water heaters across Kandy for ten years.",
  yearsOfExperience: 10,
  city: "Kandy",
  categoryIds: ["plumbing"],
  serviceDistricts: ["Kandy"],
  languages: [],
  workingDays: [],
  workingHours: null,
  qualifications: null,
  certifications: [],
  documentCount: 0,
};

const complete: CompletionInput = {
  ...justApproved,
  photoURL: "https://example.test/me.jpg",
  languages: ["sinhala", "english"],
  workingDays: ["mon", "tue"],
  workingHours: { start: "08:00", end: "17:00" },
  documentCount: 1,
};

describe("profileCompletion", () => {
  it("reports each missing item and where to fix it", () => {
    const result = profileCompletion(justApproved);
    expect(result.percent).toBe(50);
    expect(result.items.filter((i) => !i.done).map((i) => [i.key, i.href])).toEqual([
      ["photo", "/technician/profile#details"],
      ["languages", "/technician/profile#about"],
      ["hours", "/technician/calendar#hours"],
      ["credentials", "/technician/profile#credentials"],
    ]);
  });

  it("reaches 100% only when every item is filled in", () => {
    expect(profileCompletion(complete).percent).toBe(100);
    expect(profileCompletion({ ...complete, workingHours: null }).percent).toBe(88);
  });

  it("counts any one of qualifications, certifications or documents as credentials", () => {
    const none = { ...complete, documentCount: 0 };
    const credentials = (input: CompletionInput) => profileCompletion(input).items.find((i) => i.key === "credentials")!;
    expect(credentials(none).done).toBe(false);
    expect(credentials({ ...none, qualifications: "  " }).done).toBe(false);
    expect(credentials({ ...none, qualifications: "NVQ Level 4 plumbing" }).done).toBe(true);
    expect(credentials({ ...none, certifications: [{ name: "Gas safe", issuer: null, year: null }] }).done).toBe(true);
  });

  it("needs a real biography, not a placeholder", () => {
    const bio = (text: string) => profileCompletion({ ...complete, bio: text }).items.find((i) => i.key === "bio")!.done;
    expect(bio("Plumber")).toBe(false);
    expect(bio(`   ${"x".repeat(49)}   `)).toBe(false);
    expect(bio("x".repeat(50))).toBe(true);
  });
});
