import Link from "next/link";
import { FileText, HelpCircle, ShieldCheck, Trash2, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The public pages about the MD Rider app. They sit outside the app's sign-in (`/rider/...` is the app;
 * `/rider-...` and `/delivery-partner` are ordinary shop pages), so Google Play and anyone without the
 * app can open them.
 */
export const RIDER_PUBLIC = {
  landing: "/delivery-partner",
  privacy: "/rider-privacy",
  terms: "/rider-terms",
  support: "/rider-support",
  deleteAccount: "/rider-delete-account",
  apply: "/deliver",
  signIn: "/rider/login",
} as const;

const LINKS: { href: string; label: string; Icon: LucideIcon }[] = [
  { href: RIDER_PUBLIC.privacy, label: "Privacy Policy", Icon: ShieldCheck },
  { href: RIDER_PUBLIC.terms, label: "Terms", Icon: FileText },
  { href: RIDER_PUBLIC.support, label: "Help and support", Icon: HelpCircle },
  { href: RIDER_PUBLIC.deleteAccount, label: "Delete account", Icon: Trash2 },
];

/** One row of links to the rider policy, terms, help and account deletion pages; the page it is on is marked. */
export function RiderLinksRow({ current, className }: { current?: string; className?: string }) {
  return (
    <nav aria-label="MD Rider information" className={className}>
      <ul className="grid list-none grid-cols-2 gap-2 p-0 sm:flex sm:flex-wrap">
        {LINKS.map(({ href, label, Icon }) => {
          const on = current === href;
          return (
            <li key={href} className="m-0">
              <Link href={href} aria-current={on ? "page" : undefined}
                className={cn("tap flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold no-underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600",
                  on ? "border-brand-200 bg-brand-50 text-brand-700" : "border-line bg-card text-ink hover:bg-surface-2")}>
                <Icon className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />
                <span className="min-w-0">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
