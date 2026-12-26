import { NextResponse } from "next/server";
import { getServiceAreas } from "@/lib/data/service-areas";

/**
 * The delivery areas as shapes, for the outline on the address map. Public data read without cookies and
 * kept by the data cache (tag `settings`), so opening the map costs no database read of its own. Whether
 * a place can be ordered to is never decided from this: `/api/location/serviceability` and the cart ask
 * the database.
 */
export async function GET() {
  return NextResponse.json({ areas: await getServiceAreas() }, { headers: { "Cache-Control": "public, max-age=60" } });
}
