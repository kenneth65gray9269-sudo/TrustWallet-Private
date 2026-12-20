import { useEffect, useState } from "react";
import { CheckCircle2, Download, MoreVertical, PlusSquare, Share, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { TrustBeforeInstallPromptEvent } from "@/components/pwa-register";

export function PwaInstall() {
  const [deferred, setDeferred] = useState<TrustBeforeInstallPromptEvent | null>(() =>
    typeof window !== "undefined" ? (window.__trustInstallPrompt ?? null) : null,
  );
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const ios =
    typeof navigator !== "undefined" &&
    /iphone|ipad|ipod/i.test(navigator.userAgent) &&
    !("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (standalone) setInstalled(true);
    if (window.__trustInstallPrompt) setDeferred(window.__trustInstallPrompt);

    function onReady() {
      setDeferred(window.__trustInstallPrompt ?? null);
    }
    function onPrompt(e: Event) {
      e.preventDefault();
      const ev = e as TrustBeforeInstallPromptEvent;
      window.__trustInstallPrompt = ev;
      setDeferred(ev);
    }
    function onInstalled() {
      window.__trustInstallPrompt = null;
      setDeferred(null);
      setInstalled(true);
    }
    window.addEventListener("trust-pwa-ready", onReady);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("trust-pwa-ready", onReady);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
        <CheckCircle2 className="size-4 shrink-0 text-[#28c780]" />
        <span>Trust Wallet is installed in standalone native app mode.</span>
      </div>
    );
  }

  async function triggerInstall() {
    const promptEv = deferred ?? window.__trustInstallPrompt ?? null;
    if (!promptEv) {
      setGuideOpen(true);
      return;
    }
    setInstalling(true);
    try {
      await promptEv.prompt();
      const choice = await promptEv.userChoice.catch(() => ({ outcome: "dismissed" as const }));
      if (choice.outcome === "accepted") {
        window.__trustInstallPrompt = null;
        setDeferred(null);
        setInstalled(true);
      }
    } catch {
      setGuideOpen(true);
    } finally {
      setInstalling(false);
    }
  }

  return (
    <>
      <div className="rounded-2xl border border-[#4844f4]/25 bg-gradient-to-br from-[#191d30] via-[#171923] to-[#131622] p-4 shadow-border">
        <div className="flex items-center gap-3.5">
          <img
            src="/icon-192.png"
            alt="Trust Wallet"
            className="size-12 shrink-0 rounded-2xl border border-white/10 shadow-md"
          />
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-semibold text-white">Install Trust Wallet App</p>
            <p className="mt-0.5 text-xs leading-snug text-zinc-400">
              Full-screen WebAPK experience with instant biometric unlock and real-time push alerts.
            </p>
          </div>
        </div>
        <div className="mt-3.5 flex items-center gap-2">
          <Button
            type="button"
            variant="solid"
            disabled={installing}
            className="h-10 flex-1 rounded-full bg-[#4844f4] text-xs font-semibold text-white hover:bg-[#5b57f5]"
            onClick={() => void triggerInstall()}
          >
            <Download className="size-3.5" />
            <span>
              {installing ? "Installing…" : deferred ? "Install Trust Wallet" : "Add to Home Screen"}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-full border-white/15 bg-white/5 px-3.5 text-xs text-zinc-200 hover:bg-white/10"
            onClick={() => setGuideOpen(true)}
          >
            Guide
          </Button>
        </div>
      </div>

      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent className="max-w-sm border-white/10 bg-[#151822] text-white">
          <DialogTitle className="flex items-center gap-2 font-display text-base">
            <Smartphone className="size-4 text-[#5b57f5]" />
            <span>Install Trust Wallet</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-400">
            Install Trust Wallet directly on your Home Screen so it opens without any browser address bar.
          </DialogDescription>
          <ol className="mt-3 space-y-2.5 text-xs text-zinc-200">
            {ios ? (
              <>
                <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] p-3">
                  <Share className="mt-0.5 size-4 shrink-0 text-[#5b57f5]" />
                  <span>
                    1. Tap the Safari <strong className="text-white">Share</strong> button at the bottom of your screen.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] p-3">
                  <PlusSquare className="mt-0.5 size-4 shrink-0 text-[#28c780]" />
                  <span>
                    2. Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] p-3">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#28c780]" />
                  <span>
                    3. Tap <strong className="text-white">Add</strong> and launch Trust Wallet from your Home Screen.
                  </span>
                </li>
              </>
            ) : (
              <>
                <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] p-3">
                  <MoreVertical className="mt-0.5 size-4 shrink-0 text-[#5b57f5]" />
                  <span>
                    1. Tap the browser menu (<strong className="text-white">⋮</strong>) in the top-right corner.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] p-3">
                  <Download className="mt-0.5 size-4 shrink-0 text-[#28c780]" />
                  <span>
                    2. Choose <strong className="text-white">Install app</strong> or{" "}
                    <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] p-3">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#28c780]" />
                  <span>
                    3. Confirm <strong className="text-white">Install</strong> — Trust Wallet launches full-screen as an installed app.
                  </span>
                </li>
              </>
            )}
          </ol>
        </DialogContent>
      </Dialog>
    </>
  );
}
