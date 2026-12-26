// Draws the header image of the Google Play developer page (4096x2304, JPEG under 2 MB) and copies the
// developer icon beside it. Run from the project root: node scripts/make-play-developer-header.mjs
import sharp from "sharp";
import { copyFileSync } from "node:fs";
const dir = "android/store-listing/developer";
const W = 4096, H = 2304;
const word = await sharp("public/brand/merta-deal-wordmark.webp").resize({ width: 1500, kernel: "lanczos3" }).png().toBuffer({ resolveWithObject: true });
// The wordmark file has an off-white background: the card uses the same colour so no box shows.
const px = await sharp(word.data).flatten({ background: "#fff" }).extract({ left: 2, top: 2, width: 1, height: 1 }).raw().toBuffer();
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Helvetica Neue, Arial, sans-serif">
<rect width="${W}" height="${H}" fill="#329537"/>
<circle cx="3640" cy="300" r="760" fill="#fff" opacity=".07"/><circle cx="380" cy="2060" r="620" fill="#fff" opacity=".07"/>
<rect x="1148" y="640" width="1800" height="540" rx="96" fill="rgb(${px[0]},${px[1]},${px[2]})"/>
<text x="2048" y="1400" font-size="112" font-weight="600" fill="#fff" text-anchor="middle">Your Daily Kirana, At Better Prices!</text>
<text x="2048" y="1560" font-size="80" fill="#fff" opacity=".92" text-anchor="middle">Grocery, snacks, sweets and daily needs in Merta City</text></svg>`;
await sharp(Buffer.from(svg)).composite([{ input: word.data, left: Math.round((W - word.info.width) / 2), top: Math.round(910 - word.info.height / 2) }]).flatten({ background: "#329537" }).jpeg({ quality: 88, chromaSubsampling: "4:4:4" }).toFile(`${dir}/header-4096x2304.jpg`);
copyFileSync("android/store-listing/play-icon-512.png", `${dir}/icon-512.png`);
console.log(dir);
