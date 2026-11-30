import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "@/components/ui/toast";
import { site } from "@/config/site";
import { LaunchSplash, SplashShellEnd } from "@/components/shared/launch-splash";
import { Analytics } from "@/components/shared/analytics";

// Fonts are files in the repo (30 Nov 2026), not fetched from Google Fonts at build time: Hostinger's build
// machine got an unexpected answer from Google twice ("An error occurred in next/font") and the whole deploy
// failed. Same faces (Inter, Plus Jakarta Sans; SIL Open Font License), same Latin + Latin-extended split
// Google serves: the extended file (it holds the rupee sign) loads only when a page uses one of its letters.
// (next/font needs every option written out literally, so the range is repeated.)
const inter = localFont({ src: "./fonts/inter-latin.woff2", variable: "--font-inter", weight: "100 900", display: "swap" });
const interExt = localFont({ src: "./fonts/inter-latin-ext.woff2", variable: "--font-inter-ext", weight: "100 900", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });
const jakarta = localFont({ src: "./fonts/plus-jakarta-sans-latin.woff2", variable: "--font-jakarta", weight: "600 800", display: "swap" });
const jakartaExt = localFont({ src: "./fonts/plus-jakarta-sans-latin-ext.woff2", variable: "--font-jakarta-ext", weight: "600 800", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });

/** Launch images iOS shows while the installed app opens, as [CSS width, CSS height, pixel ratio]. iOS matches them exactly. */
const IOS_SPLASH = [[440, 956, 3], [430, 932, 3], [428, 926, 3], [414, 896, 3], [414, 896, 2], [414, 736, 3], [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [375, 667, 2], [320, 568, 2], [768, 1024, 2], [834, 1194, 2], [1024, 1366, 2]] as const;

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  // Every page sets its own title, description and canonical; nothing here may imply one (a
  // site-wide canonical would point every page at the homepage).
  title: { default: `${site.seoName} | Online Grocery Delivery in ${site.city}`, template: `%s | ${site.seoName}` },
  description: site.description,
  applicationName: site.seoName,
  manifest: "/manifest.webmanifest",
  openGraph: { type: "website", locale: "en_IN", siteName: site.seoName },
  twitter: { card: "summary_large_image" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: site.name, startupImage: IOS_SPLASH.map(([w, h, r]) => ({ url: `/splash/apple-${w * r}x${h * r}.png`, media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)` })) },
  formatDetection: { telephone: false },
  ...(process.env.GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION } } : {}),
};

// resizes-content: when the on-screen keyboard opens (Android Chrome), the layout shrinks instead of the
// keyboard covering fields and submit buttons. viewport-fit=cover + safe-area insets handle notches.
export const viewport: Viewport = { themeColor: "#329537", width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" data-scroll-behavior="smooth" className={`${inter.variable} ${interExt.variable} ${jakarta.variable} ${jakartaExt.variable} h-full`}>
      <body className="min-h-full flex flex-col">
        <LaunchSplash />
        {children}
        <Toaster />
        <SplashShellEnd />
        <Analytics />
      </body>
    </html>
  );
}
