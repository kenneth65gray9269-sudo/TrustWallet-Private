import { useEffect, useState } from "react";
import {
  ArrowDown,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Download,
  MoreVertical,
  PlusSquare,
  Smartphone,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { requestNotificationPermissionAndSubscribe } from "@/components/alert-scheduler";
import type { TrustBeforeInstallPromptEvent } from "@/components/pwa-register";
import { Button } from "@/components/ui/button";
import { useWallet } from "@/lib/store";

function AppleShareBadge({ size = "md" }: { size?: "sm" | "md" }) {
  const boxCls =
    size === "sm"
      ? "inline-flex size-5 items-center justify-center rounded-md bg-[#0A84FF] text-white align-middle"
      : "flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#0A84FF] text-white shadow-md shadow-[#0A84FF]/30";
  const svgCls = size === "sm" ? "size-3.5" : "size-5";
  return (
    <span className={boxCls} aria-hidden="true">
      <svg viewBox="0 0 24 24" className={svgCls} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v12" />
        <path d="m8 7 4-4 4 4" />
        <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
      </svg>
    </span>
  );
}

function AppleAddHomeBadge() {
  return (
    <span
      className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white"
      aria-hidden="true"
    >
      <PlusSquare className="size-5" />
    </span>
  );
}

export function PwaInstall() {
  const accountEmail = useWallet((s) => s.accountEmail);
  const [deferred, setDeferred] = useState<TrustBeforeInstallPromptEvent | null>(() =>
    typeof window !== "undefined" ? (window.__trustInstallPrompt ?? null) : null,
  );
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">("unsupported");

  const [envFlags, setEnvFlags] = useState({
    isIos: false,
    isIosChrome: false,
    isInAppBrowser: false,
  });

  useEffect(() => {
    const ua = navigator.userAgent || "";
    const isIos = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    const isIosChrome = isIos && /crios/i.test(ua);
    const isInAppBrowser = isIos && /fbav|instagram|telegram|line|twitter|wv/i.test(ua);
    setEnvFlags({ isIos, isIosChrome, isInAppBrowser });

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setInstalled(standalone);

    if ("Notification" in window) {
      setNotifPerm(Notification.permission);
    }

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
      setGuideOpen(false);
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

  async function handleEnableStandalonePush() {
    if (enablingPush) return;
    setEnablingPush(true);
    try {
      const perm = await requestNotificationPermissionAndSubscribe(accountEmail);
      setNotifPerm(perm);
      if (perm === "granted") {
        toast.success("Push notifications activated!");
      } else if (perm === "denied") {
        toast.error("Notifications blocked. Enable them in Settings → Notifications → Trust Wallet.");
      }
    } catch {
      toast.error("Could not activate push notifications.");
    } finally {
      setEnablingPush(false);
    }
  }

  async function handleCopySafariLink() {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedLink(true);
      toast.success("Link copied — paste it into Safari to install.");
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      toast.error("Could not copy link.");
    }
  }

  async function triggerInstall() {
    if (envFlags.isIos) {
      setGuideOpen(true);
      return;
    }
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

  // Standalone (Installed WebAPK / iOS Home Screen App)
  if (installed) {
    if (notifPerm === "default") {
      return (
        <div className="rounded-2xl border border-[#0A84FF]/35 bg-gradient-to-br from-[#12203b] via-[#161b2c] to-[#121622] p-4 shadow-border">
          <div className="flex items-center gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#0A84FF]/20 text-[#4da3ff]">
              <Bell className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-semibold text-white">
                {envFlags.isIos ? "Enable iPhone Push Notifications" : "Enable Push Notifications"}
              </p>
              <p className="mt-0.5 text-xs leading-snug text-zinc-300">
                Receive instant on-chain send/receive receipts and price alerts directly on your lock screen.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="solid"
            disabled={enablingPush}
            onClick={() => void handleEnableStandalonePush()}
            className="mt-3.5 h-10 w-full rounded-full bg-[#0A84FF] text-xs font-semibold text-white hover:bg-[#2391ff]"
          >
            <Bell className="size-3.5" />
            <span>
              {enablingPush
                ? "Activating…"
                : envFlags.isIos
                  ? "Enable iPhone Push Notifications"
                  : "Enable Push Notifications"}
            </span>
          </Button>
        </div>
      );
    }

    if (notifPerm === "granted") {
      return (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          <CheckCircle2 className="size-4 shrink-0 text-[#28c780]" />
          <span>Trust Wallet is installed in standalone native app mode · Push Alerts Active</span>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
        <CheckCircle2 className="size-4 shrink-0 text-[#28c780]" />
        <span>Trust Wallet is installed in standalone native app mode.</span>
      </div>
    );
  }

  return (
    <>
      <div className="rounded-2xl border border-[#4844f4]/25 bg-gradient-to-br from-[#191d30] via-[#171923] to-[#131622] p-4 shadow-border">
        <div className="flex items-center gap-3.5">
          <img
            src={envFlags.isIos ? "/apple-touch-icon.png" : "/icon-192.png"}
            alt="Trust Wallet"
            className="size-12 shrink-0 rounded-[13px] border border-white/10 shadow-md"
          />
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-semibold text-white">
              {envFlags.isIos ? "Install Trust Wallet on iPhone" : "Install Trust Wallet App"}
            </p>
            <p className="mt-0.5 text-xs leading-snug text-zinc-400">
              {envFlags.isIos
                ? "Full-screen iOS Home Screen app with Face ID unlock and native push alerts."
                : "Full-screen WebAPK experience with instant biometric unlock and real-time push alerts."}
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
              {installing
                ? "Installing…"
                : envFlags.isIos
                  ? "Install on iPhone"
                  : deferred
                    ? "Install Trust Wallet"
                    : "Add to Home Screen"}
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

      {/* Native iOS Frosted-Glass Bottom Sheet / Android Install Guide */}
      {guideOpen ? (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/70 backdrop-blur-sm sm:items-center sm:justify-center"
          onClick={() => setGuideOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install Trust Wallet"
            onClick={(e) => e.stopPropagation()}
            className="relative mx-auto w-full max-w-md rounded-t-[28px] border border-white/15 bg-[#121521]/92 px-5 pt-3 pb-[calc(var(--safe-bottom)+5.25rem)] text-white shadow-2xl backdrop-blur-2xl sm:rounded-3xl sm:pb-6"
          >
            {/* iOS Grab Handle */}
            <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-white/25 sm:hidden" />

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              aria-label="Close install guide"
              className="absolute top-4 right-4 flex size-8 items-center justify-center rounded-full bg-white/10 text-zinc-300 hover:bg-white/20 hover:text-white"
            >
              <X className="size-4" />
            </button>

            {/* App Identity Header */}
            <div className="flex items-center gap-3.5 pr-8">
              <img
                src="/apple-touch-icon.png"
                alt="Trust Wallet"
                className="size-14 shrink-0 rounded-[14px] border border-white/15 shadow-lg"
              />
              <div>
                <h2 className="font-display text-base font-bold text-white">Trust Wallet</h2>
                <p className="mt-0.5 text-xs text-zinc-300">
                  {envFlags.isIos
                    ? "iOS Full-Screen App · Face ID & Push Notifications"
                    : "Standalone App · Biometric Lock & Push Alerts"}
                </p>
              </div>
            </div>

            {/* Step-by-Step Visual Instructions */}
            <ol className="mt-5 space-y-2.5 text-xs text-zinc-200">
              {envFlags.isIos ? (
                <>
                  <li className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                    <AppleShareBadge />
                    <span className="leading-relaxed">
                      {envFlags.isIosChrome ? (
                        <>
                          1. Tap the <strong className="text-white">Share icon</strong>{" "}
                          <AppleShareBadge size="sm" /> in the{" "}
                          <strong className="text-white">top-right address bar</strong> of Chrome.
                        </>
                      ) : (
                        <>
                          1. Tap the <strong className="text-white">Share button</strong>{" "}
                          <AppleShareBadge size="sm" /> in the{" "}
                          <strong className="text-white">bottom toolbar</strong> of Safari.
                        </>
                      )}
                    </span>
                  </li>
                  <li className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                    <AppleAddHomeBadge />
                    <span className="leading-relaxed">
                      2. Scroll down the share menu and tap{" "}
                      <strong className="text-white">Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-[#28c780]">
                      <CheckCircle2 className="size-5" />
                    </span>
                    <span className="leading-relaxed">
                      3. Tap <strong className="text-white">Add</strong> in the top-right corner — Trust Wallet
                      appears on your iPhone Home Screen as a full-screen native app.
                    </span>
                  </li>
                </>
              ) : (
                <>
                  <li className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#4844f4]/20 text-[#7c8cff]">
                      <MoreVertical className="size-5" />
                    </span>
                    <span className="leading-relaxed">
                      1. Tap the browser menu (<strong className="text-white">⋮</strong>) in the top-right corner.
                    </span>
                  </li>
                  <li className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-[#28c780]">
                      <Download className="size-5" />
                    </span>
                    <span className="leading-relaxed">
                      2. Choose <strong className="text-white">Install app</strong> or{" "}
                      <strong className="text-white">Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-[#28c780]">
                      <Smartphone className="size-5" />
                    </span>
                    <span className="leading-relaxed">
                      3. Confirm <strong className="text-white">Install</strong> — Trust Wallet launches full-screen
                      without any browser URL bar.
                    </span>
                  </li>
                </>
              )}
            </ol>

            {/* In-App Browser (Telegram / Instagram / Facebook / WebView) Helper */}
            {envFlags.isInAppBrowser ? (
              <div className="mt-4 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs">
                <p className="text-amber-200">
                  You&apos;re viewing inside an in-app browser. Open in Safari to add Trust Wallet to your Home Screen:
                </p>
                <Button
                  type="button"
                  variant="solid"
                  onClick={() => void handleCopySafariLink()}
                  className="mt-2.5 h-9 w-full rounded-full bg-[#0A84FF] text-xs font-semibold text-white hover:bg-[#2391ff]"
                >
                  {copiedLink ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  <span>{copiedLink ? "Link Copied for Safari" : "Copy Link to Open in Safari"}</span>
                </Button>
              </div>
            ) : null}
          </div>

          {/* Floating Animated Safari Bottom Toolbar Pointer */}
          {envFlags.isIos && !envFlags.isIosChrome ? (
            <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--safe-bottom)+0.75rem)] z-[60] flex justify-center px-4">
              <div className="inline-flex animate-bounce items-center gap-2 rounded-full border border-[#0A84FF]/60 bg-[#0c1428]/95 px-4 py-2 text-xs font-semibold text-white shadow-xl shadow-[#0A84FF]/30 backdrop-blur-xl">
                <ArrowDown className="size-4 text-[#4da3ff]" />
                <span>Tap Safari&apos;s Share</span>
                <AppleShareBadge size="sm" />
                <span>button below</span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
