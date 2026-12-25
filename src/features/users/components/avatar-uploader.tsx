"use client";

import { Camera, Crop, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useId, useLayoutEffect, useRef, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useClientAuth } from "@/features/auth/components/firebase-auth-provider";
import { storagePaths } from "@/lib/firestore/collections";
import { initials } from "@/lib/format";
import { safeObjectName, uploadFile } from "@/lib/firebase/upload";
import { useT } from "#i18n";

import { removeProfilePhotoAction, setProfilePhotoAction } from "../server/actions";
import { PhotoCropDialog } from "./photo-crop-dialog";

const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
/** What's uploaded is the cropped photo, which is far smaller than this. */
const MAX_MB = 20;

async function savedPhoto(): Promise<Blob> {
  const response = await fetch("/api/profile-photo");
  if (!response.ok) throw new Error("The photo couldn't be opened.");
  return response.blob();
}

export function AvatarUploader({
  uid,
  name,
  photoURL,
  removable = true,
  onChange,
}: {
  uid: string;
  name: string;
  photoURL: string | null;
  /** False for technicians, whose customers rely on the photo. The server refuses too. */
  removable?: boolean;
  onChange?: (url: string | null) => void;
}) {
  const t = useT();
  const router = useRouter();
  const clientAuth = useClientAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const cropRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(photoURL);
  const [cropping, setCropping] = useState(false);
  /** The photo being cropped, or null for the one on the account. */
  const [chosen, setChosen] = useState<File | null>(null);
  /** The saved photo as it was before cropping, so cropping it again can bring back what was left out. */
  const [original, setOriginal] = useState<File | null>(null);
  const getPhoto = useCallback(async () => chosen ?? (await savedPhoto()), [chosen]);
  const [asking, setAsking] = useState(false);
  const [removing, startRemoving] = useTransition();

  // Next.js keeps pages it navigates away from: without this, a pop-up would still be open on return.
  useLayoutEffect(
    () => () => {
      setCropping(false);
      setAsking(false);
    },
    [],
  );

  function crop(photo: File | null) {
    setError(null);
    setChosen(photo);
    setCropping(true);
  }

  function onFile(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    if (!ACCEPT.includes(file.type)) return setError(t("Use a JPG, PNG or WebP image."));
    if (file.size > MAX_MB * 1024 * 1024) return setError(t("The image must be smaller than {MAX_MB} MB.", { MAX_MB }));
    crop(file);
  }

  function changed(url: string | null) {
    setPreview(url);
    onChange?.(url);
    router.refresh();
  }

  async function save(photo: File, onProgress: (percent: number) => void, signal: AbortSignal) {
    const path = await uploadFile(`${storagePaths.avatarPrefix(uid)}${safeObjectName(photo)}`, photo, onProgress, signal);
    signal.throwIfAborted();
    const result = await setProfilePhotoAction(path);
    if (!result.ok) return result.error;
    setOriginal(chosen);
    setCropping(false);
    changed(result.data.photoURL);
    return null;
  }

  function remove() {
    startRemoving(async () => {
      const result = await removeProfilePhotoAction().catch(() => null);
      setAsking(false);
      if (!result?.ok) return setError(result?.error ?? t("The photo couldn't be removed. Please try again."));
      setError(null);
      setOriginal(null);
      changed(null);
    });
  }

  const ready = clientAuth.status === "ready";
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <Avatar className="size-20 border">
          {preview ? <AvatarImage src={preview} alt="" className="object-cover" /> : null}
          <AvatarFallback className="bg-brand-soft text-lg font-semibold text-primary">
            {initials(name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 space-y-1.5">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              ref={chooseRef}
              type="button"
              variant="outline"
              size="lg"
              disabled={!ready}
              onClick={() => inputRef.current?.click()}
              aria-describedby={hintId}
            >
              <Camera data-icon="inline-start" aria-hidden="true" />
              {preview ? t("Change photo") : t("Upload photo")}
            </Button>
            {preview ? (
              <Button ref={cropRef} type="button" variant="outline" size="lg" disabled={!ready} onClick={() => crop(original)}>
                <Crop data-icon="inline-start" aria-hidden="true" />{" "}{t("Crop")}
              </Button>
            ) : null}
            {preview && removable ? (
              <Button ref={removeRef} type="button" variant="destructive" size="lg" onClick={() => setAsking(true)}>
                <Trash2 data-icon="inline-start" aria-hidden="true" />{" "}{t("Remove")}
              </Button>
            ) : null}
          </div>
          <p id={hintId} className="text-xs text-muted-foreground">
            {t("JPG, PNG or WebP, up to {MAX_MB} MB.", { MAX_MB })}
            {preview && !removable ? ` ${t("Customers rely on your photo, so it can be changed but not removed.")}` : null}
          </p>
        </div>
      </div>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      {clientAuth.status === "error" ? <FormAlert tone="error">{clientAuth.message}</FormAlert> : null}

      <PhotoCropDialog
        open={cropping}
        getPhoto={getPhoto}
        onClose={() => setCropping(false)}
        onSave={save}
        onCloseAutoFocus={() => (cropRef.current ?? chooseRef.current)?.focus()}
      />
      <AlertDialog open={asking} onOpenChange={(next) => (removing ? undefined : setAsking(next))}>
        {/* The Remove button goes away with the photo, so the focus moves to the one that stays. */}
        <AlertDialogContent onCloseAutoFocus={() => (removeRef.current ?? chooseRef.current)?.focus()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Remove your photo?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Your initials will be shown instead. You can add another photo at any time.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>{t("Keep photo")}</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={removing} aria-busy={removing} onClick={remove}>
              {removing ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
              {t("Remove photo")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
