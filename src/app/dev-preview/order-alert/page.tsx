import { notFound } from "next/navigation";
import { AlertPreview } from "./preview";

/** Development only: the incoming-order popup with sample orders (`?state=upi|many|locked`), since admin pages need a staff sign-in. */
export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state } = await searchParams;
  return <AlertPreview state={state ?? "cod"} />;
}
