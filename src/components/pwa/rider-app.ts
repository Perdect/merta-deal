import type { Metadata, Viewport } from "next";

/**
 * Head tags that make /rider its own installed app ("MD Rider", orange), apart from the green shop app
 * and the blue admin app: its own manifest (id and scope /rider), its own icons and Apple title. Spread
 * into the `metadata` of the rider frame and of the rider sign-in page, the two entry points under /rider
 * that have no layout in common. Metadata merges shallowly, so `manifest`, `appleWebApp` and `icons` here
 * replace the shop's values from the root layout for these routes only (which also drops the shop's green
 * iOS launch images: the rider app opens on its own white canvas); nothing else changes.
 *
 * The icon files are the ones in public/icons (orange tile, made 12 Nov 2026). iOS takes the home-screen
 * icon from `apple-touch-icon` and the name from `apple-mobile-web-app-title`, not from the manifest, so
 * both have to be right on the page the rider is looking at when they tap Add to Home Screen.
 */
export const riderAppMetadata = {
  manifest: "/rider.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "MD Rider" },
  icons: {
    icon: [{ url: "/icons/rider-192.png", sizes: "192x192", type: "image/png" }, { url: "/icons/rider-512.png", sizes: "512x512", type: "image/png" }],
    apple: [{ url: "/icons/rider-apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
} satisfies Metadata;

/**
 * Browser / title bar colours for the rider app. Inside the app (26 Nov 2026 redesign) the top bar is
 * light, so the bar matches the canvas (`surface-2` of `.theme-rider`, also `theme_color` in
 * rider.webmanifest); the sign-in page keeps the orange of its hero (brand-700). The rest mirrors the
 * root viewport.
 */
export const riderAppViewport: Viewport = { themeColor: "#eef0f3", width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };
export const riderLoginViewport: Viewport = { ...riderAppViewport, themeColor: "#a5420a" };
