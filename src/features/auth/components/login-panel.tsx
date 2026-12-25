"use client";

import { useState } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { SwitchRow } from "@/components/ui/switch";
import { useT } from "#i18n";

import { OrDivider } from "./auth-shell";
import { GoogleButton } from "./google-button";
import { LoginForm } from "./login-form";
import { MethodTabs, type AuthMethod } from "./method-tabs";
import { PhoneAuthForm } from "./phone-auth-form";

export function LoginPanel({ next, notice }: { next: string | null; notice: string | null }) {
  const t = useT();
  const [method, setMethod] = useState<AuthMethod>("email");
  const [remember, setRemember] = useState(false);

  return (
    <div className="space-y-6">
      {notice ? <FormAlert tone="info">{notice}</FormAlert> : null}
      <GoogleButton label={t("Log in with Google")} next={next} remember={remember} />
      <OrDivider />
      <MethodTabs value={method} onChange={setMethod} />
      <div role="tabpanel" id={`panel-${method}`} aria-labelledby={`method-${method}`}>
        {method === "email" ? (
          <LoginForm next={next} remember={remember} />
        ) : (
          <PhoneAuthForm next={next} remember={remember} />
        )}
      </div>
      <SwitchRow
        id="remember"
        label={t("Keep me signed in for 14 days")}
        checked={remember}
        onChange={(event) => setRemember(event.target.checked)}
      />
    </div>
  );
}
