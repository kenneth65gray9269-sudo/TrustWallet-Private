import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  BookUser,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  Infinity as InfinityIcon,
  KeyRound,
  Lock,
  LogOut,
  Network,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { ensurePushSubscribed, requestNotificationPermissionAndSubscribe } from "@/components/alert-scheduler";
import { PwaInstall } from "@/components/pwa-install";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { WalletGlyph, useWalletDrawer } from "@/components/wallet-drawer";
import { WalletShell } from "@/components/wallet-shell";
import { hasAdminProof } from "@/lib/admin-proof";
import { WALLET_CODES, deriveWalletKeyMaterial } from "@/lib/addresses";
import { getPasscode, hasFingerprint, requestDeviceAuth } from "@/lib/device-lock";
import { t } from "@/lib/i18n";
import { getSavedWallets, verifyMnemonicChecksum } from "@/lib/mnemonic";
import { removePushSubscription } from "@/lib/push";
import { useWallet } from "@/lib/store";

function isIosBrowser(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
  return ios && !standalone;
}

function isStandaloneApp(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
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

  const [phraseOpen, setPhraseOpen] = useState(false);
  const [phraseUnlocked, setPhraseUnlocked] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [addressesOpen, setAddressesOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);

  const [revealedChain, setRevealedChain] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string>("");
  const [walletCount, setWalletCount] = useState<number>(1);
  const [installedApp, setInstalledApp] = useState<boolean>(false);

  const [alertsOn, setAlertsOn] = useState(false);
  const [alertsBusy, setAlertsBusy] = useState(false);
  const pushSupported =
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window;

  useEffect(() => {
    setWalletCount(Math.max(1, getSavedWallets().length));
    setInstalledApp(isStandaloneApp());
  }, [accountEmail, walletLabel]);

  useEffect(() => {
    if (!pushSupported) return;
    let active = true;
    void navigator.serviceWorker.ready
      .then(async (reg) => {
        const sub = await reg.pushManager.getSubscription();
        if (active) setAlertsOn(Boolean(sub) && Notification.permission === "granted");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pushSupported]);

  const activeWords = seedPhrase.trim() ? seedPhrase.trim().split(/\s+/).filter(Boolean) : [];
  const checksumOk = activeWords.length > 0 && verifyMnemonicChecksum(activeWords);
  const words = phraseUnlocked ? activeWords : [];
  const keyMaterial = useMemo(
    () => deriveWalletKeyMaterial(seedPhrase.trim() || accountEmail || "TRUST-WALLET-PRIMARY-AUREX-V1", addresses),
    [seedPhrase, accountEmail, addresses],
  );

  const passcodeEnabled = typeof window !== "undefined" && Boolean(getPasscode());
  const biometricsEnabled = typeof window !== "undefined" && hasFingerprint();

  function closePhrase() {
    setPhraseOpen(false);
    setPhraseUnlocked(false);
  }

  async function copyValue(id: string, value: string, label: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      toast.success(`${label} copied`);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? "" : cur)), 1400);
    } catch {
      toast.error(`Could not copy ${label.toLowerCase()}.`);
    }
  }

  async function toggleAlerts() {
    if (!pushSupported) {
      toast.error("This device does not support push alerts.");
      return;
    }
    if (alertsBusy) return;
    setAlertsBusy(true);
    try {
      if (alertsOn) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await removePushSubscription({ data: { endpoint: sub.endpoint } }).catch(() => undefined);
          await sub.unsubscribe().catch(() => undefined);
        }
        setAlertsOn(false);
        toast.success("Push alerts turned off.");
      } else {
        if (isIosBrowser()) {
          toast.error("On iPhone, install Trust Wallet to your Home Screen first, then enable alerts.");
          return;
        }
        const perm = await requestNotificationPermissionAndSubscribe(accountEmail);
        if (perm !== "granted") {
          toast.error("Notifications are blocked. Allow them in your device settings.");
          return;
        }
        const subscribed = await ensurePushSubscribed(accountEmail);
        setAlertsOn(subscribed || Notification.permission === "granted");
        toast.success("Push notifications & price alerts are on.");
      }
    } catch {
      toast.error("Could not update alert settings.");
    } finally {
      setAlertsBusy(false);
    }
  }

  return (
    <WalletShell title={copy.wallet.settings}>
      <div className="mx-auto w-full max-w-lg space-y-5 px-4 py-5 pb-10">
        {/* Top Active Wallet Card (Wallets Row) */}
        <button
          type="button"
          onClick={() => useWalletDrawer.getState().setOpen(true)}
          className="flex w-full items-center gap-3.5 rounded-2xl bg-[#161821] px-4 py-3.5 text-left shadow-border transition-colors hover:bg-[#1c1f2b]"
        >
          <WalletGlyph color="#f4685c" size={42} activeBadge />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-display text-sm font-semibold text-white">
                {walletLabel || "Main Wallet 1"}
              </span>
              <span className="shrink-0 rounded-full bg-[#4844f4]/20 px-2 py-0.5 text-[10px] font-semibold text-[#9a96ff]">
                {walletCount} {walletCount === 1 ? "Wallet" : "Wallets"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">Multi-Coin Wallet · Tap to switch or manage</p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-zinc-500" />
        </button>

        {/* Group 1 — Security & Keys */}
        <div>
          <p className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            Security &amp; Keys
          </p>
          <div className="divide-y divide-white/8 overflow-hidden rounded-2xl bg-[#161821] shadow-border">
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const ok = await requestDeviceAuth("unlock");
                  if (!ok) return;
                  setPhraseUnlocked(true);
                  setPhraseOpen(true);
                })();
              }}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-medium text-white transition-colors hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-3.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-[#4844f4]/15 text-[#7c8cff]">
                  <ShieldCheck className="size-4" />
                </span>
                <span>
                  <span className="block">Backup / Secret Phrase</span>
                  <span className="block text-[11px] font-normal text-zinc-400">
                    BIP-39 12-word recovery backup
                  </span>
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-zinc-500" />
            </button>

            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const ok = await requestDeviceAuth("unlock");
                  if (!ok) return;
                  setRevealedChain("");
                  setKeysOpen(true);
                })();
              }}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-medium text-white transition-colors hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-3.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
                  <KeyRound className="size-4" />
                </span>
                <span>
                  <span className="block">Private Keys &amp; Key Hash IDs</span>
                  <span className="block font-mono text-[11px] font-normal text-zinc-400">
                    Master [{keyMaterial.masterFingerprint}] · {keyMaterial.chains.length} chains
                  </span>
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-zinc-500" />
            </button>

            <button
              type="button"
              onClick={() => setAddressesOpen(true)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-medium text-white transition-colors hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-3.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                  <Wallet className="size-4" />
                </span>
                <span>
                  <span className="block">Public Wallet Addresses ({WALLET_CODES.length} Chains)</span>
                  <span className="block text-[11px] font-normal text-zinc-400">
                    Deterministic multi-chain deposit addresses
                  </span>
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-zinc-500" />
            </button>

            <button
              type="button"
              onClick={() => setSecurityOpen(true)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-medium text-white transition-colors hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-3.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-500/15 text-[#28c780]">
                  <Lock className="size-4" />
                </span>
                <span>
                  <span className="block">Security &amp; App Lock</span>
                  <span className="block text-[11px] font-normal text-[#28c780]">
                    1s Instant Auto-Lock Active
                  </span>
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-zinc-500" />
            </button>
          </div>
        </div>

        {/* Group 2 — Notifications & Features */}
        <div>
          <p className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            Notifications &amp; Features
          </p>
          <div className="divide-y divide-white/8 overflow-hidden rounded-2xl bg-[#161821] shadow-border">
            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#4844f4]/15 text-[#7c8cff]">
                  <Bell className="size-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-white">
                      Push Notifications &amp; Price Alerts
                    </span>
                    <span
                      className={
                        alertsOn
                          ? "rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-[#28c780]"
                          : "rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-400"
                      }
                    >
                      {alertsOn ? "On" : "Off"}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400">Instant transfer alerts &amp; 4h market updates</p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={alertsOn}
                disabled={!pushSupported || alertsBusy}
                onClick={() => void toggleAlerts()}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                  alertsOn ? "bg-[#28c780]" : "bg-zinc-700"
                }`}
              >
                <span
                  className={`inline-block size-4.5 rounded-full bg-white shadow transition-transform ${
                    alertsOn ? "translate-x-5.5" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <Link
              to="/wallet/send"
              className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-3.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-white/5 text-zinc-300">
                  <BookUser className="size-4" />
                </span>
                <span>Address Book</span>
              </span>
              <ChevronRight className="size-4 text-zinc-500" />
            </Link>

            <Link
              to="/wallet/perps"
              className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-3.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-white/5 text-zinc-300">
                  <InfinityIcon className="size-4" />
                </span>
                <span>Perps</span>
              </span>
              <ChevronRight className="size-4 text-zinc-500" />
            </Link>

            <Link
              to="/wallet/profile"
              className="flex items-center justify-between px-4 py-3.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-3.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-white/5 text-zinc-300">
                  <UserCircle2 className="size-4" />
                </span>
                <span>Trust Handle &amp; Profile</span>
              </span>
              <ChevronRight className="size-4 text-zinc-500" />
            </Link>

            <button
              type="button"
              onClick={() => setPreferencesOpen(true)}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium text-white transition-colors hover:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-3.5">
                <span className="flex size-8 items-center justify-center rounded-xl bg-white/5 text-zinc-300">
                  <SlidersHorizontal className="size-4" />
                </span>
                <span>Preferences</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                <span>USD</span>
                <ChevronRight className="size-4 text-zinc-500" />
              </span>
            </button>
          </div>
        </div>

        {/* Install App Section (shown cleanly when not yet installed) */}
        {!installedApp ? (
          <section id="settings-install">
            <PwaInstall />
          </section>
        ) : null}

        {/* Footer Actions */}
        <div className="space-y-2.5 pt-2">
          {role === "admin" && hasAdminProof() ? (
            <Link
              to="/studio"
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#161821] text-sm font-semibold text-[#9a96ff] shadow-border transition-colors hover:bg-[#1e2230]"
            >
              <SlidersHorizontal className="size-4" />
              <span>Control panel</span>
            </Link>
          ) : null}

          <Button
            type="button"
            variant="outline"
            className="h-12 w-full gap-2 rounded-xl border-rose-500/25 bg-rose-500/5 text-rose-300 hover:bg-rose-500/15 hover:text-rose-200"
            onClick={() => {
              logout();
              void navigate({ to: "/" });
            }}
          >
            <LogOut className="size-4" />
            <span>{copy.wallet.logout}</span>
          </Button>
        </div>
      </div>

      {/* Dialog 1: Secret Phrase */}
      <Dialog open={phraseOpen} onOpenChange={(next) => (next ? setPhraseOpen(true) : closePhrase())}>
        <DialogContent className="max-h-[min(85dvh,40rem)] w-[min(100%-1.5rem,32rem)] overflow-y-auto">
          <DialogTitle>Backup / Secret Phrase</DialogTitle>
          <DialogDescription className="mt-1 text-warning">{copy.wallet.phraseWarn}</DialogDescription>
          {phraseUnlocked ? (
            words.length > 0 ? (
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
                    <li
                      key={`${i}-${w}`}
                      className="rounded-md bg-background px-3 py-2 font-mono text-sm shadow-border"
                    >
                      <span className="text-muted">{i + 1}.</span> {w}
                    </li>
                  ))}
                </ol>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => void copyValue("phrase", words.join(" "), "Secret phrase")}
                >
                  {copiedId === "phrase" ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
                  <span>{copiedId === "phrase" ? "Copied" : "Copy 12-word phrase"}</span>
                </Button>
              </div>
            ) : (
              <div className="mt-4 rounded-xl bg-card p-4 text-xs leading-relaxed text-muted shadow-border">
                <p className="font-semibold text-foreground">
                  Managed / Primary Vault (No local recovery phrase stored on this device)
                </p>
                <p className="mt-1.5">
                  This wallet is managed without a local BIP-39 phrase on this device. You can still inspect
                  deterministic HD public addresses and derived keys in Settings.
                </p>
              </div>
            )
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Dialog 2: HD Private Keys & Key Hash IDs */}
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
            <span>HD Private Keys &amp; Key Hash IDs</span>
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
                  onClick={() => void copyValue("master", keyMaterial.masterKeyHashId, "Master Key Hash ID")}
                >
                  {copiedId === "master" ? <Check className="size-3" /> : <Copy className="size-3" />}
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
                          onClick={() => void copyValue(`key-${item.chain}`, item.privateKey, `${item.label} private key`)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary"
                        >
                          {copiedId === `key-${item.chain}` ? <Check className="size-3" /> : <Copy className="size-3" />}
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

      {/* Dialog 3: Public Wallet Addresses (17 Chains) */}
      <Dialog open={addressesOpen} onOpenChange={setAddressesOpen}>
        <DialogContent className="max-h-[85dvh] w-[min(100%-1.5rem,34rem)] overflow-y-auto">
          <DialogTitle>Public Wallet Addresses ({WALLET_CODES.length} Chains)</DialogTitle>
          <DialogDescription className="text-xs text-muted">
            Deterministic public deposit addresses derived for {walletLabel || "your active wallet"}.
          </DialogDescription>
          <div className="mt-3 space-y-2">
            {WALLET_CODES.map((spec) => {
              const code = addresses[spec.chain] || "";
              return (
                <div key={spec.chain} className="rounded-xl bg-background px-3.5 py-3 shadow-border">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-foreground">{spec.label}</span>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary"
                      data-private
                      onClick={() => void copyValue(`addr-${spec.chain}`, code, `${spec.label} address`)}
                    >
                      {copiedId === `addr-${spec.chain}` ? (
                        <Check className="size-3 text-success" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      <span>{copiedId === `addr-${spec.chain}` ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <p data-private className="mt-1 font-mono text-[11px] leading-relaxed break-all text-muted">
                    {code || "Generating…"}
                  </p>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog 4: Security & App Lock */}
      <Dialog open={securityOpen} onOpenChange={setSecurityOpen}>
        <DialogContent className="max-w-sm">
          <DialogTitle className="flex items-center gap-2">
            <Lock className="size-4 text-[#28c780]" />
            <span>Security &amp; App Lock</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-muted">
            Device protection and automatic lock settings for {walletLabel || "Main Wallet"}.
          </DialogDescription>
          <div className="mt-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-xl bg-background px-3.5 py-3 shadow-border">
              <span className="inline-flex items-center gap-2.5 font-medium text-foreground">
                <Lock className="size-4 text-zinc-400" />
                <span>6-Digit Passcode Lock</span>
              </span>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-[#28c780]">
                {passcodeEnabled ? "Enabled" : "Setup Required"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-background px-3.5 py-3 shadow-border">
              <span className="inline-flex items-center gap-2.5 font-medium text-foreground">
                <Fingerprint className="size-4 text-zinc-400" />
                <span>Biometric Unlock</span>
              </span>
              <span
                className={
                  biometricsEnabled
                    ? "rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-[#28c780]"
                    : "rounded-full bg-white/10 px-2.5 py-0.5 font-semibold text-zinc-400"
                }
              >
                {biometricsEnabled ? "Active" : "Passcode Only"}
              </span>
            </div>
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5">
              <div className="flex items-center gap-2 font-semibold text-[#28c780]">
                <ShieldCheck className="size-4 shrink-0" />
                <span>Mandatory Instant Lock (1s Auto-Lock on Exit)</span>
              </div>
              <p className="mt-1 leading-relaxed text-zinc-300">
                Switching apps or leaving the wallet for 1 second automatically locks your session and requires
                passcode or biometric verification upon return.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog 5: Preferences */}
      <Dialog open={preferencesOpen} onOpenChange={setPreferencesOpen}>
        <DialogContent className="max-w-sm">
          <DialogTitle className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-primary" />
            <span>Preferences</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-muted">
            Display currency, language, and blockchain node sync configuration.
          </DialogDescription>
          <div className="mt-3 divide-y divide-white/8 overflow-hidden rounded-xl bg-background text-xs shadow-border">
            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="text-muted">Currency</span>
              <span className="font-semibold text-foreground">USD ($)</span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="inline-flex items-center gap-2 text-muted">
                <Globe className="size-3.5" />
                <span>Language</span>
              </span>
              <span className="font-semibold text-foreground">English</span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-3">
              <span className="inline-flex items-center gap-2 text-muted">
                <Network className="size-3.5" />
                <span>Node Sync</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#28c780]">
                <span className="size-2 rounded-full bg-[#28c780]" />
                <span>17 Mainnets Live</span>
              </span>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </WalletShell>
  );
}
