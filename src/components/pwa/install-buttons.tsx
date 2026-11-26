"use client";
import * as React from "react";
import { Share, Check, MoreVertical } from "lucide-react";
import { BottomSheet } from "@/components/ui/overlay";
import { env } from "@/lib/env";
import { cn } from "@/lib/utils";

/** Platform marks drawn inline (lucide ships no brand icons), traced from the real logos. */
function PlayMark({ className }: { className?: string }) {
  // Google Play: the four-colour play triangle with its rounded right tip.
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M3.61 1.81c-.23.25-.36.63-.36 1.13v18.12c0 .5.13.88.37 1.13l.06.06L13.83 12.1v-.24L3.68 1.75l-.07.06z" fill="#00C3FF" />
      <path d="M17.21 15.49l-3.38-3.39v-.24l3.38-3.38.08.04 4.01 2.28c1.15.65 1.15 1.71 0 2.37l-4.01 2.28-.08.04z" fill="#FFC400" />
      <path d="M17.29 15.45L13.83 12 3.61 22.19c.38.4 1 .45 1.71.05l11.97-6.79" fill="#FF3A44" />
      <path d="M17.29 8.55L5.32 1.75c-.71-.4-1.33-.35-1.71.05L13.83 12l3.46-3.45z" fill="#00D46A" />
    </svg>
  );
}
function AppleMark({ className }: { className?: string }) {
  // Apple logo (bitten apple with leaf).
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/** Black two-line app badge (store-badge look). */
function Badge({ onClick, mark, top, name }: { onClick: () => void; mark: React.ReactNode; top: string; name: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={`${top} ${name}`}
      className="flex h-12 w-[164px] min-w-0 max-w-[calc(50%-4px)] items-center justify-center gap-2 rounded-[5px] border border-[#a6a6a6] bg-black px-2.5 text-left text-white transition-opacity hover:opacity-85 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 md:max-w-full">
      {mark}
      <span className="min-w-0 leading-none">
        <span className="block whitespace-nowrap text-[9px] font-medium tracking-wide min-[380px]:text-[10px]">{top}</span>
        <span className="mt-0.5 block whitespace-nowrap text-[15px] font-semibold tracking-tight min-[380px]:text-base">{name}</span>
      </span>
    </button>
  );
}

/**
 * App Store / Google Play badges (owner's choice of wording). What they do is real: Google Play →
 * the Play listing once NEXT_PUBLIC_PLAY_STORE_URL is set, otherwise the browser's install prompt;
 * App Store → the Add to Home Screen steps for iPhone (no App Store listing exists yet).
 */
export function InstallButtons({ className }: { className?: string }) {
  const [bip, setBip] = React.useState<BIPEvent | null>(null);
  const [justInstalled, setJustInstalled] = React.useState(false);
  const [help, setHelp] = React.useState<"android" | "ios" | null>(null);
  // Already running as the installed app? Read from the display-mode media query (server: no).
  const standalone = React.useSyncExternalStore(
    (cb) => { const mq = window.matchMedia("(display-mode: standalone)"); mq.addEventListener("change", cb); return () => mq.removeEventListener("change", cb); },
    () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
    () => false,
  );
  const installed = standalone || justInstalled;

  React.useEffect(() => {
    const onBip = (e: Event) => { e.preventDefault(); setBip(e as BIPEvent); };
    const onInstalled = () => setJustInstalled(true);
    window.addEventListener("beforeinstallprompt", onBip);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onBip); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  const android = async () => {
    // Once the Play Store listing is live, Android users get the real app from there.
    if (env.playStoreUrl) { window.location.href = env.playStoreUrl; return; }
    if (bip) { await bip.prompt(); const { outcome } = await bip.userChoice; if (outcome === "accepted") setJustInstalled(true); return; }
    setHelp("android");
  };

  return (
    <div className={cn("space-y-3", className)}>
      {installed ? (
        <p className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-50 px-4 py-3 text-sm font-semibold text-brand-800"><Check className="h-4 w-4" /> Installed on this device</p>
      ) : (
        <>
          <Badge onClick={() => setHelp("ios")} mark={<AppleMark className="h-6 w-6 shrink-0 text-white" />} top="Download on the" name="App Store" />
          <Badge onClick={android} mark={<PlayMark className="h-6 w-6 shrink-0" />} top="GET IT ON" name="Google Play" />
          <p className="text-[11px] text-ink-3">{env.playStoreUrl ? "iPhone: adds to your home screen from this site." : "Installs straight from this site in a few seconds."}</p>
        </>
      )}
      <BottomSheet open={help !== null} onClose={() => setHelp(null)} title={help === "ios" ? "Add Merta Deal to your iPhone" : "Install Merta Deal on Android"}>
        <ol className="list-decimal space-y-2 pl-5 pt-2 text-sm text-ink-2">
          {help === "ios" ? (
            <>
              <li>Open <b>mertadeal.com</b> in <b>Safari</b>.</li>
              <li>Tap the <Share className="inline h-4 w-4" /> <b>Share</b> button at the bottom.</li>
              <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
            </>
          ) : (
            <>
              <li>Open <b>mertadeal.com</b> in <b>Chrome</b>.</li>
              <li>Tap the <MoreVertical className="inline h-4 w-4" /> menu at the top right.</li>
              <li>Choose <b>Install app</b> (or <b>Add to Home screen</b>).</li>
            </>
          )}
        </ol>
        <p className="mt-4 text-xs text-ink-3">It opens full-screen like an app, works offline for browsing, and gets order updates.</p>
      </BottomSheet>
    </div>
  );
}
