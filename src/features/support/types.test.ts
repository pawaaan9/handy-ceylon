import { describe, expect, it } from "vitest";

import { canTransition } from "@/lib/state-machine";

import { adminResolutions, caseResolutions, caseStatuses, caseTransitions, openCaseStatuses } from "./types";

describe("support case statuses", () => {
  it("only administrators reopen, and technicians never move a case", () => {
    for (const from of caseStatuses) {
      for (const to of caseStatuses) expect(canTransition(caseTransitions, from, to, "technician"), `${from} → ${to}`).toBe(false);
    }
    expect(caseTransitions.filter((t) => t.from === "resolved")).toEqual([{ from: "resolved", to: "investigating", actors: ["admin"] }]);
  });

  it("every open status can be resolved", () => {
    expect(openCaseStatuses).toEqual(caseStatuses.filter((s) => s !== "resolved"));
    for (const from of openCaseStatuses) expect(canTransition(caseTransitions, from, "resolved", "admin")).toBe(true);
  });

  it("administrators can't choose outcomes that only the job or the customer can cause", () => {
    expect(caseResolutions.filter((r) => !(adminResolutions as readonly string[]).includes(r))).toEqual([
      "customer_confirmed",
      "job_completed",
      "job_cancelled",
      "withdrawn",
    ]);
  });
});
