import { notFound } from "next/navigation";

/**
 * Development only (404 in production): the shop inside a phone-sized frame (390 x 844), for looking at phone
 * layouts in a wide window or a browser pane that will not stay narrow. `?path=/categories` picks the page;
 * it is the real local site in an iframe, so everything in it works as usual. Only paths of this site are shown.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ path?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { path } = await searchParams;
  const src = path && path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/dev-preview/phone") ? path : "/categories";
  const pages = [["Home", "/"], ["Categories", "/categories"], ["Search", "/search"], ["Cart", "/cart"], ["Account (sample)", "/dev-preview/account"], ["Service areas (sample)", "/dev-preview/geofence?state=drawn"], ["Customer map (sample)", "/dev-preview/geofence/customer"], ["Customer map, orders stopped", "/dev-preview/geofence/customer?state=paused"]] as const;
  return (
    <div className="flex min-h-dvh flex-col items-center gap-3 bg-neutral-200 px-3 py-4">
      <nav aria-label="Pages" className="flex flex-wrap items-center justify-center gap-2 text-sm">
        <span className="font-semibold text-neutral-600">Phone view · local</span>
        {pages.map(([label, to]) => (
          <a key={to} href={`/dev-preview/phone?path=${encodeURIComponent(to)}`} className={`rounded-full border px-3 py-1 font-semibold ${src === to ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-400 bg-white text-neutral-800"}`}>{label}</a>
        ))}
      </nav>
      <div className="overflow-hidden rounded-[36px] border-[10px] border-neutral-900 bg-white shadow-2xl" style={{ width: 410, maxWidth: "100%" }}>
        <iframe title="Merta Deal on a phone" src={src} className="block w-full border-0" style={{ height: "min(844px, calc(100dvh - 110px))" }} />
      </div>
    </div>
  );
}
