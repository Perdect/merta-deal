import Link from "next/link";
import { site } from "@/config/site";
import { RIDER_PUBLIC, RiderLinksRow } from "./rider-links";
import { RiderTopBar } from "./rider-top-bar";

export const telHref = `tel:${site.supportPhone.replace(/\s/g, "")}`;
export const mailHref = (subject?: string) => `mailto:${site.supportEmail}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;

/**
 * Long-form page for the MD Rider policy, terms and help pages. Same reading layout as the shop's
 * `LegalPage`, in the rider app's orange, with the rider contacts (no customer account links) and the
 * row of rider pages at the foot.
 */
export function RiderLegalPage({ title, barTitle, current, effective, updated, intro, children }: {
  title: string; /** Short title for the phone's top bar; the full one stays the page heading. */ barTitle?: string;
  /** This page's own address, marked in the links row. */ current: string;
  /** Date the page first applied; left out on pages that are not a policy. */ effective?: string; updated: string;
  intro: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <article className="theme-rider px-4 pb-10 pt-2 sm:px-0">
      <RiderTopBar title={barTitle ?? title} back={RIDER_PUBLIC.landing} />
      <nav aria-label="Breadcrumb" className="text-xs text-ink-3 max-lg:hidden">
        <Link href="/" className="tap hover:text-brand-700">Home</Link> / <Link href={RIDER_PUBLIC.landing} className="tap hover:text-brand-700">MD Rider</Link> / <span className="text-ink">{title}</span>
      </nav>
      <h1 className="mt-3 font-display text-2xl font-bold leading-tight text-ink">{title}</h1>
      <p className="mt-1 text-xs text-ink-3">
        MD Rider, the {site.name} delivery partner app · {effective ? <>Effective {effective} · </> : null}Last updated {updated}
      </p>
      <div className="mt-4 max-w-3xl space-y-6 text-[15px] leading-relaxed text-ink-2 [&_a]:font-semibold [&_a]:text-brand-700 [&_a:hover]:underline [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-ink [&_h3]:font-semibold [&_h3]:text-ink [&_li]:mt-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_section>*+*]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
        <p>{intro}</p>
        {children}
        <section>
          <h2>Contact</h2>
          <p>
            {site.name}, {site.city}, {site.state}, India · Email <a href={mailHref()}>{site.supportEmail}</a> · Phone <a href={telHref}>{site.supportPhone}</a> · <Link href={RIDER_PUBLIC.support}>MD Rider help and support</Link>
          </p>
        </section>
      </div>
      {/* Outside the reading column: its link and list styles would restyle the row. */}
      <RiderLinksRow current={current} className="mt-8 max-w-3xl" />
    </article>
  );
}
