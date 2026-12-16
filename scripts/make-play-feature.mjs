// Draws the Google Play feature graphic (1024x500). Run from the project root: node scripts/make-play-feature.mjs
import sharp from "sharp";
const out = "android/store-listing/feature-graphic-1024x500.png";
const word = await sharp("public/brand/merta-deal-wordmark.webp").resize({ width: 560 }).png().toBuffer({ resolveWithObject: true });
// The wordmark file has an off-white background: the card uses the same colour so no box shows.
const px = await sharp(word.data).flatten({ background: "#fff" }).extract({ left: 2, top: 2, width: 1, height: 1 }).raw().toBuffer();
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" font-family="Helvetica Neue, Arial, sans-serif">
<rect width="1024" height="500" fill="#329537"/>
<circle cx="900" cy="80" r="190" fill="#fff" opacity=".07"/><circle cx="90" cy="470" r="150" fill="#fff" opacity=".07"/>
<rect x="182" y="92" width="660" height="196" rx="36" fill="rgb(${px[0]},${px[1]},${px[2]})"/>
<text x="512" y="356" font-size="35" font-weight="600" fill="#fff" text-anchor="middle">Your Daily Kirana, At Better Prices!</text>
<text x="512" y="406" font-size="26" fill="#fff" opacity=".92" text-anchor="middle">Grocery, snacks, sweets and daily needs in Merta City</text></svg>`;
await sharp(Buffer.from(svg)).composite([{ input: word.data, left: Math.round((1024 - word.info.width) / 2), top: Math.round(190 - word.info.height / 2) }]).flatten({ background: "#329537" }).png().toFile(out);
console.log(out);
