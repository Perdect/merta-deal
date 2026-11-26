import { notFound } from "next/navigation";
import { Preview } from "./preview";

/** Development only (404 in production): the "Free delivery unlocked" toast with a made-up cart crossing the threshold. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Preview />;
}
