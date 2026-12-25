"use client";

import { LogOut } from "lucide-react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "#i18n";

import { useSignOut } from "./sign-out-button";

/** Asks before ending the session. Controlled, so menus can open it from an item. */
export function LogoutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const { signOut, pending } = useSignOut();
  return (
    <AlertDialog open={open} onOpenChange={(value) => !pending && onOpenChange(value)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Log out of Handy Ceylon?")}</AlertDialogTitle>
          <AlertDialogDescription>{t("You'll need to log in again to get back to your account.")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t("Stay logged in")}</AlertDialogCancel>
          <Button variant="destructive" onClick={signOut} disabled={pending} aria-busy={pending}>
            {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <LogOut data-icon="inline-start" aria-hidden="true" />}
            {pending ? t("Logging out…") : t("Log out")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
