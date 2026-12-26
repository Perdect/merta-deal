// Draws the Google Play feature graphic of the rider app (1024x500). Run from the project root:
//   node scripts/make-play-feature-rider.mjs
import sharp from "sharp";
const out = "android/store-listing/rider/feature-graphic-1024x500.png";
const word = await sharp("public/brand/merta-deal-wordmark.webp").resize({ width: 430 }).png().toBuffer({ resolveWithObject: true });
// The wordmark file has an off-white background: the card uses the same colour so no box shows.
const px = await sharp(word.data).flatten({ background: "#fff" }).extract({ left: 2, top: 2, width: 1, height: 1 }).raw().toBuffer();
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" font-family="Helvetica Neue, Arial, sans-serif">
<rect width="1024" height="500" fill="#c2410c"/>
<circle cx="910" cy="70" r="190" fill="#fff" opacity=".07"/><circle cx="80" cy="480" r="150" fill="#fff" opacity=".07"/>
<rect x="262" y="64" width="500" height="150" rx="30" fill="rgb(${px[0]},${px[1]},${px[2]})"/>
<text x="512" y="300" font-size="64" font-weight="800" fill="#fff" text-anchor="middle">MD Rider</text>
<text x="512" y="360" font-size="32" font-weight="600" fill="#fff" text-anchor="middle">Deliver orders. Earn more. Grow with Merta Deal.</text>
<text x="512" y="412" font-size="25" fill="#fff" opacity=".92" text-anchor="middle">The delivery partner app of Merta Deal, Merta City</text></svg>`;
await sharp(Buffer.from(svg)).composite([{ input: word.data, left: Math.round((1024 - word.info.width) / 2), top: Math.round(139 - word.info.height / 2) }]).flatten({ background: "#c2410c" }).removeAlpha().png().toFile(out);
console.log(out);
