import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getStaffAccess } from "@/lib/supabase/server";
import { CheckingSignIn } from "@/components/auth/checking-sign-in";
import { PrintBar } from "@/components/admin/scan/print-bar";

export const metadata: Metadata = { title: { default: "Print", template: "%s · Print | Merta Deal" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Printable sheets (labels, packing slips): no admin frame, same admin check as the panel. */
export default async function PrintLayout({ children }: { children: React.ReactNode }) {
  const access = await getStaffAccess("admin");
  if (access.state === "unsure") return <CheckingSignIn portal="admin" />;
  if (access.state === "signed_out") redirect("/admin/login");
  if (access.state === "denied") redirect("/admin/login?denied=1");
  return (
    <div className="min-h-dvh bg-surface text-ink print:bg-white">
      <PrintBar />
      {children}
    </div>
  );
}
