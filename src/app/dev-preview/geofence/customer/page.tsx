import { notFound } from "next/navigation";
import { CustomerAreaPreview } from "./preview";

/**
 * Development only (404 in production): the customer's address map with a made-up delivery boundary, so
 * the outline, the "not serviceable here" line and a stopped area can be seen before the database has
 * boundaries. The map decides from the sample area in the browser and asks the server nothing.
 *   ?state=paused : the sample area has its orders stopped
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state } = await searchParams;
  return <CustomerAreaPreview paused={state === "paused"} />;
}
