#!/usr/bin/env node
/**
 * Asks the live site for every picture its pages use, once, so no customer is the first to wait for one.
 *
 * Why: a deploy throws away the CDN's copies of /api/img answers. The route keeps its resized copies in
 * storage, so a miss is cheap, but it is still a function call per picture; this fills the CDN again.
 * Run it after every production deploy:
 *
 *   node scripts/warm-images.mjs                      # https://mertadeal.com
 *   node scripts/warm-images.mjs https://example.com  # another origin
 *
 * It only reads public pages and pictures (GET). Nothing is signed in, added or changed.
 */
const origin = (process.argv[2] ?? "https://mertadeal.com").replace(/\/$/, "");
const CONCURRENCY = 16;
const MAX_PAGES = 400;

const decode = (s) => s.replace(/&amp;/g, "&").replace(/\\u0026/g, "&");
const get = (url, redirect = "follow") => fetch(url, { redirect, headers: { "user-agent": "image-warmer" }, signal: AbortSignal.timeout(30000) });

async function pool(items, worker) {
  let i = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => { while (i < items.length) await worker(items[i++]); }));
}

const pages = new Set(["/", "/categories", "/search"]);
const seen = new Set();
const pictures = new Set();

/** Listing and product pages only: where the photos are. */
const wanted = (path) => /^\/(c|p)\/[\w%.-]+$/.test(path);

async function crawl() {
  while (true) {
    const batch = [...pages].filter((p) => !seen.has(p)).slice(0, MAX_PAGES - seen.size);
    if (!batch.length) break;
    await pool(batch, async (path) => {
      seen.add(path);
      try {
        const res = await get(origin + path);
        if (!res.ok) { console.warn(`  page ${path}: ${res.status}`); return; }
        const html = decode(await res.text());
        for (const m of html.matchAll(/\/api\/img\?u=[^"'\s\\<>]+/g)) pictures.add(m[0].replace(/,$/, ""));
        for (const m of html.matchAll(/href="(\/[^"#?]*)"/g)) if (wanted(m[1])) pages.add(m[1]);
      } catch (e) { console.warn(`  page ${path}: ${e.message}`); }
    });
  }
}

const started = Date.now();
console.log(`Reading pages on ${origin} …`);
await crawl();
/** The sizes phones ask for go first, so the pictures most customers see are ready within the first minute or two. */
const PHONE_FIRST = [640, 414, 360, 256, 768, 180, 128, 96];
const rank = (u) => { const i = PHONE_FIRST.indexOf(Number(/[?&]w=(\d+)/.exec(u)?.[1])); return i < 0 ? PHONE_FIRST.length : i; };
const list = [...pictures].filter((u) => /[?&]w=\d+/.test(u)).sort((a, b) => rank(a) - rank(b));
console.log(`${seen.size} pages, ${list.length} picture addresses. Asking for each …`);

const tally = { hit: 0, kept: 0, made: 0, other: 0, failed: 0 };
const slow = [];
let done = 0;
await pool(list, async (u) => {
  const t = Date.now();
  try {
    // A kept picture answers with a redirect to storage: do not follow it (that would only spend transfer).
    const res = await get(origin + u, "manual");
    await res.arrayBuffer();
    const type = res.headers.get("content-type") ?? "";
    if (res.status === 302 && res.headers.get("x-img-source") === "kept") { if ((res.headers.get("x-vercel-cache") ?? "") === "HIT") tally.hit++; else tally.kept++; }
    else if (!res.ok || !type.startsWith("image/")) { tally.failed++; console.warn(`  ${res.status} ${u.slice(0, 260)}`); }
    else if ((res.headers.get("x-vercel-cache") ?? "") === "HIT") tally.hit++;
    else if (res.headers.get("x-img-source") === "kept") tally.kept++;
    else if (res.headers.get("x-img-source") === "made") tally.made++;
    else tally.other++;
  } catch (e) { tally.failed++; console.warn(`  failed ${u.slice(0, 260)}: ${e.message}`); }
  const ms = Date.now() - t;
  if (ms > 3000) slow.push(ms);
  if (++done % 200 === 0) console.log(`  ${done}/${list.length}`);
});

console.log(`Done in ${Math.round((Date.now() - started) / 1000)} s.`);
console.log(`  already on the CDN: ${tally.hit}`);
console.log(`  read from kept copies: ${tally.kept}`);
console.log(`  resized just now: ${tally.made}`);
if (tally.other) console.log(`  answered another way (e.g. sent to the original): ${tally.other}`);
if (slow.length) console.log(`  slower than 3 s: ${slow.length}`);
if (tally.failed) { console.log(`  FAILED: ${tally.failed}`); process.exitCode = 1; }
