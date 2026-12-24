"use client";
import { Camera } from "lucide-react";
import { DeliveryPhotoButton } from "@/components/shared/delivery-photo";
import { useDeliveryProof } from "@/lib/delivery-proof";
import { formatDateTime } from "@/lib/utils";
import { TRACK_CARD } from "./cards";

/**
 * "Delivery photo" on a delivered order (0074): the picture the delivery partner took at the door, for the
 * customer who placed the order. Read with their own sign-in (the database shows it to nobody else) and
 * opened through a five-minute signed link. Draws nothing when there is no photo, or no photo step yet.
 */
export function DeliveryPhotoCard({ orderId }: { orderId: string }) {
  const { read, open } = useDeliveryProof(orderId);
  if (read.state !== "on" || !read.photo) return null;
  const photo = read.photo;
  return (
    <section className={TRACK_CARD} aria-labelledby="track-photo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-2" aria-hidden><Camera className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h2 id="track-photo" className="font-display text-base font-bold text-ink">Delivery photo</h2>
            <p className="text-sm text-ink-3">Taken by your delivery partner · {formatDateTime(photo.created_at)}</p>
          </div>
        </div>
        <DeliveryPhotoButton takenAt={photo.created_at} open={() => open(photo.id)} />
      </div>
    </section>
  );
}
