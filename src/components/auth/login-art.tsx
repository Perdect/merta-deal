import Image from "next/image";
import { cn } from "@/lib/utils";

const SRC = "/brand/merta-deal-hero-3.jpg";

/**
 * The sign-in picture: the owner's picture of a smiling customer taking a Merta Deal bag of daily essentials
 * (6 Dec 2026; replaced the delivery photo of 26 Nov 2026). Decorative, so it is hidden from screen readers. The parent sets the box
 * (`absolute inset-0 …`).
 *  - default: the photo covers the box (the phone banner on /login, where height is tight);
 *  - `whole` (28 Nov 2026, owner: "image not visible complete"; used by the popup and /login since 14 Dec 2026,
 *    owner: "show the whole photo"): the whole 3:2 photo is shown, centred, over a soft blurred copy of itself
 *    that fills the rest of the box, so nothing is cut off at the sides (the hand passing the bag).
 */
/**
 * Sharpness (14 Dec 2026, owner: "use this photo in high quality"): the photo is 3:2 (1599 x 1066) and covers a
 * box about 530 x 530 px in the popup, so it is drawn about 790 px wide, not the 480 px `sizes` used to say. The
 * browser then fetched the 1024 px copy at quality 72 and stretched it on a 2x screen. `sizes` now states the
 * drawn width and the copy is made at quality 90 (the resizer's maximum), so a 2x screen gets the 1536 px copy.
 */
const QUALITY = 90;

export function LoginArt({ className, whole = false }: { className?: string; whole?: boolean }) {
  if (!whole) return <Image src={SRC} alt="" aria-hidden fill priority quality={QUALITY} sizes="(max-width: 640px) 100vw, 800px" className={cn("object-cover object-center", className)} />;
  return (
    <div className={cn("overflow-hidden bg-[#e9e4da]", className)} aria-hidden>
      <Image src={SRC} alt="" fill sizes="440px" className="scale-110 object-cover opacity-70 blur-2xl" />
      <Image src={SRC} alt="" fill priority quality={QUALITY} sizes="(max-width: 640px) 100vw, 560px" className="object-contain" />
    </div>
  );
}
