"use client";
import { AppBar } from "@/components/shop/app-bar";
import { useShopPath } from "@/components/shop/app-view";
import { chromeFor } from "@/lib/page-chrome";

/**
 * The compact Back + title bar of an inner page, drawn only where the shop header steps aside on phones
 * (`chromeFor`). On a page the chrome rules do not list as an information page the shop header stays, and a
 * second sticky bar under it would cover it, so there the page's own heading does the job.
 */
export function RiderTopBar({ title, back }: { title: string; back: string }) {
  if (chromeFor(useShopPath()).header) return null;
  return <AppBar title={title} back={back} className="-mt-2" />;
}
