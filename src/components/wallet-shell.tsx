import type { ReactNode } from "react";
import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeft,
  Clock3,
  Home,
  Infinity as InfinityIcon,
  LogOut,
  Search,
  Settings,
  SlidersHorizontal,
  TrendingUp,
  UserRound,
} from "lucide-react";
import { LogoMark } from "@/components/logo";
import { AlertScheduler } from "@/components/alert-scheduler";
import { SendSettler } from "@/components/send-settler";
import { CoinIcon } from "@/components/coin-icon";
import { WalletDrawerHost } from "@/components/wallet-drawer";
import { COIN_BY_ID } from "@/lib/coins";
import { formatAmount } from "@/lib/format";
import { sanitizeClientNotice, useBroadcastBanner } from "@/lib/send-pipeline";
import { t } from "@/lib/i18n";
import { useSite } from "@/lib/site-store";
import { hasAdminProof } from "@/lib/admin-proof";
import { useWallet } from "@/lib/store";
import { cn } from "@/lib/utils";

export function WalletShell({
  children,
  title,
  home = false,
  chromeless = false,
}: {
  children: ReactNode;
  title?: string;
  home?: boolean;
  chromeless?: boolean;
}) {
  const logout = useWallet((s) => s.logout);
  const banner = useBroadcastBanner((s) => s.active);
  const dismissBanner = useBroadcastBanner((s) => s.dismiss);
  const bannerCoin = banner?.coinId ? COIN_BY_ID[banner.coinId] : undefined;
  const copy = t();
  const site = useSite();
  const role = useWallet((s) => s.role);
  const navigate = useNavigate();
  const router = useRouter();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isHome = path === "/wallet" || path === "/wallet/";
  const backTo = isHome ? "/" : "/wallet";

  function goBack() {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === "number" && idx > 0) {
      router.history.back();
      return;
    }
    void navigate({ to: backTo });
  }

  function openSearch() {
    sessionStorage.setItem("aurex-open-find", "1");
    if (!isHome) {
      void navigate({ to: "/wallet" });
      return;
    }
    window.dispatchEvent(new Event("aurex-find"));
  }

  const items = [
    { to: "/wallet", icon: Home, label: site.tabHome, match: (p: string) => p === "/wallet" || p === "/wallet/" },
    { to: "/wallet/markets", icon: TrendingUp, label: site.tabMarkets, match: (p: string) => p.startsWith("/wallet/markets") },
    { to: "/wallet/perps", icon: InfinityIcon, label: "Perps", match: (p: string) => p.startsWith("/wallet/perps") },
    { to: "/wallet/activity", icon: Clock3, label: site.tabActivity, match: (p: string) => p.startsWith("/wallet/activity") },
    { to: "/wallet/profile", icon: UserRound, label: site.tabProfile, match: (p: string) => p.startsWith("/wallet/profile") },
  ];

  const dock = [
    { to: "/wallet", kind: "home" as const, label: site.tabHome, match: (p: string) => p === "/wallet" || p === "/wallet/" },
    { to: "/wallet/markets", kind: "chart" as const, label: site.tabMarkets, match: (p: string) => p.startsWith("/wallet/markets") },
    { to: "/wallet/perps", kind: "infinity" as const, label: "Perps", match: (p: string) => p.startsWith("/wallet/perps") },
  ];

  return (
    <div className="min-h-dvh bg-[#0e0f14] text-foreground">
      <AlertScheduler />
      <SendSettler />
      <WalletDrawerHost />
      {banner ? (
        <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top)+0.75rem)] z-50 flex justify-center px-4">
          <button
            type="button"
            onClick={dismissBanner}
            className="pointer-events-auto flex w-full max-w-md items-start gap-3.5 rounded-3xl border border-[#4844f4]/40 bg-[#171923]/95 p-3.5 text-left text-white shadow-[0_24px_60px_rgba(0,0,0,0.85)] backdrop-blur-xl transition-all"
          >
            <div className="relative flex size-11 shrink-0 items-center justify-center rounded-2xl border border-[#4844f4]/30 bg-[#1f2230] shadow-inner">
              <LogoMark size={28} />
              {bannerCoin ? (
                <span className="absolute -right-1 -bottom-1 rounded-full bg-[#171923] p-0.5">
                  <CoinIcon id={bannerCoin.id} symbol={bannerCoin.symbol} size={15} />
                </span>
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-[11px] font-bold tracking-wide text-[#7c79ff]">
                  Trust Wallet
                </span>
                <span className="font-mono text-[10px] text-white/45">now</span>
              </div>
              <p dir="auto" className="mt-0.5 whitespace-pre-wrap break-words font-display text-sm font-bold leading-snug text-white">
                {banner.title
                  ? sanitizeClientNotice(banner.title) || "Trust Wallet"
                  : `${banner.direction === "received" ? "Received +" : "Sent -"}${formatAmount(banner.amount ?? 0, 8)} ${banner.symbol ?? ""}`}
              </p>
              <p dir="auto" className="mt-0.5 max-h-[55dvh] overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-white/75">
                {banner.body
                  ? sanitizeClientNotice(banner.body)
                  : banner.direction === "received"
                    ? "Incoming transfer confirmed in your Trust Wallet"
                    : "Transfer confirmed on-chain"}
              </p>
            </div>
          </button>
        </div>
      ) : null}
      {chromeless ? (
        <div className="min-h-dvh w-full">{children}</div>
      ) : (
        <div className="mx-auto flex min-h-dvh max-w-6xl">
          <aside className="sticky top-0 hidden h-dvh w-[88px] shrink-0 flex-col items-center border-e border-border py-5 md:flex">
            <Link to="/wallet" className="mb-6">
              <LogoMark size={32} />
            </Link>
            <nav className="flex flex-1 flex-col gap-1">
              {items.map((item) => {
                const active = item.match(path);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cn(
                      "flex size-14 flex-col items-center justify-center gap-1 rounded-lg text-[10px] text-muted transition-colors duration-150",
                      active && "bg-card text-foreground",
                    )}
                  >
                    <item.icon className="size-5" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            {role === "admin" && hasAdminProof() ? (
              <Link
                to="/studio"
                className={cn(
                  "flex size-14 items-center justify-center rounded-lg text-muted",
                  path.startsWith("/studio") && "bg-card text-foreground",
                )}
                aria-label="Control panel"
              >
                <SlidersHorizontal className="size-5" />
              </Link>
            ) : null}
            <Link
              to="/wallet/settings"
              className={cn(
                "flex size-14 items-center justify-center rounded-lg text-muted",
                path.startsWith("/wallet/settings") && "bg-card text-foreground",
              )}
            >
              <Settings className="size-5" />
            </Link>
            <button
              type="button"
              className="mt-1 flex size-14 items-center justify-center rounded-lg text-muted"
              onClick={() => {
                logout();
                void navigate({ to: "/" });
              }}
              aria-label={copy.wallet.logout}
            >
              <LogOut className="size-5" />
            </button>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col pb-24 md:pb-0">
            {!home && title ? (
              <div className="sticky top-[var(--safe-top)] z-20 flex h-14 items-center justify-between gap-3 bg-[#0e0f14]/95 px-4 backdrop-blur-md">
                <button
                  type="button"
                  onClick={goBack}
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-[#1b1d28] text-white"
                  aria-label="Back"
                >
                  <ArrowLeft className="size-5" />
                </button>
                <p className="truncate font-display text-base font-semibold text-white">{title}</p>
                {role === "admin" && hasAdminProof() ? (
                  <Link
                    to="/studio"
                    className="inline-flex size-10 items-center justify-center rounded-full bg-[#1b1d28] text-muted"
                    aria-label="Control panel"
                  >
                    <SlidersHorizontal className="size-4" />
                  </Link>
                ) : (
                  <span className="size-10 shrink-0" />
                )}
              </div>
            ) : null}
            <div className="flex-1">{children}</div>
          </div>
        </div>
      )}

      {!chromeless ? (
        <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-center justify-center gap-2.5 px-4 pb-[max(0.65rem,env(safe-area-inset-bottom))] md:hidden">
          <div className="pointer-events-auto flex h-14 min-w-0 flex-1 max-w-[17.5rem] items-center justify-between rounded-full border border-white/10 bg-[#14161f]/95 p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.55)] backdrop-blur-xl">
            {dock.map((item) => {
              const active = item.match(path);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-label={item.label}
                  className={cn(
                    "flex h-11 flex-1 items-center justify-center rounded-full text-zinc-400 transition-colors",
                    active && "bg-[#242736] text-white",
                  )}
                >
                  {item.kind === "home" ? (
                    <HomeMark solid={active} />
                  ) : item.kind === "chart" ? (
                    <TrendingUp className="size-5" strokeWidth={2} />
                  ) : (
                    <InfinityIcon className="size-5" strokeWidth={2} />
                  )}
                </Link>
              );
            })}
          </div>
          <button
            type="button"
            onClick={openSearch}
            aria-label={copy.wallet.search}
            className="pointer-events-auto flex size-14 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#14161f]/95 text-white shadow-[0_14px_34px_rgba(0,0,0,0.55)] backdrop-blur-xl"
          >
            <Search className="size-5" strokeWidth={2} />
          </button>
        </nav>
      ) : null}
    </div>
  );
}

function HomeMark({ solid }: { solid: boolean }) {
  if (!solid) return <Home className="size-5" strokeWidth={1.9} />;
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <path
        fill="currentColor"
        d="M12 3.3 3.6 10.1c-.38.31-.6.77-.6 1.26V19.6A1.9 1.9 0 0 0 4.9 21.5h14.2a1.9 1.9 0 0 0 1.9-1.9v-8.24c0-.49-.22-.95-.6-1.26L12 3.3Zm-2.5 13.7h5v-2.2h-5V17Z"
      />
    </svg>
  );
}
