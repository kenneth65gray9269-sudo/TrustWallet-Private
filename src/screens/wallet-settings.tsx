import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  BookUser,
  Check,
  ChevronRight,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Infinity as InfinityIcon,
  KeyRound,
  Lock,
  QrCode,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PwaInstall } from "@/components/pwa-install";
import { WalletShell } from "@/components/wallet-shell";
import { hasAdminProof } from "@/lib/admin-proof";
import { WALLET_CODES, demoSeedPhrase, deriveWalletKeyMaterial } from "@/lib/addresses";
import { t } from "@/lib/i18n";
import { verifyMnemonicChecksum } from "@/lib/mnemonic";
import { getPushPublicKey, removePushSubscription, runDueAlerts, savePushSubscription } from "@/lib/push";
import { requestDeviceAuth } from "@/lib/device-lock";
import { useWallet } from "@/lib/store";

function keyBytes(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function iosBrowser() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
  return ios && !standalone;
}

function AlertToggle() {
  const email = useWallet((s) => s.accountEmail);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const supported = typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;

  useEffect(() => {
    if (!supported) return;
    void navigator.serviceWorker.ready.then(async (reg) => {
      const sub = await reg.pushManager.getSubscription();
      setOn(Boolean(sub));
    });
  }, [supported]);

  async function enable() {
    if (!supported) {
      toast.error("This phone does not support alerts.");
      return;
    }
    if (iosBrowser()) {
      toast.error("On iPhone, install the app to your home screen first, then turn alerts on.");
      return;
    }
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("Notifications are blocked. Allow them in the phone settings.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await getPushPublicKey();
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(publicKey),
        }));
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("subscription");
      await savePushSubscription({
        data: { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth }, email },
      });
      await runDueAlerts({ data: { force: true } });
      setOn(true);
      toast.success("Alerts are on. A price alert and a wallet alert were sent.");
    } catch {
      toast.error("Could not turn alerts on.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription({ data: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      }
      setOn(false);
      toast.success("Alerts are off.");
    } catch {
      toast.error("Could not turn alerts off.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10">
      <h2 className="text-sm font-medium text-muted">Alerts</h2>
      <p className="mt-2 text-xs text-muted">
        Prices every 4 hours. Wallet value every 2 hours. A notification with the amount is sent when you send or receive. On iPhone, install the app first, then allow notifications.
      </p>
      <Button
        type="button"
        variant={on ? "outline" : "solid"}
        className="mt-4 w-full"
        disabled={!supported || busy}
        onClick={() => void (on ? disable() : enable())}
      >
        {on ? "Turn off alerts" : "Turn on alerts"}
      </Button>
    </section>
  );
}

export function WalletSettingsScreen() {
  const logout = useWallet((s) => s.logout);
  const addresses = useWallet((s) => s.addresses);
  const role = useWallet((s) => s.role);
  const accountEmail = useWallet((s) => s.accountEmail);
  const seedPhrase = useWallet((s) => s.seedPhrase);
  const walletLabel = useWallet((s) => s.walletLabel);
  const copy = t();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [revealedChain, setRevealedChain] = useState<string>("");
  const [copiedKeyId, setCopiedKeyId] = useState<string>("");
  const [unlocked, setUnlocked] = useState(false);
  const [autoLockMins, setAutoLockMins] = useState<string>(() => {
    try {
      return localStorage.getItem("wallet-auto-lock-mins") || "15";
    } catch {
      return "15";
    }
  });
  const activeWords = seedPhrase ? seedPhrase.trim().split(/\s+/).filter(Boolean) : demoSeedPhrase();
  const checksumOk = verifyMnemonicChecksum(activeWords);
  const words = unlocked ? activeWords : [];
  const keyMaterial = useMemo(
    () => deriveWalletKeyMaterial(seedPhrase.trim() || accountEmail || "TRUST-WALLET-PRIMARY-AUREX-V1", addresses),
    [seedPhrase, accountEmail, addresses],
  );

  function closePhrase() {
    setOpen(false);
    setUnlocked(false);
  }

  return (
    <WalletShell title={copy.wallet.settings}>
      <div className="mx-auto w-full max-w-lg px-4 py-5">
        {/* Authentic Trust Wallet Settings Directory (01:07.5s) */}
        <div className="divide-y divide-white/8 rounded-2xl bg-[#161821]">
          <Link
            to="/wallet/profile"
            className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-3.5">
              <Crown className="size-4 text-amber-400" />
              <span>Trust Premium</span>
            </span>
            <ChevronRight className="size-4 text-zinc-500" />
          </Link>

          <Link
            to="/wallet/send"
            className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-3.5">
              <BookUser className="size-4 text-zinc-300" />
              <span>Address book</span>
            </span>
            <ChevronRight className="size-4 text-zinc-500" />
          </Link>

          <button
            type="button"
            onClick={() => {
              void (async () => {
                const ok = await requestDeviceAuth("unlock");
                if (!ok) return;
                setUnlocked(true);
                setOpen(true);
              })();
            }}
            className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-white hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-3.5">
              <Lock className="size-4 text-zinc-300" />
              <span>Security</span>
            </span>
            <ChevronRight className="size-4 text-zinc-500" />
          </button>

          <a
            href="#settings-notifications"
            className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-3.5">
              <Bell className="size-4 text-zinc-300" />
              <span>Notifications</span>
            </span>
            <ChevronRight className="size-4 text-zinc-500" />
          </a>

          <Link
            to="/wallet/profile"
            className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-3.5">
              <SlidersHorizontal className="size-4 text-zinc-300" />
              <span>Preferences</span>
            </span>
            <ChevronRight className="size-4 text-zinc-500" />
          </Link>

          <Link
            to="/wallet/perps"
            className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-3.5">
              <InfinityIcon className="size-4 text-zinc-300" />
              <span>Perps</span>
            </span>
            <ChevronRight className="size-4 text-zinc-500" />
          </Link>

          <a
            href="#settings-install"
            className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-3.5">
              <QrCode className="size-4 text-zinc-300" />
              <span>Sync to Extension</span>
            </span>
            <ChevronRight className="size-4 text-zinc-500" />
          </a>

          <Link
            to="/security"
            className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-3.5">
              <Shield className="size-4 text-zinc-300" />
              <span>About</span>
            </span>
            <ChevronRight className="size-4 text-zinc-500" />
          </Link>
        </div>

        <section id="settings-install" className="mt-8">
          <h2 className="text-sm font-medium text-muted">Install app</h2>
          <div className="mt-3">
            <PwaInstall />
          </div>
        </section>

        <div id="settings-notifications">
          <AlertToggle />
        </div>

        <section className="mt-10">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-medium text-muted">Auto-Lock Security Timer</h2>
              <p className="mt-1 text-xs text-muted">
                Require passcode or biometric unlock after inactivity.
              </p>
            </div>
            <select
              value={autoLockMins}
              onChange={(e) => {
                const val = e.target.value;
                setAutoLockMins(val);
                try {
                  localStorage.setItem("wallet-auto-lock-mins", val);
                } catch {
                  /* ignore */
                }
                toast.success(`Auto-lock timer set to ${val === "0" ? "Immediate" : val === "never" ? "Never" : `${val} minutes`}`);
              }}
              className="h-9 rounded-lg bg-[#161821] px-3 text-xs font-semibold text-white shadow-border"
            >
              <option value="0">Immediate</option>
              <option value="1">After 1 minute</option>
              <option value="5">After 5 minutes</option>
              <option value="15">After 15 minutes</option>
              <option value="30">After 30 minutes</option>
              <option value="never">Never</option>
            </select>
          </div>
        </section>

        <section className="mt-10">
          <h2 className="text-sm font-medium text-muted">{copy.wallet.phrase} ({walletLabel})</h2>
          <p className="mt-2 text-xs text-muted">Protected by your wallet passcode or biometric lock.</p>
          <Button
            type="button"
            variant="outline"
            className="mt-4 w-full"
            onClick={() => {
              void (async () => {
                const ok = await requestDeviceAuth("unlock");
                if (!ok) return;
                setUnlocked(true);
                setOpen(true);
              })();
            }}
          >
            Show secret phrase
          </Button>
        </section>

        <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : closePhrase())}>
          <DialogContent className="max-h-[min(85dvh,40rem)] w-[min(100%-1.5rem,32rem)] overflow-y-auto">
            <DialogTitle>Secret phrase</DialogTitle>
            <DialogDescription className="mt-2 text-warning">{copy.wallet.phraseWarn}</DialogDescription>
            {unlocked ? (
              <div data-private className="mt-4 space-y-3">
                <div className="flex items-center justify-between rounded-lg bg-card px-3 py-2 text-xs">
                  <span className="text-muted">BIP-39 Checksum</span>
                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-success">
                    <ShieldCheck className="size-3.5" />
                    {checksumOk ? "SHA-256 Verified" : "Deterministic Seed"}
                  </span>
                </div>
                <ol className="grid grid-cols-2 gap-2">
                  {words.map((w, i) => (
                    <li key={`${i}-${w}`} className="rounded-md bg-background px-3 py-2 font-mono text-sm shadow-border">
                      <span className="text-muted">{i + 1}.</span> {w}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>

        <section className="mt-8 rounded-2xl bg-card p-4 shadow-border">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" />
              <h2 className="text-sm font-semibold text-foreground">Private Keys & Key Hash IDs</h2>
            </div>
            <span className="rounded-md bg-primary/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
              [{keyMaterial.masterFingerprint}]
            </span>
          </div>
          <p className="mt-1.5 text-xs text-muted">
            Inspect deterministic HD private keys (WIF, secp256k1 Hex, Ed25519 Base58, Bech32) and Key Hash IDs for all{" "}
            {keyMaterial.chains.length} blockchain networks.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-3 w-full gap-2"
            onClick={() => {
              void (async () => {
                const ok = await requestDeviceAuth("unlock");
                if (!ok) return;
                setRevealedChain("");
                setKeysOpen(true);
              })();
            }}
          >
            <KeyRound className="size-4" />
            Export Private Keys & Hash IDs
          </Button>
        </section>

        <Dialog
          open={keysOpen}
          onOpenChange={(next) => {
            setKeysOpen(next);
            if (!next) setRevealedChain("");
          }}
        >
          <DialogContent className="max-h-[88dvh] w-[min(100%-1.5rem,36rem)] overflow-y-auto">
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" />
              <span>HD Private Keys & Key Hash IDs</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-warning">
              Never share private keys with anyone. Anyone with a private key controls funds on that blockchain.
            </DialogDescription>

            <div data-private className="mt-3 space-y-3">
              <div className="rounded-xl bg-background p-3 text-xs shadow-border">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Master Key Hash ID</span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-primary"
                    onClick={() => {
                      void navigator.clipboard.writeText(keyMaterial.masterKeyHashId).then(() => {
                        setCopiedKeyId("master");
                        toast.success("Master Key Hash ID copied");
                        setTimeout(() => setCopiedKeyId(""), 1400);
                      });
                    }}
                  >
                    {copiedKeyId === "master" ? <Check className="size-3" /> : <Copy className="size-3" />}
                    Copy
                  </button>
                </div>
                <p className="mt-1 font-mono text-[11px] break-all text-foreground">{keyMaterial.masterKeyHashId}</p>
                <p className="mt-1 font-mono text-[10px] text-muted">
                  BIP-32 Master Fingerprint: {keyMaterial.masterFingerprint}
                </p>
              </div>

              {keyMaterial.chains.map((item) => {
                const shown = revealedChain === item.chain;
                return (
                  <div key={item.chain} className="rounded-xl bg-background p-3 text-xs shadow-border">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-foreground">{item.label}</span>
                        <span className="ms-2 rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {item.derivationPath}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-primary">{item.keyHashId}</span>
                    </div>

                    <p className="mt-1 font-mono text-[11px] break-all text-muted">Address: {item.address}</p>

                    <div className="mt-2 rounded-lg bg-card p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-muted">{item.privateKeyFormat}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setRevealedChain(shown ? "" : item.chain)}
                            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-foreground"
                          >
                            {shown ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                            {shown ? "Hide" : "Reveal"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(item.privateKey).then(() => {
                                setCopiedKeyId(item.chain);
                                toast.success(`${item.label} private key copied`);
                                setTimeout(() => setCopiedKeyId(""), 1400);
                              });
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary"
                          >
                            {copiedKeyId === item.chain ? <Check className="size-3" /> : <Copy className="size-3" />}
                            Copy
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 font-mono text-[11px] break-all text-foreground">
                        {shown ? item.privateKey : "•".repeat(44)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </DialogContent>
        </Dialog>

        <section className="mt-10">
          <h2 className="text-sm font-medium text-muted">{copy.wallet.addresses}</h2>
          <p className="mt-1.5 text-xs text-muted">
            Deterministic public addresses across {WALLET_CODES.length} supported blockchain networks.
          </p>
          <div className="mt-3 grid gap-2">
            {WALLET_CODES.map((spec) => {
              const code = addresses[spec.chain] || "";
              return (
                <div key={spec.chain} className="rounded-xl bg-card px-4 py-3 shadow-border">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">{spec.label}</span>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary"
                      data-private
                      onClick={() => {
                        if (!code) return;
                        void navigator.clipboard.writeText(code).then(
                          () => toast.success(`${spec.label} address copied`),
                          () => toast.error("Could not copy address."),
                        );
                      }}
                    >
                      <Copy className="size-3" />
                      <span>Copy</span>
                    </button>
                  </div>
                  <p data-private className="mt-1 font-mono text-[12px] leading-relaxed break-all text-muted">
                    {code || "Generating…"}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {role === "admin" && hasAdminProof() ? (
          <Link
            to="/studio"
            className="mt-10 flex h-12 items-center justify-center rounded-md bg-card text-sm shadow-border"
          >
            Control panel
          </Link>
        ) : (
          <div className="mt-10" />
        )}

        <Button
          variant="outline"
          className="mt-3 w-full"
          onClick={() => {
            logout();
            void navigate({ to: "/" });
          }}
        >
          {copy.wallet.logout}
        </Button>
      </div>
    </WalletShell>
  );
}
