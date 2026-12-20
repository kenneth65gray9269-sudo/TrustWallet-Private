import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { create } from "zustand";
import {
  Check,
  Eye,
  EyeOff,
  LifeBuoy,
  LogOut,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { useMarketMap } from "@/hooks/use-markets";
import { loadOwnedWallets } from "@/lib/accounts";
import { adminProof, hasAdminProof } from "@/lib/admin-proof";
import { usdPrice } from "@/lib/coins";
import { formatUsdFull } from "@/lib/format";
import { t } from "@/lib/i18n";
import { getSavedWallets, type SavedWalletEntry } from "@/lib/mnemonic";
import { useSite } from "@/lib/site-store";
import { useWallet } from "@/lib/store";
import { cn } from "@/lib/utils";

const AVATAR_PALETTE = [
  "#f4685c", // Main Wallet 1 coral-red
  "#f5bd2e", // Main Wallet 2 gold
  "#84e300", // Main Wallet 3 lime
  "#f59e2e", // Main Wallet 4 amber
  "#f4685c", // Main Wallet 5 coral
  "#f4685c", // Main Wallet 6 coral
  "#f59e2e", // Wallet 7 orange
  "#eb34e1", // Wallet 8 magenta
];

interface WalletDrawerStore {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
}

export const useWalletDrawer = create<WalletDrawerStore>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}));

export function WalletGlyph({
  color = "#f4685c",
  size = 36,
  activeBadge = false,
}: {
  color?: string;
  size?: number;
  activeBadge?: boolean;
}) {
  const iconPx = Math.round(size * 0.54);
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full text-white select-none"
      style={{ width: size, height: size, background: color }}
    >
      <svg
        viewBox="0 0 24 24"
        style={{ width: iconPx, height: iconPx }}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a2 2 0 0 1 2 2v2.5" />
        <rect x="4" y="7" width="16" height="12" rx="2.6" />
        <path d="M15.5 13h4.5" />
      </svg>
      {activeBadge ? (
        <span className="absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full bg-[#4a46ff] text-white ring-2 ring-[#161821]">
          <Check className="size-2.5" strokeWidth={3} />
        </span>
      ) : null}
    </span>
  );
}

export function WalletAvatarButton({ className }: { className?: string }) {
  const open = useWalletDrawer((s) => s.open);
  const toggle = useWalletDrawer((s) => s.toggle);
  const accountEmail = useWallet((s) => s.accountEmail);
  const storeWalletLabel = useWallet((s) => s.walletLabel);
  const site = useSite();
  const [idx, setIdx] = useState(0);
  const [count, setCount] = useState(1);

  useEffect(() => {
    const list = getSavedWallets();
    setCount(list.length);
    const ordered = [...list].sort((a, b) => a.addedAt - b.addedAt);
    const found = ordered.findIndex((w) => w.email.toLowerCase() === accountEmail.toLowerCase());
    setIdx(found >= 0 ? found : 0);
  }, [accountEmail, open]);

  const walletLabel =
    storeWalletLabel?.trim() || (site.walletName.trim() === "Main Wallet" ? "Main Wallet 1" : site.walletName);
  const color = AVATAR_PALETTE[idx % AVATAR_PALETTE.length];

  return (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={open}
      aria-label={`${walletLabel} (${count} wallets)`}
      className={cn(
        "relative inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95",
        className,
      )}
    >
      <WalletGlyph color={color} size={38} />
    </button>
  );
}

export function WalletDrawerHost() {
  const open = useWalletDrawer((s) => s.open);
  const setOpen = useWalletDrawer((s) => s.setOpen);
  const holdings = useWallet((s) => s.holdings);
  const hide = useWallet((s) => s.hideBalances);
  const toggleHide = useWallet((s) => s.toggleHideBalances);
  const role = useWallet((s) => s.role);
  const accountEmail = useWallet((s) => s.accountEmail);
  const profile = useWallet((s) => s.profile);
  const storeWalletLabel = useWallet((s) => s.walletLabel);
  const connectSeedWallet = useWallet((s) => s.connectSeedWallet);
  const logout = useWallet((s) => s.logout);
  const site = useSite();
  const copy = t();
  const markets = useMarketMap();
  const navigate = useNavigate();

  const [savedWallets, setSavedWallets] = useState<SavedWalletEntry[]>([]);
  const [ownedHoldingsMap, setOwnedHoldingsMap] = useState<
    Record<string, { label: string; holdings: { id: string; amount: number }[] }>
  >({});
  const [switchingEmail, setSwitchingEmail] = useState("");
  const [addExpanded, setAddExpanded] = useState(false);

  const walletLabel =
    storeWalletLabel?.trim() || (site.walletName.trim() === "Main Wallet" ? "Main Wallet 1" : site.walletName);

  useEffect(() => {
    if (!open) return;
    const list = [...getSavedWallets()].sort((a, b) => a.addedAt - b.addedAt);
    setSavedWallets(list);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, accountEmail, setOpen]);

  useEffect(() => {
    if (!open || import.meta.env.VITE_PAGES === "true") return;
    const list = getSavedWallets();
    if (!list.length) return;
    let cancelled = false;
    void loadOwnedWallets({
      data: {
        items: list
          .filter((w) => w.email && w.token)
          .map((w) => ({ email: w.email, token: w.token })),
      },
    })
      .then((res) => {
        if (cancelled || !res?.ok) return;
        const next: Record<string, { label: string; holdings: { id: string; amount: number }[] }> = {};
        for (const item of res.wallets) {
          next[item.email.toLowerCase()] = { label: item.label, holdings: item.holdings };
        }
        setOwnedHoldingsMap(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, accountEmail]);

  if (!open) return null;

  const activeTotalUsd = holdings.reduce(
    (sum, h) => sum + h.amount * usdPrice(h.id, markets[h.id]?.price),
    0,
  );
  const ordered = savedWallets.length > 0 ? savedWallets : [];
  const activeIdx = Math.max(
    0,
    ordered.findIndex((w) => w.email.toLowerCase() === accountEmail.toLowerCase()),
  );
  const activeColor = AVATAR_PALETTE[activeIdx % AVATAR_PALETTE.length];
  const username = [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim();

  function startWalletOnboarding(mode: "new" | "import") {
    setOpen(false);
    setAddExpanded(false);
    try {
      sessionStorage.setItem("trust-welcome-mode", mode);
    } catch {
      /* ignore */
    }
    void navigate({ to: "/login" });
  }

  return (
    <div className="fixed inset-0 z-50 flex">
      <button
        type="button"
        aria-label="Close wallet drawer"
        onClick={() => setOpen(false)}
        className="fixed inset-0 bg-black/65 backdrop-blur-[1.5px]"
      />

      <aside className="relative z-10 flex h-dvh w-[84%] max-w-[336px] flex-col bg-[#161821] text-white shadow-[18px_0_50px_rgba(0,0,0,0.65)]">
        {/* Top Active Wallet Profile Block (01:01.5s) */}
        <div className="border-b border-white/8 px-5 pt-6 pb-4">
          <div className="flex items-center justify-between">
            <WalletGlyph color={activeColor} size={46} />
            <button
              type="button"
              onClick={toggleHide}
              className="flex size-9 items-center justify-center rounded-full bg-[#222532] text-zinc-300 hover:text-white"
              aria-label={hide ? copy.wallet.show : copy.wallet.hide}
            >
              {hide ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
            </button>
          </div>
          <p className="mt-3.5 font-display text-lg font-bold text-white">{walletLabel}</p>
          <p className="mt-0.5 font-mono text-xs text-zinc-400 tabular">
            {hide ? "••••" : formatUsdFull(activeTotalUsd)}
          </p>
          <Link
            to="/wallet/profile"
            onClick={() => setOpen(false)}
            className="mt-1.5 inline-block text-xs font-semibold text-[#7b78ff] hover:underline"
          >
            {username && !username.startsWith("Main Wallet") ? `@${username.replace(/\s+/g, "").toLowerCase()}` : "Create username"}
          </Link>
        </div>

        {/* Multi-coin Wallet List (01:03.0s) */}
        <div className="flex-1 overflow-y-auto px-3 py-3">
          <div className="flex items-center justify-between px-2 pb-2">
            <span className="text-xs font-medium text-zinc-400">Multi-coin Wallet</span>
            <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
              My Wallets ({Math.max(1, ordered.length)})
            </span>
          </div>

          <div className="space-y-1">
            {ordered.length > 0 ? (
              ordered.map((w, i) => {
                const key = w.email.toLowerCase();
                const active = key === accountEmail.toLowerCase();
                const remoteInfo = ownedHoldingsMap[key];
                const walletHoldings = active ? holdings : (remoteInfo?.holdings ?? []);
                const walletUsd = walletHoldings.reduce(
                  (sum, h) => sum + h.amount * usdPrice(h.id, markets[h.id]?.price),
                  0,
                );
                const displayLabel = active
                  ? walletLabel
                  : remoteInfo?.label || w.label || `Main Wallet ${i + 1}`;
                const avatarColor = AVATAR_PALETTE[i % AVATAR_PALETTE.length];

                return (
                  <div
                    key={w.email}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-2xl px-2.5 py-2.5 transition-colors",
                      active ? "bg-[#202330]" : "hover:bg-white/5",
                    )}
                  >
                    <button
                      type="button"
                      disabled={Boolean(switchingEmail)}
                      onClick={() => {
                        if (active) {
                          setOpen(false);
                          return;
                        }
                        setSwitchingEmail(w.email);
                        const preserveAdmin = role === "admin" && hasAdminProof();
                        if (!w.phrase.trim() || w.email.toLowerCase() === "akbarmousavi1356@gmail.com") {
                          void (async () => {
                            try {
                              const { prepareWalletSwitch, reloadSessionWallet, setHoldPush } =
                                await import("@/lib/cloud-sync");
                              prepareWalletSwitch();
                              setHoldPush(true);
                              const validToken =
                                w.token &&
                                w.token.length >= 20 &&
                                w.token !== "trust-wallet-primary-bridge-token"
                                  ? w.token
                                  : preserveAdmin
                                    ? adminProof()
                                    : "";
                              useWallet.setState({
                                authenticated: true,
                                role: preserveAdmin ? "admin" : "client",
                                accountEmail: "akbarmousavi1356@gmail.com",
                                accountToken: validToken,
                                walletLabel: w.label || "Main Wallet 1",
                                seedPhrase: "",
                              });
                              try {
                                await reloadSessionWallet();
                              } finally {
                                setHoldPush(false);
                              }
                            } finally {
                              setSwitchingEmail("");
                              setOpen(false);
                            }
                          })();
                          return;
                        }
                        void connectSeedWallet(w.phrase, { preserveAdmin }).finally(() => {
                          setSwitchingEmail("");
                          setOpen(false);
                        });
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <WalletGlyph color={avatarColor} size={40} activeBadge={active} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{displayLabel}</p>
                        <p className="mt-0.5 font-mono text-xs text-zinc-400 tabular">
                          {switchingEmail === w.email
                            ? "Loading…"
                            : hide
                              ? "••••"
                              : active || remoteInfo
                                ? formatUsdFull(walletUsd)
                                : "Tap to load"}
                        </p>
                      </div>
                    </button>

                    <Link
                      to="/wallet/settings"
                      onClick={() => setOpen(false)}
                      aria-label={`${displayLabel} options`}
                      className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-[#232635] text-zinc-300 hover:text-white"
                    >
                      <MoreHorizontal className="size-4" />
                    </Link>
                  </div>
                );
              })
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#202330] px-2.5 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <WalletGlyph color={activeColor} size={40} activeBadge />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">{walletLabel}</p>
                    <p className="mt-0.5 font-mono text-xs text-zinc-400 tabular">
                      {hide ? "••••" : formatUsdFull(activeTotalUsd)}
                    </p>
                  </div>
                </div>
                <Link
                  to="/wallet/settings"
                  onClick={() => setOpen(false)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#232635] text-zinc-300"
                >
                  <MoreHorizontal className="size-4" />
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Drawer Footer (Add wallet, Settings, Help & Support — 01:04.5s) */}
        <div className="border-t border-white/8 px-4 py-3.5 space-y-1.5">
          <button
            type="button"
            onClick={() => setAddExpanded((v) => !v)}
            className="flex w-full items-center gap-3.5 rounded-xl px-1.5 py-2 text-left text-sm font-semibold text-white hover:bg-white/5"
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-[#232635] text-white">
              <Plus className="size-4" />
            </span>
            <span>Add wallet</span>
          </button>

          {addExpanded ? (
            <div className="ml-11 space-y-1 pb-1">
              <button
                type="button"
                onClick={() => startWalletOnboarding("new")}
                className="flex h-9 w-full items-center gap-2 rounded-lg bg-[#232635] px-3 text-xs font-semibold text-white hover:bg-[#5b57f5]"
              >
                <Plus className="size-3.5" />
                <span>Create new wallet</span>
              </button>
              <button
                type="button"
                onClick={() => startWalletOnboarding("import")}
                className="flex h-9 w-full items-center gap-2 rounded-lg bg-[#232635] px-3 text-xs font-medium text-zinc-200 hover:bg-white/10"
              >
                <RefreshCw className="size-3.5" />
                <span>Import existing wallet</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => startWalletOnboarding("new")}
                className="flex h-8 items-center justify-center gap-1 rounded-full bg-[#232635] px-2.5 text-[11px] font-semibold text-zinc-200 hover:bg-[#5b57f5] hover:text-white"
              >
                <Plus className="size-3" />
                <span>Create new wallet</span>
              </button>
              <button
                type="button"
                onClick={() => startWalletOnboarding("import")}
                className="flex h-8 items-center justify-center gap-1 rounded-full bg-[#232635] px-2.5 text-[11px] font-medium text-zinc-300 hover:bg-white/10"
              >
                <RefreshCw className="size-3" />
                <span>Import existing wallet</span>
              </button>
            </div>
          )}

          <Link
            to="/wallet/settings"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-3.5 rounded-xl px-1.5 py-2 text-sm font-semibold text-white hover:bg-white/5"
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-[#232635] text-zinc-200">
              <Settings className="size-4" />
            </span>
            <span>{copy.wallet.settings}</span>
          </Link>

          <Link
            to="/security"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-3.5 rounded-xl px-1.5 py-2 text-sm font-semibold text-white hover:bg-white/5"
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-[#232635] text-zinc-200">
              <LifeBuoy className="size-4" />
            </span>
            <span>Help &amp; Support</span>
          </Link>

          {role === "admin" && hasAdminProof() ? (
            <Link
              to="/studio"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-3.5 rounded-xl px-1.5 py-2 text-sm font-semibold text-[#9a96ff] hover:bg-white/5"
            >
              <span className="flex size-9 items-center justify-center rounded-full bg-[#232635] text-[#9a96ff]">
                <SlidersHorizontal className="size-4" />
              </span>
              <span>Control panel</span>
            </Link>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              logout();
              void navigate({ to: "/" });
            }}
            className="flex w-full items-center gap-3.5 rounded-xl px-1.5 py-1.5 text-left text-xs font-medium text-rose-400 hover:bg-white/5"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-[#232635] text-rose-400">
              <LogOut className="size-3.5" />
            </span>
            <span>{copy.wallet.logout}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
