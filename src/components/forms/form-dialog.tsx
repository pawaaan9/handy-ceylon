"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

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
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

type Controls = {
  /** Closes without asking, once the form was accepted. */
  close: () => void;
  /** While a form is being sent, nothing closes the pop-up. */
  setBusy: (busy: boolean) => void;
  /** Shows the latest page when the pop-up closes. Refreshing straight away could take the form, and its error, off the page. */
  refreshOnClose: () => void;
};

const FormDialogContext = createContext<Controls | null>(null);

/** The pop-up a form is in, or null when it's part of the page. */
export const useFormDialog = () => useContext(FormDialogContext);

const sizes = { default: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-3xl" };

/**
 * A button that opens a form in a pop-up. The form mounts each time it opens,
 * so it starts from the latest values with a new submission key. Closing it
 * with something typed asks first.
 */
export function FormDialog({
  trigger,
  title,
  description,
  size = "default",
  children,
}: {
  /** The button that opens it. */
  trigger: React.ReactElement;
  title: string;
  description?: React.ReactNode;
  size?: keyof typeof sizes;
  /** The form, ending in a FormDialogFooter. */
  children: React.ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const changed = useRef(false);
  const busy = useRef(false);
  const stale = useRef(false);

  // Next.js keeps pages it navigates away from: without this, the pop-up would still be open on return.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setAsking(false);
    },
    [],
  );

  const controls = useMemo<Controls>(
    () => ({
      close: () => setOpen(false),
      setBusy: (value) => {
        busy.current = value;
      },
      refreshOnClose: () => {
        stale.current = true;
      },
    }),
    [],
  );

  function discard() {
    setAsking(false);
    setOpen(false);
    if (stale.current) router.refresh();
  }

  function onOpenChange(next: boolean) {
    if (next) {
      changed.current = busy.current = stale.current = false;
      setOpen(true);
    } else if (!busy.current) {
      if (changed.current) setAsking(true);
      else discard();
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogTrigger asChild>{trigger}</DialogTrigger>
        <DialogContent
          className={sizes[size]}
          {...(description ? {} : { "aria-describedby": undefined })}
          // A stray click beside the pop-up shouldn't cost anyone what they typed.
          onInteractOutside={(event) => {
            if (changed.current || busy.current) event.preventDefault();
          }}
        >
          <div className="space-y-0.5 border-b py-4 pr-14 pl-5 sm:pl-6">
            <DialogTitle className="break-words">{title}</DialogTitle>
            {description ? (
              <DialogDescription asChild>
                <div>{description}</div>
              </DialogDescription>
            ) : null}
          </div>
          <div
            className="min-h-0 overflow-y-auto overscroll-contain px-5 pt-5 sm:px-6"
            onInput={() => {
              changed.current = true;
            }}
            // Tick boxes, and buttons that add or remove a line, don't fire an input event.
            // Caught on the way down, because a tick box stops its click from coming back up.
            onClickCapture={(event) => {
              if ((event.target as HTMLElement).closest("[role=checkbox], button[type=button]:not([data-dialog-close])")) changed.current = true;
            }}
          >
            <FormDialogContext value={controls}>{children}</FormDialogContext>
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Close without saving?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("What you entered will be lost.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Keep editing")}</AlertDialogCancel>
            <Button variant="destructive" onClick={discard}>
              {t("Close without saving")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** The buttons under a form. In a pop-up they stay in view while a long form scrolls. */
export function FormDialogFooter({
  pending,
  disabled = false,
  destructive = false,
  children,
}: {
  pending: boolean;
  disabled?: boolean;
  destructive?: boolean;
  /** What the submit button says. */
  children: React.ReactNode;
}) {
  const t = useT();
  const dialog = useFormDialog();
  useEffect(() => dialog?.setBusy(pending), [dialog, pending]);
  const submit = (
    <Button type="submit" size="lg" variant={destructive ? "destructive" : "default"} disabled={pending || disabled} aria-busy={pending}>
      {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
      {children}
    </Button>
  );
  if (!dialog) return <div className="flex flex-wrap gap-2">{submit}</div>;
  return (
    <div
      className={cn(
        "sticky bottom-0 z-10 -mx-5 mt-5 flex flex-col-reverse gap-2 border-t bg-popover px-5 py-4 sm:-mx-6 sm:flex-row sm:justify-end sm:px-6",
        // A plain confirmation has no fields above its buttons.
        "first:-mt-5 first:border-t-0",
      )}
    >
      <DialogClose asChild>
        <Button type="button" size="lg" variant="outline" disabled={pending} data-dialog-close>
          {t("Close")}
        </Button>
      </DialogClose>
      {submit}
    </div>
  );
}
