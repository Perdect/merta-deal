"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type LucideIcon, ShoppingBag, MessageCircleQuestion, MapPin, ClipboardList, Pencil, Ticket, Star, Bell, Settings, Wallet, ChevronRight, Store, Bike, LayoutDashboard } from "lucide-react";
import { SignOutForm } from "@/components/auth/sign-out-form";
import { Avatar, Logo } from "@/components/ui/misc";
import { cn, formatINR } from "@/lib/utils";

const NAV = [
  { href: "/account/orders", label: "Orders", icon: ShoppingBag },
  { href: "/account/support", label: "Customer Support", icon: MessageCircleQuestion },
  { href: "/account/addresses", label: "Saved Addresses", icon: MapPin },
  { href: "/account/requests", label: "Service requests", icon: ClipboardList },
];
const MORE = [
  { href: "/account/coupons", label: "Coupons & offers", icon: Ticket },
  { href: "/account/rewards", label: "Rewards", icon: Star },
  { href: "/account/wholesale", label: "Wholesale orders", icon: Store },
  { href: "/account/notifications", label: "Notifications", icon: Bell },
  { href: "/account/settings", label: "Settings", icon: Settings },
];
function Item({ href, label, icon: Icon, compact, current }: { href: string; label: string; icon: LucideIcon; compact?: boolean; current: boolean }) {
  return (
    <li>
      <Link href={href} aria-current={current ? "page" : undefined} className={cn("flex items-center gap-4 px-6 transition-colors focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-600", compact ? "min-h-11 py-2.5 text-sm" : "min-h-12 py-4 text-[15px]", current ? "bg-surface-2 font-semibold text-ink" : "font-medium text-ink-2 hover:bg-surface")}>
        <Icon className={cn("shrink-0 text-ink-2", compact ? "h-4 w-4" : "h-5 w-5")} strokeWidth={1.75} aria-hidden />
        <span className="flex-1">{label}</span>
        <ChevronRight className="h-4 w-4 text-ink-4 md:hidden" aria-hidden />
      </Link>
    </li>
  );
}

const WORKSPACE_ICON = { store: Store, bike: Bike, layout: LayoutDashboard } as const;
export type WorkspaceLink = { href: string; label: string; icon: keyof typeof WORKSPACE_ICON };

/**
 * Account area frame: sidebar (identity, section nav, log out) + content panel.
 * The profile (name, photo, delete account) is opened by the pencil beside the name (24 Dec 2026, owner): its
 * row in the list went to Service requests. `preview` is for `/dev-preview/account` only (fixture data, no sign-in).
 * Desktop shows both side by side; on a phone the sidebar is the /account menu and each
 * section opens full-width with its own back button.
 */
export function AccountShell({ name, phone, avatarUrl, walletBalance, isGuest, workspace, preview, children }: {
  name: string | null; phone: string | null; avatarUrl: string | null; walletBalance: number; isGuest: boolean; workspace: WorkspaceLink[]; children: React.ReactNode;
  /** Development preview only: which screen is showing, and where the links that have a preview lead. */
  preview?: { root: boolean; current: string; hrefs: Record<string, string> };
}) {
  const realPath = usePathname();
  const pathname = preview ? preview.current : realPath;
  const isRoot = preview ? preview.root : pathname === "/account";
  const active = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const to = (href: string) => preview?.hrefs[href] ?? href;


  return (
    <div className="mx-auto max-w-6xl md:my-6 md:grid md:grid-cols-[340px_1fr] md:overflow-hidden md:rounded-2xl md:border md:border-line md:bg-card md:shadow-card">
      <aside className={cn("bg-card md:border-r md:border-line", isRoot ? "block" : "hidden md:block")}>
        <div className="flex items-center gap-4 px-5 pb-4 pt-6 max-lg:pt-[calc(1.5rem+env(safe-area-inset-top))]">
          <Avatar name={name} src={avatarUrl} size={64} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-2xl font-bold text-ink">{name || (isGuest ? "Guest" : "Add your name")}</p>
            <p className="text-[15px] text-ink-3">{phone ? `+91 ${phone}` : isGuest ? "Not logged in yet" : "No mobile number yet"}</p>
          </div>
          {/* Edit profile: name, photo and the rest of the profile page. A guest has no profile to edit. */}
          {isGuest ? null : (
            <Link href={to("/account/profile")} aria-label="Edit profile" title="Edit profile" aria-current={active("/account/profile") ? "page" : undefined}
              className={cn("tap flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600", active("/account/profile") ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line text-ink-2 hover:bg-surface")}>
              <Pencil className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
            </Link>
          )}
        </div>
        {/* A guest has a cart and maybe an address but no account: one clear way in. /login carries both over. */}
        {isGuest ? (
          <div className="px-5 pb-2">
            <Link href={`/login?next=${encodeURIComponent(pathname || "/account")}`} className="tap flex min-h-12 w-full items-center justify-center rounded-xl bg-brand-600 px-4 text-[15px] font-bold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">Login with mobile number</Link>
            <p className="mt-2 text-center text-xs text-ink-3">Your cart and saved address stay with you.</p>
          </div>
        ) : null}



        <nav aria-label="Account sections" className="mt-4">
          <ul className="divide-y divide-line border-y border-line">{NAV.map((n) => <Item key={n.href} {...n} href={to(n.href)} current={active(n.href)} />)}</ul>
          {workspace.length ? <ul className="border-b border-line">{workspace.map((w) => <Item key={w.href} href={w.href} label={w.label} icon={WORKSPACE_ICON[w.icon]} current={active(w.href)} />)}</ul> : null}
          <p className="px-6 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-3">More</p>
          <ul>
            {/* Refunds for cancelled online orders land in the wallet, so it stays reachable while it holds money. */}
            {walletBalance > 0 ? <Item href="/account/wallet" label={`Merta Wallet · ${formatINR(walletBalance)}`} icon={Wallet} compact current={active("/account/wallet")} /> : null}
            {MORE.map((n) => <Item key={n.href} {...n} compact current={active(n.href)} />)}
          </ul>
        </nav>

        <div className="flex flex-col items-center gap-6 px-6 py-8">
          {/* Logging out of a guest session would only throw its cart away, so a guest gets no Log Out. */}
          {isGuest ? null : <SignOutForm><button type="submit" className="min-h-11 rounded-xl border-2 border-danger/70 px-8 py-2.5 text-sm font-bold text-danger transition-colors hover:bg-danger-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger">Log Out</button></SignOutForm>}
          <Logo size="md" className="opacity-40 grayscale" />
        </div>
      </aside>

      <section className={cn("min-w-0 bg-surface md:min-h-[70vh] md:bg-card", isRoot ? "hidden md:block" : "block")}>{children}</section>
    </div>
  );
}
