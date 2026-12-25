"use client";

import { TranslatorContext } from "./client";
import messages from "./messages/ta.client.json";
import { createTranslator } from "./translate";

const translator = createTranslator("ta", messages);

export default function Provider({ children }: { children: React.ReactNode }) {
  return <TranslatorContext value={translator}>{children}</TranslatorContext>;
}
