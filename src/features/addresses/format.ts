import { english, type Translator } from "@/i18n/translate";
import { formatLocalMobile } from "@/lib/format";

import type { AddressView } from "./schemas";

export function addressLines(a: Pick<AddressView, "houseOrBuilding" | "street" | "city" | "district" | "postalCode">, t: Translator = english) {
  return [
    `${a.houseOrBuilding}, ${a.street}`,
    `${a.city}${a.postalCode ? ` ${a.postalCode}` : ""}`,
    t("{district} District", { district: t(a.district) }),
  ];
}

export function formatPhone(e164: string): string {
  return formatLocalMobile(e164);
}
