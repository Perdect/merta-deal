import { notFound } from "next/navigation";
import { Preview } from "./preview";

/**
 * Development only (404 in production): the rider app's permission disclosures (location, delivery photo) in
 * English and Hindi, drawn flat and as the real sheets. Nothing here asks the phone for a permission, reads a
 * location, opens a camera or changes what this browser has agreed to.
 */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Preview />;
}
