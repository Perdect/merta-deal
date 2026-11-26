import { notFound } from "next/navigation";
import { LoginModalPreview } from "./preview";

/** Development only (404 in production): the cart's sign-in box, open, so its layout can be checked without a cart. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <LoginModalPreview />;
}
