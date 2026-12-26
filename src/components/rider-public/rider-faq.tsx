import { FaqAccordion, type FaqItem } from "@/components/account/faq";
import { cn } from "@/lib/utils";

/** A titled FAQ block for the public MD Rider pages (the shop's own accordion, nothing new). */
export function RiderFaq({ id = "faq", title = "Frequently asked questions", items, className }: { id?: string; title?: string; items: FaqItem[]; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={cn("scroll-mt-24", className)}>
      <h2 id={`${id}-h`} className="font-display text-lg font-bold text-ink">{title}</h2>
      <FaqAccordion items={items} className="mt-3" />
    </section>
  );
}
