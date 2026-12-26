import { notFound } from "next/navigation";
import { RiderPreview } from "./preview";

/**
 * Development only: the rider screens with fixture data, so the design can be checked without a rider sign-in.
 * `?state=<key>` opens one screen. Motion is switched off here unless `?motion=1` is given: the preview pane
 * captures a hidden page, where an entry animation is never painted past its first frame. `?avatar=1` puts a
 * stand-in picture where the rider's photo goes (without it: the initials a rider with no photo sees).
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ motion?: string; avatar?: string; shot?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  // `?shot=1`: no preview strip and no map label, for store screenshots of the sample screens.
  return <RiderPreview still={sp.motion !== "1"} avatar={sp.avatar != null} shot={sp.shot != null} />;
}
