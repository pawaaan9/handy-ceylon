"use client";

import { RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "#i18n";

import { centredCrop, cropSide, dragCrop, maxZoom, PHOTO_SIZE, turnCrop, zoomCrop, type Crop } from "../photo-crop";

/** Larger photos are shrunk to this first; phones refuse to edit very large pictures. */
const WORKING_EDGE = 3000;
/** The square is this much of the picture around it; the rest shows what's being left out. */
const FRAME = 0.8;
const VIEW = 800;

type Photo = { picture: HTMLCanvasElement; crop: Crop };
type Point = { x: number; y: number };
type Change = (picture: HTMLCanvasElement, crop: Crop) => Crop;

const withCrop = (change: Change) => (photo: Photo | null) => photo && { ...photo, crop: change(photo.picture, photo.crop) };

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("This browser can't edit photos.");
  pen.imageSmoothingQuality = "high";
  // Photos are saved as JPG, where see-through parts would turn black.
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, width, height);
  return { canvas, pen };
}

async function openPicture(file: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    // The right way up already: browsers apply the turn a camera records.
    await image.decode();
    const scale = Math.min(1, WORKING_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const { canvas, pen } = canvasOf(Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale));
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function turned({ picture, crop }: Photo): Photo {
  const { canvas, pen } = canvasOf(picture.height, picture.width);
  pen.translate(canvas.width, 0);
  pen.rotate(Math.PI / 2);
  pen.drawImage(picture, 0, 0);
  return { picture: canvas, crop: turnCrop(picture, crop) };
}

/** The chosen square as a new JPG. Nothing else in the original, such as where it was taken, is kept. */
async function cutOut({ picture, crop }: Photo): Promise<File> {
  const side = cropSide(picture, crop);
  const size = Math.max(1, Math.min(PHOTO_SIZE, Math.round(side)));
  const { canvas, pen } = canvasOf(size, size);
  pen.drawImage(picture, crop.x - side / 2, crop.y - side / 2, side, side, 0, 0, size, size);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("The photo couldn't be cropped. Please try another one.");
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}

/** A pop-up for choosing which part of a photo to keep. */
export function PhotoCropDialog({
  open,
  getPhoto,
  onClose,
  onSave,
  onCloseAutoFocus,
}: {
  open: boolean;
  /** Gets the photo to crop. Must stay the same while the pop-up is open. */
  getPhoto: () => Promise<Blob>;
  onClose: () => void;
  /** Saves the cropped photo. Returns what went wrong, if anything: the pop-up then stays open to try again. */
  onSave: (photo: File, onProgress: (percent: number) => void, signal: AbortSignal) => Promise<string | null>;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const t = useT();
  const [progress, setProgress] = useState<number | null>(null);
  const upload = useRef<AbortController | null>(null);

  async function save(photo: Photo): Promise<string | null> {
    const { signal } = (upload.current = new AbortController());
    setProgress(0);
    try {
      return await onSave(await cutOut(photo), setProgress, signal);
    } catch (error) {
      if (signal.aborted) return null;
      console.error("[profile photo]", error);
      return t("The photo couldn't be saved. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
  }

  function close() {
    // Once it's all sent, the account is being changed, which can't be called off.
    if (progress === 100) return;
    upload.current?.abort();
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent
        className="sm:max-w-md"
        // A drag that slips off the photo, or a stray click, shouldn't undo the crop.
        onInteractOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="space-y-0.5 border-b py-4 pr-14 pl-5 sm:pl-6">
          <DialogTitle>{t("Crop your photo")}</DialogTitle>
          <DialogDescription>{t("Drag to move it. Pinch or scroll to zoom.")}</DialogDescription>
        </div>
        <Cropper getPhoto={getPhoto} progress={progress} onSave={save} />
      </DialogContent>
    </Dialog>
  );
}

function Cropper({ getPhoto, progress, onSave }: { getPhoto: () => Promise<Blob>; progress: number | null; onSave: (photo: Photo) => Promise<string | null> }) {
  const t = useT();
  const hintId = useId();
  const stage = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, Point>());
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saving = progress !== null;
  const ready = photo !== null && !saving;
  const most = photo ? maxZoom(photo.picture) : 1;
  const zoom = photo?.crop.zoom ?? 1;

  useEffect(() => {
    let left = false;
    getPhoto()
      .then(openPicture)
      .then(
        (picture) => left || setPhoto({ picture, crop: centredCrop(picture) }),
        () => left || setError(t("This photo can't be opened. Please choose another one.")),
      );
    return () => {
      left = true;
    };
  }, [getPhoto, t]);

  useEffect(() => {
    const pen = view.current?.getContext("2d");
    if (!photo || !pen) return;
    const { picture, crop } = photo;
    const scale = (VIEW * FRAME) / cropSide(picture, crop);
    pen.imageSmoothingQuality = "high";
    pen.clearRect(0, 0, VIEW, VIEW);
    pen.drawImage(picture, VIEW / 2 - crop.x * scale, VIEW / 2 - crop.y * scale, picture.width * scale, picture.height * scale);
  }, [photo]);

  const change = (next: Change) => setPhoto(withCrop(next));
  const zoomBy = (times: number) => change((picture, crop) => zoomCrop(picture, crop, crop.zoom * times));

  // Scrolling over the photo zooms it. React can't stop the page from scrolling too, so this listens directly.
  useEffect(() => {
    const element = stage.current;
    if (!element || !ready) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const at = place(element, event);
      // Lines rather than pixels in some browsers.
      const amount = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      const times = Math.exp(-amount / (event.ctrlKey ? 100 : 400));
      setPhoto(withCrop((picture, crop) => zoomCrop(picture, crop, crop.zoom * times, at.x, at.y)));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [ready]);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, place(event.currentTarget, event));
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!fingers.current.has(event.pointerId)) return;
    const before = pinch([...fingers.current.values()]);
    fingers.current.set(event.pointerId, place(event.currentTarget, event));
    const after = pinch([...fingers.current.values()]);
    change((picture, crop) => {
      const moved = dragCrop(picture, crop, after.x - before.x, after.y - before.y);
      return before.spread && after.spread ? zoomCrop(picture, moved, moved.zoom * (after.spread / before.spread), after.x, after.y) : moved;
    });
  }

  const onPointerEnd = (event: React.PointerEvent) => fingers.current.delete(event.pointerId);

  function onKeyDown(event: React.KeyboardEvent) {
    const step = event.shiftKey ? 0.1 : 0.02;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (move) change((picture, crop) => dragCrop(picture, crop, move[0], move[1]));
    else if (event.key === "+" || event.key === "=") zoomBy(1.1);
    else if (event.key === "-") zoomBy(1 / 1.1);
    else return;
    event.preventDefault();
  }

  async function save() {
    if (!photo) return;
    setError(null);
    setError(await onSave(photo));
  }

  return (
    <>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
        <div
          ref={stage}
          role="application"
          aria-label={t("Photo to crop")}
          aria-describedby={hintId}
          tabIndex={0}
          onPointerDown={ready ? onPointerDown : undefined}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onKeyDown={ready ? onKeyDown : undefined}
          className="relative mx-auto aspect-square w-full max-w-[min(22rem,50dvh)] cursor-grab touch-none overflow-hidden rounded-lg bg-navy outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
        >
          <canvas ref={view} width={VIEW} height={VIEW} className="size-full" />
          {photo ? (
            <div
              data-slot="crop-frame"
              className="pointer-events-none absolute inset-[10%] rounded-lg border-2 border-white shadow-[0_0_0_999px_rgb(9_16_32/0.6)]"
              aria-hidden="true"
            >
              <span className="absolute inset-y-0 left-1/3 w-1/3 border-x border-white/35" />
              <span className="absolute inset-x-0 top-1/3 h-1/3 border-y border-white/35" />
            </div>
          ) : error ? null : (
            <div className="absolute inset-0 grid place-items-center text-navy-foreground">
              <Spinner className="size-6" aria-label={t("Opening your photo")} />
            </div>
          )}
        </div>
        <p id={hintId} className="sr-only">
          {t("Use the arrow keys to move the photo, and plus and minus to zoom.")}
        </p>

        <div className="mx-auto flex max-w-[22rem] items-center gap-1.5">
          <Button type="button" variant="ghost" size="icon-lg" aria-label={t("Zoom out")} disabled={!ready || zoom <= 1} onClick={() => zoomBy(1 / 1.25)}>
            <ZoomOut />
          </Button>
          <input
            type="range"
            aria-label={t("Zoom")}
            aria-valuetext={`${Math.round(zoom * 100)}%`}
            min={1}
            max={most}
            step={0.01}
            value={zoom}
            disabled={!ready || most === 1}
            onChange={(event) => change((picture, crop) => zoomCrop(picture, crop, Number(event.target.value)))}
            className="slider min-w-0 flex-1"
            style={{ "--filled": most > 1 ? (zoom - 1) / (most - 1) : 0 } as React.CSSProperties}
          />
          <Button type="button" variant="ghost" size="icon-lg" aria-label={t("Zoom in")} disabled={!ready || zoom >= most} onClick={() => zoomBy(1.25)}>
            <ZoomIn />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-lg"
            className="ml-1.5"
            aria-label={t("Turn the photo")}
            disabled={!ready}
            onClick={() => setPhoto((current) => current && turned(current))}
          >
            <RotateCw />
          </Button>
        </div>
        {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t bg-popover px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
        <DialogClose asChild>
          <Button type="button" size="lg" variant="outline" disabled={progress === 100}>
            {t("Cancel")}
          </Button>
        </DialogClose>
        <Button type="button" size="lg" disabled={!ready} aria-busy={saving} onClick={save}>
          {saving ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
          {saving ? t("Uploading {progress}%", { progress }) : t("Save photo")}
        </Button>
      </div>
    </>
  );
}

/** Where a pointer is, from the middle of the square, in parts of its width. */
function place(stage: HTMLElement, { clientX, clientY }: { clientX: number; clientY: number }): Point {
  const box = stage.getBoundingClientRect();
  const width = box.width * FRAME;
  return { x: (clientX - box.x - box.width / 2) / width, y: (clientY - box.y - box.height / 2) / width };
}

/** The middle of the fingers on the photo, and how far apart the first two are. */
function pinch([a, b]: Point[]): Point & { spread: number } {
  return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) } : { ...a, spread: 0 };
}
