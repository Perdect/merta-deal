import { createHash } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * Resizes one of the shop's own pictures to a requested width and returns WebP.
 *
 * Why it exists: see src/lib/image-loader.ts. What it will touch is deliberately narrow, so it cannot be used
 * to fetch arbitrary addresses: a file under one of the public picture folders of this site, or a public
 * object in this project's Supabase storage. Widths are limited to the sizes next/image asks for. The answer
 * is cached for a year (every picture name is content-hashed or timestamped, so a name never changes its
 * content); if anything goes wrong the browser is sent to the original file, so a photo is never lost.
 *
 * Kept copies (24 Nov 2026): the CDN's copy of an answer is thrown away on every deploy, so the first visitor
 * after one had every photo rebuilt in front of them (download the original, resize, encode: 0.3 to 0.8 s
 * each, and thirty at once queue behind one another). A resized copy is therefore also saved in storage
 * (`product-images/_resized/…`, written with the service role after the answer has gone out) and a later
 * miss only has to read that small file. Without the service role key nothing is saved and the route works
 * as before. `scripts/warm-images.mjs` asks for every picture once after a deploy so no customer is first.
 *
 * Kept copies are REDIRECTED to, not streamed (26 Nov 2026): streaming them made every CDN miss count as
 * Vercel "Fast Origin Transfer", and with the CDN emptied on each deploy this route alone used up the Hobby
 * plan's 10 GB (2.8 GB in 12 hours). Now a miss is a ~300-byte redirect (itself cached for a year) and the
 * picture comes from Supabase Storage's CDN. Only a picture made for the first time is sent from here.
 */
const WIDTHS = [40, 48, 64, 72, 96, 128, 180, 256, 360, 414, 640, 768, 1024, 1280, 1536];
const LOCAL = /^\/(categories|products|brand|banners|og|icons|splash)\/[\w.\-/%]+\.(webp|png|jpe?g|avif)$/i;
const supabaseHost = (() => { try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host; } catch { return ""; } })();
const YEAR = "public, max-age=31536000, s-maxage=31536000, immutable";
/** Refuse absurd sources rather than hold a function open on them. */
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
/** Where resized copies are kept: an existing public bucket, under a folder no upload path uses. */
const KEEP_BUCKET = "product-images";
const KEEP_FOLDER = "_resized";
const supabaseOrigin = (() => { try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin; } catch { return ""; } })();

const webp = (body: BodyInit, kept: boolean) => new NextResponse(body, {
  status: 200,
  headers: { "Content-Type": "image/webp", "Cache-Control": YEAR, "CDN-Cache-Control": YEAR, "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff", "X-Img-Source": kept ? "kept" : "made" },
});

/** One name per picture, width and quality. Local files are keyed by path alone, so every deployment and preview shares them. */
function keepPath(src: URL, local: boolean, width: number, quality: number) {
  const id = createHash("sha1").update(local ? src.pathname : src.origin + src.pathname).digest("hex");
  return `${KEEP_FOLDER}/w${width}q${quality}/${id}.webp`;
}

function sourceUrl(u: string, origin: string): URL | null {
  if (u.startsWith("/") && !u.startsWith("//") && !u.includes("..") && LOCAL.test(u.split("?")[0])) return new URL(u, origin);
  try {
    const url = new URL(u);
    if (url.protocol === "https:" && supabaseHost && url.host === supabaseHost && url.pathname.startsWith("/storage/v1/object/public/")) return url;
  } catch { /* not a URL */ }
  return null;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const u = sp.get("u") ?? "";
  const src = sourceUrl(u, req.nextUrl.origin);
  if (!src) return NextResponse.json({ error: "This picture cannot be resized here." }, { status: 400 });
  const asked = Number(sp.get("w"));
  const width = WIDTHS.find((w) => w >= asked) ?? WIDTHS[WIDTHS.length - 1];
  const quality = Math.min(90, Math.max(40, Number(sp.get("q")) || 72));
  const original = () => NextResponse.redirect(src, { status: 302, headers: { "Cache-Control": "public, max-age=300" } });
  const path = keepPath(src, u.startsWith("/"), width, quality);
  // A source inside the keep folder is already a resized copy: never keep copies of copies.
  const keepable = Boolean(supabaseOrigin) && !src.pathname.includes(`/${KEEP_FOLDER}/`);
  if (keepable) {
    const keptUrl = `${supabaseOrigin}/storage/v1/object/public/${KEEP_BUCKET}/${path}`;
    try {
      // Only ask whether it is there (no picture bytes come through Vercel), then send the browser to it.
      const kept = await fetch(keptUrl, { method: "HEAD", signal: AbortSignal.timeout(2500), cache: "no-store" });
      if (kept.ok && (kept.headers.get("content-type") ?? "").startsWith("image/webp")) {
        return new NextResponse(null, { status: 302, headers: { Location: keptUrl, "Cache-Control": YEAR, "CDN-Cache-Control": YEAR, "X-Img-Source": "kept" } });
      }
    } catch { /* not kept yet, or storage is slow: make it */ }
  }
  try {
    const res = await fetch(src, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) return original();
    const type = res.headers.get("content-type") ?? "";
    if (!type.startsWith("image/") || type.includes("svg")) return original();
    const input = Buffer.from(await res.arrayBuffer());
    if (input.byteLength > MAX_SOURCE_BYTES) return original();
    const out = await sharp(input, { failOn: "none" }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality, effort: 4 }).toBuffer();
    if (keepable) {
      // After the answer has gone out, so the customer never waits for the save. A failed save only means
      // the next miss resizes again.
      after(async () => {
        try { await createAdminClient()?.storage.from(KEEP_BUCKET).upload(path, out, { contentType: "image/webp", cacheControl: "31536000", upsert: true }); } catch { /* best effort */ }
      });
    }
    return webp(new Uint8Array(out), false);
  } catch {
    return original();
  }
}
