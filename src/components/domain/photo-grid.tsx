"use client";

import { useRouter } from "next/navigation";
import { startTransition, useRef, useState, useTransition } from "react";

import { makePhotosPublic } from "@/app/(staff)/attachments/actions";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CameraIcon } from "@/components/ui/icons";
import { Picture } from "@/components/ui/picture";
import { useToast } from "@/components/ui/toast";
import {
  isStockEntity,
  isUndecodedOriginal,
  VISIBILITY_LABELS,
  type PhotoTarget,
  type Visibility,
} from "@/lib/attachments";
import { callAction } from "@/lib/call-action";
import type { Photo } from "@/lib/domain/attachments";

import { CaptureButton } from "./capture-button";
import { PhotoViewer } from "./photo-viewer";

const noPhotos = (
  <p className="flex items-center gap-2 text-dust-500">
    <CameraIcon className="size-5 shrink-0" />
    No photos yet.
  </p>
);

const BADGE_TONES: Record<Visibility, Tone> = {
  internal: "neutral",
  customer: "done",
  public: "info",
};

/**
 * A record's photos: a thumbnail grid (tap to enlarge, caption, visibility,
 * delete in PhotoViewer) with the camera controls underneath.
 *
 * Photos of stock are taken for customers, yet each starts internal (D13):
 * there the grid says which still are, and shows them all with one button.
 *
 * Internal photos are shown through short-lived signed URLs; if one has
 * expired by the time it loads (a page left open), the page is refreshed
 * once for new ones and the pictures are asked for again.
 */
export function PhotoGrid({
  target,
  photos,
  canAdd = true,
}: {
  target: PhotoTarget;
  photos: Photo[];
  /** False hides the camera and "Show all to customers" (e.g. an archived record). */
  canAdd?: boolean;
}) {
  const router = useRouter();
  const stock = isStockEntity(target.entityType);
  const [openId, setOpenId] = useState<string | null>(null);
  const refreshedAt = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const open = photos.find((p) => p.id === openId) ?? null;

  const onBroken = () => {
    // At most one refresh a minute, so a photo that is really missing does
    // not loop.
    if (Date.now() - refreshedAt.current < 60_000) return;
    refreshedAt.current = Date.now();
    startTransition(() => {
      router.refresh();
      // A link that did not fail by its age comes back the same, and a
      // browser does not try the same address twice: a new picture does.
      setAttempt((n) => n + 1);
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {photos.length > 0 ? (
        <ul aria-label="Photos" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((photo, i) => (
            <li key={photo.id} className="relative aspect-square">
              <button
                type="button"
                onClick={() => setOpenId(photo.id)}
                aria-label={`Open photo ${i + 1}${photo.caption ? `: ${photo.caption}` : ""}`}
                className="block size-full cursor-pointer overflow-hidden rounded-xl bg-sunken focus-visible:outline-offset-2"
              >
                {photo.thumbUrl ? (
                  <Picture
                    key={attempt}
                    src={photo.thumbUrl}
                    alt={photo.caption ?? ""}
                    width={photo.width ?? 400}
                    height={photo.height ?? 400}
                    onError={onBroken}
                    className="size-full object-cover"
                  />
                ) : (
                  <span className="flex size-full items-center justify-center p-2 text-center text-xs text-dust-500">
                    Photo unavailable
                  </span>
                )}
              </button>
              {stock || photo.visibility !== "internal" ? (
                <Badge
                  tone={BADGE_TONES[photo.visibility]}
                  emphasis="solid"
                  // No wider than its picture on a 320 px phone.
                  className="pointer-events-none absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] justify-center"
                >
                  {VISIBILITY_LABELS[photo.visibility]}
                </Badge>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {stock && canAdd ? <ShowToCustomers photos={photos} /> : null}
      {canAdd ? (
        <CaptureButton
          target={target}
          hiddenIds={photos.map((p) => p.id)}
          empty={photos.length === 0 ? noPhotos : null}
        />
      ) : photos.length === 0 ? (
        noPhotos
      ) : null}
      {open ? (
        <PhotoViewer
          key={open.id}
          photo={open}
          index={photos.indexOf(open)}
          attempt={attempt}
          onClose={() => setOpenId(null)}
          onBroken={onBroken}
        />
      ) : null}
    </div>
  );
}

/** Makes every photo public that can be, while at least one of them is still internal. */
function ShowToCustomers({ photos }: { photos: Photo[] }) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const showable = photos.filter((p) => !isUndecodedOriginal(p));
  const internal = showable.filter((p) => p.visibility === "internal");
  if (internal.length === 0) return null;

  const count = showable.length;
  const show = () =>
    start(async () => {
      const result = await callAction(() =>
        makePhotosPublic({ attachmentIds: internal.map((p) => p.id) }),
      );
      toast(
        result.ok
          ? {
              title: count === 1 ? "Photo is now public" : `${count} photos are public`,
              tone: "success",
            }
          : { title: "Not every photo is public", description: result.error, tone: "error" },
      );
    });

  return (
    <Button
      variant="outline"
      size="sm"
      className="self-start"
      pending={pending}
      pendingLabel="Showing…"
      onClick={show}
    >
      {photos.length === 1
        ? "Show to customers"
        : `Show ${count === photos.length ? "all " : ""}${count} to customers`}
    </Button>
  );
}
