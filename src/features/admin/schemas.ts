import { z } from "zod";

/** Why an administrator needs someone's contact details. Kept with the record of the opening. */
export const contactReasons = {
  support: "Helping with a support case",
  job: "A problem with a request or job",
  payment: "A payment or refund question",
  verification: "Checking an application or account",
  safety: "A safety concern",
} as const;
export type ContactReason = keyof typeof contactReasons;

const recordId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid record");

export const revealContactSchema = z.object({
  type: z.enum(["customer", "technician", "application", "request"]),
  id: recordId,
  reason: z.enum(Object.keys(contactReasons) as [ContactReason, ...ContactReason[]], { error: "Choose a reason" }).transform((r): string => contactReasons[r]),
});
export type RevealContactInput = z.output<typeof revealContactSchema>;
