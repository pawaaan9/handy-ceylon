import { timeSlotLabels } from "@/features/requests/types";
import { english, type Translator } from "@/i18n/translate";
import { formatDate } from "@/lib/format";

import type { VisitSlot } from "../schemas";

export function formatVisitSlot(slot: VisitSlot, t: Translator = english): string {
  return `${formatDate(`${slot.date}T12:00:00+05:30`, t.locale)}, ${t(timeSlotLabels[slot.timeSlot])}`;
}
