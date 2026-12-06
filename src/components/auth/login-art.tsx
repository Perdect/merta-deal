import Image from "next/image";
import { cn } from "@/lib/utils";

const SRC = "/brand/merta-deal-hero-3.jpg";

/**
 * The sign-in picture: the owner's picture of a smiling customer taking a Merta Deal bag of daily essentials
 * (6 Dec 2026; replaced the delivery photo of 26 Nov 2026). Decorative, so it is hidden from screen readers. The parent sets the box
 * (`absolute inset-0 …`).
 *  - default: the photo covers the box (the phone banner on /login, where height is tight);
 *  - `whole` (28 Nov 2026, owner: "image not visible complete"): the whole square photo is shown, centred,
 *    over a soft blurred copy of itself that fills the rest of a tall panel (the sign-in popup), so neither
 *    person is cut off at the sides.
 */
export function LoginArt({ className, whole = false }: { className?: string; whole?: boolean }) {
  if (!whole) return <Image src={SRC} alt="" aria-hidden fill priority sizes="(max-width: 640px) 100vw, 480px" className={cn("object-cover object-center", className)} />;
  return (
    <div className={cn("overflow-hidden bg-[#e9e4da]", className)} aria-hidden>
      <Image src={SRC} alt="" fill sizes="440px" className="scale-110 object-cover opacity-70 blur-2xl" />
      <Image src={SRC} alt="" fill priority sizes="440px" className="object-contain" />
    </div>
  );
}
