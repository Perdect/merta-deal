import { notFound } from "next/navigation";
import { LoginModalPreview } from "./preview";

/** Development only (404 in production): the cart's sign-in box, open, so its layout can be checked without a cart. `?step=otp` shows the code step. */
export default async function Page({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { step } = await searchParams;
  return <LoginModalPreview step={step === "otp" ? "otp" : undefined} />;
}
