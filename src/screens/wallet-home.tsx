import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUpRight,
  AtSign,
  ChevronRight,
  Eye,
  EyeOff,
  History,
  Image as ImageIcon,
  Lightbulb,
  Plus,
  RefreshCw,
  Scan,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { QrScan } from "@/components/qr-scan";
import { WalletAvatarButton } from "@/components/wallet-drawer";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap, useMarkets } from "@/hooks/use-markets";
import { COINS, COIN_BY_ID, usdPrice } from "@/lib/coins";
import { formatAmount, formatPct, formatUsd, formatUsdFull } from "@/lib/format";
import { t } from "@/lib/i18n";
import { loadPerpMarkets } from "@/lib/perps-feed";
import { useSite } from "@/lib/site-store";
import { useWallet } from "@/lib/store";
import { cn } from "@/lib/utils";

const WATCH_KEY = "trust-home-watch";
const USERNAME_BANNER_DISMISSED = "trust-username-banner-dismissed";
const DEFAULT_WATCH = ["solana", "binancecoin", "bitcoin", "ethereum"];

const GACHA_PACKS = [
  { id: "starter", name: "Starter Pack", price: "US$25", accent: "from-emerald-400/90 via-teal-500/80 to-emerald-900", ring: "#27e396" },
  { id: "trainer", name: "Trainer Pack", price: "US$50", accent: "from-sky-400/90 via-blue-600/80 to-indigo-950", ring: "#45b2ff" },
  { id: "elite", name: "Elite Pack", price: "US$100", accent: "from-amber-400/90 via-orange-600/80 to-amber-950", ring: "#ff9d3b" },
  { id: "master", name: "Master Pack", price: "US$500", accent: "from-indigo-400/90 via-purple-600/80 to-slate-950", ring: "#8f7cff" },
  { id: "legendary", name: "Legendary Pack", price: "US$1,000", accent: "from-fuchsia-400/90 via-pink-600/80 to-purple-950", ring: "#ff5cd6" },
] as const;

function rowTitle(id: string, name: string) {
  if (id === "tether") return "Tether USDT";
  if (id === "tron") return "Tron";
  return name;
}

function readWatch(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(WATCH_KEY) || "null") as unknown;
    const ids = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string" && Boolean(COIN_BY_ID[id])) : [];
    return ids.length ? ids : DEFAULT_WATCH;
  } catch {
    return DEFAULT_WATCH;
  }
}

function formatHeroBalance(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0.00";
  if (Math.abs(value) > 0 && Math.abs(value) < 10) {
    return `$${value.toFixed(4)}`;
  }
  return formatUsdFull(value);
}

function formatRowUsd(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0.00";
  if (Math.abs(value) > 0 && Math.abs(value) < 1) {
    return `$${value.toFixed(4)}`;
  }
  return formatUsdFull(value);
}

function formatDeltaUsd(delta: number): string {
  if (!Number.isFinite(delta) || Math.abs(delta) < 1e-8) return "$0.00";
  const sign = delta > 0 ? "+" : "-";
  const abs = Math.abs(delta);
  if (abs < 0.01) return `${sign}$${abs.toFixed(6)}`;
  return `${sign}${formatUsdFull(abs)}`;
}

function formatHeaderMove(usd: number, pct: number): string {
  const abs = Math.abs(usd);
  const money =
    abs < 1e-7
      ? "$0.00"
      : abs < 0.01
        ? `$${abs.toFixed(6)}`
        : formatUsdFull(abs);
  const pctText = `${Math.abs(pct).toFixed(2)}%`;
  return `${money} (${pctText})`;
}

export function WalletHomeScreen() {
  const holdings = useWallet((s) => s.holdings);
  const hide = useWallet((s) => s.hideBalances);
  const toggleHide = useWallet((s) => s.toggleHideBalances);
  const profile = useWallet((s) => s.profile);
  const storeWalletLabel = useWallet((s) => s.walletLabel);
  const site = useSite();
  const navigate = useNavigate();
  const copy = t();
  const markets = useMarketMap();
  const q = useMarkets();
  const perps = useQuery({ queryKey: ["home-perps"], queryFn: () => loadPerpMarkets(), staleTime: 30_000 });

  const [qtext, setQtext] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [watch, setWatch] = useState<string[]>(DEFAULT_WATCH);
  const [editingWatch, setEditingWatch] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [qrScreenOpen, setQrScreenOpen] = useState(false);
  const [qrStream, setQrStream] = useState<MediaStream | null>(null);
  const findRef = useRef<HTMLInputElement>(null);

  const walletLabel =
    storeWalletLabel?.trim() || (site.walletName.trim() === "Main Wallet" ? "Main Wallet 1" : site.walletName);

  useEffect(() => {
    setWatch(readWatch());
    try {
      setBannerDismissed(localStorage.getItem(USERNAME_BANNER_DISMISSED) === "1");
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 92);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    function open() {
      setSearchOpen(true);
      setShowAll(true);
      queueMicrotask(() => findRef.current?.focus());
    }
    if (sessionStorage.getItem("aurex-open-find") === "1") {
      sessionStorage.removeItem("aurex-open-find");
      open();
    }
    window.addEventListener("aurex-find", open);
    return () => window.removeEventListener("aurex-find", open);
  }, []);

  function closeQrScreen() {
    qrStream?.getTracks().forEach((tr) => tr.stop());
    setQrStream(null);
    setQrScreenOpen(false);
  }

  async function openQrScreen() {
    setQrScreenOpen(true);
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      setQrStream(stream);
    } catch {
      /* camera optional — frame UI still renders cleanly */
    }
  }

  const rows = useMemo(() => {
    const list = holdings
      .map((h) => {
        const meta = COIN_BY_ID[h.id];
        const m = markets[h.id];
        const livePrice = m?.price && Number.isFinite(m.price) && m.price > 0 ? m.price : usdPrice(h.id, m?.price);
        const valuationPrice = usdPrice(h.id, m?.price);
        const usd = h.amount * valuationPrice;
        const change = m?.change24h ?? 0;
        return {
          ...h,
          meta,
          price: livePrice,
          usd,
          change,
          delta: h.amount === 0 ? 0 : (usd * change) / 100,
          image: m?.image ?? meta?.image,
        };
      })
      .filter((r) => r.meta);

    // Match Trust Wallet home order: funded tokens first by USD value, then Tether USDT, Tron, Bitcoin, Ethereum
    const defaultPin = (id: string) => {
      if (id === "tether") return 0;
      if (id === "tron") return 1;
      if (id === "bitcoin") return 2;
      if (id === "ethereum") return 3;
      return 4;
    };
    return list.sort((a, b) => {
      const aHeld = a.amount > 1e-12 ? 0 : 1;
      const bHeld = b.amount > 1e-12 ? 0 : 1;
      if (aHeld !== bHeld) return aHeld - bHeld;
      if (aHeld === 0 && b.usd !== a.usd) return b.usd - a.usd;
      const byPin = defaultPin(a.id) - defaultPin(b.id);
      if (byPin !== 0) return byPin;
      return a.meta!.symbol.localeCompare(b.meta!.symbol);
    });
  }, [holdings, markets]);

  const total = rows.reduce((s, r) => s + r.usd, 0);
  const changeUsd = rows.reduce((s, r) => s + r.delta, 0);
  const base = total - changeUsd;
  const changePct = base !== 0 ? (changeUsd / base) * 100 : 0;
  const movePositive = changeUsd >= 0;

  const query = qtext.trim().toLowerCase();
  const filtered = query
    ? rows.filter((r) => r.meta!.name.toLowerCase().includes(query) || r.meta!.symbol.toLowerCase().includes(query))
    : rows;
  const heldCount = filtered.filter((r) => r.amount > 1e-12).length;
  const visible = query || showAll ? filtered : filtered.slice(0, Math.max(4, heldCount));
  const balanceText = hide ? "••••" : q.isLoading && total === 0 ? "—" : formatHeroBalance(total);

  const actions = [
    { to: "/wallet/send", icon: ArrowUpRight, label: site.actionSend, hot: false },
    { to: "/wallet/receive", icon: ArrowDown, label: site.actionReceive, hot: false },
    { to: "/wallet/swap", icon: RefreshCw, label: site.tabSwap, hot: true },
    { to: "/wallet/buy", icon: Plus, label: site.actionBuy, hot: false },
  ] as const;

  const customUsername = [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim();
  const hasRealUsername = Boolean(customUsername && !customUsername.startsWith("Main Wallet"));

  function ask() {
    const s = question.trim().toLowerCase();
    if (!s) {
      setAnswer("Ask about your balance, a token, swap fees, or perps.");
      return;
    }
    if (s.includes("balance") || s.includes("total") || s.includes("worth") || s.includes("wallet")) {
      setAnswer(`${walletLabel} is worth ${formatUsdFull(total)}. 24h change ${formatHeaderMove(changeUsd, changePct)}.`);
      return;
    }
    const hit = rows.find((r) => s.includes(r.meta!.symbol.toLowerCase()) || s.includes(r.meta!.name.toLowerCase()));
    if (hit) {
      setAnswer(
        `${rowTitle(hit.id, hit.meta!.name)}: ${formatAmount(hit.amount)} ${hit.meta!.symbol} · ${formatUsdFull(hit.usd)}. Price ${formatUsd(hit.price, true)}. 24h ${formatPct(hit.change)}.`,
      );
      return;
    }
    if (s.includes("fee") || s.includes("swap")) {
      setAnswer("Swap fee is 0.3% via cross-chain DEX routing. Stablecoin swaps on the same chain have 0% routing fee.");
      return;
    }
    if (s.includes("send")) {
      setAnswer("Open Send, choose the token, paste or select the destination address, enter amount, and review network fees.");
      return;
    }
    if (s.includes("perp") || s.includes("long") || s.includes("short")) {
      setAnswer("Perps uses USDT margin from this wallet. Deposit, then long or short at the live mark price.");
      return;
    }
    setAnswer(`Total is ${formatUsdFull(total)}. Ask for a coin symbol, swap fees, send, or perps.`);
  }

  function toggleWatch(id: string) {
    setWatch((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      const saved = next.length ? next : DEFAULT_WATCH;
      localStorage.setItem(WATCH_KEY, JSON.stringify(saved));
      return saved;
    });
  }

  return (
    <WalletShell home>
      {/* Full-Screen Trust Wallet QR Code Scanner (01:30.0s) */}
      {qrScreenOpen ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
          <div className="flex items-center justify-between px-4 pt-4 pb-2">
            <button
              type="button"
              onClick={closeQrScreen}
              aria-label="Close scanner"
              className="flex size-10 items-center justify-center rounded-full bg-[#1c1e28] text-white"
            >
              <X className="size-5" />
            </button>
            <h2 className="font-display text-base font-semibold">Scan QR code</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  closeQrScreen();
                  void navigate({ to: "/wallet/send" });
                }}
                aria-label="Choose QR image"
                className="flex size-10 items-center justify-center rounded-full bg-[#1c1e28] text-white"
              >
                <ImageIcon className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => undefined}
                aria-label="Flashlight"
                className="flex size-10 items-center justify-center rounded-full bg-[#1c1e28] text-white"
              >
                <Lightbulb className="size-4" />
              </button>
            </div>
          </div>

          {qrStream ? (
            <div className="mx-auto w-full max-w-md px-4 pt-4">
              <QrScan
                stream={qrStream}
                onResult={(raw) => {
                  closeQrScreen();
                  window.history.pushState({}, "", `/wallet/send?to=${encodeURIComponent(raw.trim())}`);
                  void navigate({ to: "/wallet/send" });
                }}
                onClose={closeQrScreen}
              />
            </div>
          ) : (
            <div className="my-auto flex flex-col items-center justify-center px-8">
              <div className="relative size-64">
                <span className="absolute top-0 left-0 size-12 rounded-tl-2xl border-t-[5px] border-l-[5px] border-white" />
                <span className="absolute top-0 right-0 size-12 rounded-tr-2xl border-t-[5px] border-r-[5px] border-white" />
                <span className="absolute bottom-0 left-0 size-12 rounded-bl-2xl border-b-[5px] border-l-[5px] border-white" />
                <span className="absolute right-0 bottom-0 size-12 rounded-br-2xl border-r-[5px] border-b-[5px] border-white" />
              </div>
              <button
                type="button"
                onClick={() => {
                  closeQrScreen();
                  void navigate({ to: "/wallet/send" });
                }}
                className="mt-8 rounded-full bg-[#5b57f5] px-5 py-2.5 text-xs font-semibold text-white"
              >
                Enter address manually
              </button>
            </div>
          )}
        </div>
      ) : null}

      <div className="mx-auto w-full max-w-md overflow-x-clip px-4 pt-3 pb-8">
        {/* Sticky Top Header (00:04.5s & 00:07.5s scrolled state) */}
        <div className="sticky top-0 z-20 -mx-4 flex items-center justify-between gap-2 bg-[#0e0f14]/92 px-4 py-2 backdrop-blur-md">
          <WalletAvatarButton />

          <div className="min-w-0 flex-1 text-center">
            {scrolled ? (
              <p className="truncate font-display text-sm font-bold text-white tabular">{balanceText}</p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/wallet/activity"
              aria-label={copy.wallet.activity}
              className="flex size-10 items-center justify-center rounded-full bg-[#1b1d28] text-white transition-colors hover:bg-[#242736]"
            >
              <History className="size-5" strokeWidth={1.9} />
            </Link>
            <button
              type="button"
              onClick={() => void openQrScreen()}
              aria-label="Scan QR code"
              className="flex size-10 items-center justify-center rounded-full bg-[#1b1d28] text-white transition-colors hover:bg-[#242736]"
            >
              <Scan className="size-5" strokeWidth={1.9} />
            </button>
          </div>
        </div>

        {/* Claim Your Username Banner Card (00:04.5s) */}
        {!bannerDismissed ? (
          <div className="mt-2.5 flex items-center gap-3 rounded-2xl border border-white/12 bg-[#13151e] px-3.5 py-2.5">
            <Link to="/wallet/profile" className="flex min-w-0 flex-1 items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#272042] text-[#9b8aff]">
                <AtSign className="size-5" strokeWidth={2.2} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white">
                  {hasRealUsername ? `@${customUsername.replace(/\s+/g, "").toLowerCase()}` : "Claim your username"}
                </span>
                <span className="block truncate text-xs text-zinc-400">
                  {hasRealUsername ? `${walletLabel} · Verified profile` : "Get your profile to send and trade"}
                </span>
              </span>
            </Link>
            <button
              type="button"
              aria-label="Dismiss username banner"
              onClick={() => {
                setBannerDismissed(true);
                try {
                  localStorage.setItem(USERNAME_BANNER_DISMISSED, "1");
                } catch {
                  /* ignore */
                }
              }}
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-300"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : null}

        {/* Left-Aligned Hero Balance + Green/Red Triangle 24h Move (00:06.0s) */}
        <div className="mt-5">
          <div className="flex items-center gap-2.5">
            <p className="font-display text-[2.35rem] leading-none font-bold tracking-tight text-white tabular">
              {balanceText}
            </p>
            <button
              type="button"
              onClick={toggleHide}
              aria-label={hide ? copy.wallet.show : copy.wallet.hide}
              className="flex size-7 items-center justify-center rounded-full text-zinc-500 hover:bg-white/5 hover:text-zinc-300"
            >
              {hide ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
            </button>
          </div>
          <p
            className={cn(
              "mt-2 inline-flex items-center gap-1.5 text-sm font-semibold tabular",
              movePositive ? "text-[#28c780]" : "text-[#ef5b6a]",
            )}
          >
            <span className="text-[10px] leading-none">{movePositive ? "▲" : "▼"}</span>
            <span>{hide ? "••••" : formatHeaderMove(changeUsd, changePct)}</span>
          </p>
        </div>

        {/* 4 Rounded-2xl Action Buttons (Send, Receive, Swap highlighted purple, Buy — 00:06.0s) */}
        <div className="mt-5 grid grid-cols-4 gap-3">
          {actions.map((a) => (
            <Link key={a.to} to={a.to} className="flex min-w-0 flex-col items-center gap-2 text-center">
              <span
                className={cn(
                  "flex h-[3.25rem] w-full items-center justify-center rounded-[18px] text-white transition-transform active:scale-95",
                  a.hot ? "bg-[#5b57f5] shadow-[0_8px_22px_rgba(91,87,245,0.35)]" : "bg-[#1b1d28] hover:bg-[#232635]",
                )}
              >
                <a.icon className="size-5" strokeWidth={2.1} />
              </span>
              <span className="w-full truncate text-xs font-semibold text-white">{a.label}</span>
            </Link>
          ))}
        </div>

        {/* Tokens > Section with Live Token Prices & Sub-Badges (00:06.0s) */}
        <div className="mt-7 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="flex items-center gap-1 text-base font-bold text-white"
          >
            <span>Tokens</span>
            <ChevronRight className="size-4 text-zinc-400" />
          </button>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
            <span className="size-1.5 rounded-full bg-[#28c780] animate-pulse" />
            Live prices
          </span>
        </div>

        {searchOpen ? (
          <input
            ref={findRef}
            value={qtext}
            onChange={(e) => setQtext(e.target.value)}
            placeholder={copy.wallet.search}
            className="mt-3 h-11 w-full rounded-full bg-[#1b1d28] px-4 text-sm text-white outline-none placeholder:text-zinc-500"
          />
        ) : null}

        <div className="mt-2.5 space-y-0.5">
          {visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted">{copy.wallet.empty}</p>
          ) : (
            visible.map((r) => {
              const up = r.change >= 0;
              return (
                <Link
                  key={r.id}
                  to="/wallet/asset/$id"
                  params={{ id: r.id }}
                  className="flex min-w-0 items-center gap-3 rounded-2xl py-2.5 transition-colors hover:bg-white/[0.03]"
                >
                  <CoinIcon id={r.id} symbol={r.meta!.symbol} image={r.image} size={42} />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold text-white">
                      {rowTitle(r.id, r.meta!.name)}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-zinc-400 tabular">
                      <span>
                        {hide ? "••" : formatAmount(r.amount, 6)} {r.meta!.symbol}
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span>{formatUsd(r.price, true)}</span>
                      <span className={cn("font-medium", up ? "text-[#28c780]" : "text-[#ef5b6a]")}>
                        {formatPct(r.change)}
                      </span>
                    </p>
                  </div>

                  <div className="shrink-0 text-end tabular">
                    <p className="text-[15px] font-semibold text-white">
                      {hide ? "••" : formatRowUsd(r.usd)}
                    </p>
                    <p
                      className={cn(
                        "mt-0.5 text-xs",
                        r.amount > 1e-12
                          ? r.delta >= 0
                            ? "text-[#28c780]"
                            : "text-[#ef5b6a]"
                          : "text-zinc-500",
                      )}
                    >
                      {hide ? "••" : r.amount > 1e-12 ? formatDeltaUsd(r.delta) : "$0.00"}
                    </p>
                  </div>
                </Link>
              );
            })
          )}
        </div>

        {!query && filtered.length > 4 ? (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="mt-2 inline-flex h-9 items-center gap-1 rounded-full bg-[#1b1d28] px-3.5 text-xs font-semibold text-white hover:bg-[#242736]"
          >
            <span>{showAll ? "Show less" : "View all"}</span>
            <ChevronRight className="size-3.5 text-zinc-400" />
          </button>
        ) : null}

        {/* Perps > Horizontal Carousel (00:09.0s - 00:10.5s) */}
        <Link to="/wallet/perps" className="mt-7 flex items-center gap-1 text-base font-bold text-white">
          <span>Perps</span>
          <ChevronRight className="size-4 text-zinc-400" />
        </Link>
        <div className="scroll-x mt-3 flex gap-3 pb-1">
          {(perps.data ?? []).slice(0, 6).map((m) => (
            <Link
              key={m.coin}
              to="/wallet/perps"
              className="w-[9.25rem] shrink-0 rounded-2xl bg-[#171923] p-3.5 transition-colors hover:bg-[#1e212e]"
            >
              <CoinIcon symbol={m.symbol} size={36} showChainBadge={false} />
              <p className="mt-3.5 flex items-center gap-1.5">
                <span className="text-sm font-bold text-white">{m.symbol}</span>
                <span className="rounded-md bg-[#252838] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-400">
                  {m.maxLeverage}x
                </span>
              </p>
              <p className="mt-1 text-xs text-zinc-400 tabular">{formatUsd(m.volume)} Vol</p>
            </Link>
          ))}
          <Link
            to="/wallet/perps"
            className="flex w-[10.5rem] shrink-0 flex-col justify-between rounded-2xl bg-[#171923] p-3.5 transition-colors hover:bg-[#1e212e]"
          >
            <span className="inline-flex size-9 items-center justify-center rounded-full bg-[#213058] text-[#5ea1ff]">
              <span className="text-xl font-bold leading-none">∞</span>
            </span>
            <p className="mt-3 text-xs leading-snug font-semibold text-white">
              Trade like a pro.
              <br />
              Stay in control.
            </p>
          </Link>
        </div>

        {/* Gacha Packs > Horizontal Carousel (00:10.5s - 00:15.0s) */}
        <Link to="/wallet/markets" className="mt-7 flex items-center gap-1 text-base font-bold text-white">
          <span>Gacha Packs</span>
          <ChevronRight className="size-4 text-zinc-400" />
        </Link>
        <div className="scroll-x mt-3 flex gap-3 pb-1">
          {GACHA_PACKS.map((pack) => (
            <Link key={pack.id} to="/wallet/markets" className="w-[8.25rem] shrink-0">
              <div className="flex h-36 items-center justify-center rounded-2xl bg-[#171923] p-3">
                <div
                  className={cn(
                    "relative flex h-full w-20 flex-col items-center justify-between rounded-xl border border-white/20 bg-gradient-to-b p-2 shadow-lg",
                    pack.accent,
                  )}
                >
                  <span className="h-1 w-10 rounded-full bg-white/40" />
                  <span
                    className="flex size-9 items-center justify-center rounded-full border-2 border-white/75 bg-black/35 text-xs font-black text-white"
                    style={{ boxShadow: `0 0 14px ${pack.ring}` }}
                  >
                    TW
                  </span>
                  <span className="rounded bg-black/45 px-1.5 py-0.5 font-mono text-[8px] font-bold tracking-wider text-white uppercase">
                    {pack.id}
                  </span>
                </div>
              </div>
              <p className="mt-2 truncate text-xs font-semibold text-white">{pack.name}</p>
              <p className="mt-0.5 text-xs font-bold text-white tabular">{pack.price}</p>
            </Link>
          ))}
        </div>

        {/* Trust Wallet AI Pill Card (00:15.0s) */}
        <button
          type="button"
          onClick={() => setAskOpen(true)}
          className="mt-6 flex w-full items-center gap-3 rounded-2xl bg-[#171923] p-2.5 pe-2.5"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2 px-2 text-sm font-semibold text-white">
            <Sparkles className="size-4 shrink-0 text-white" />
            <span className="truncate">Trust Wallet AI</span>
          </span>
          <span className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-[#242736] px-3.5 text-xs font-semibold text-white">
            Ask anything
            <ChevronRight className="size-3.5" />
          </span>
        </button>

        {/* NFTs > Link Row (00:16.5s) */}
        <Link to="/wallet/markets" className="mt-6 flex items-center gap-1 text-base font-bold text-white">
          <span>NFTs</span>
          <ChevronRight className="size-4 text-zinc-400" />
        </Link>

        {/* Watchlist > Section (00:16.5s) */}
        <div className="mt-6 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setEditingWatch(true)}
            className="flex items-center gap-1 text-base font-bold text-white"
          >
            <span>Watchlist</span>
            <ChevronRight className="size-4 text-zinc-400" />
          </button>
        </div>
        <div className="mt-2">
          {watch.map((id) => {
            const meta = COIN_BY_ID[id];
            const m = markets[id];
            if (!meta) return null;
            const price = m?.price && m.price > 0 ? m.price : usdPrice(id, m?.price);
            const up = (m?.change24h ?? 0) >= 0;
            return (
              <Link
                key={id}
                to="/wallet/asset/$id"
                params={{ id }}
                className="flex min-w-0 items-center gap-3 py-2.5"
              >
                <CoinIcon id={id} symbol={meta.symbol} image={m?.image ?? meta.image} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-white">{meta.symbol}</span>
                  <span className="block truncate text-xs text-zinc-400 tabular">
                    {m?.marketCap ? `${formatUsd(m.marketCap)} MCap` : "Live price"}
                  </span>
                </span>
                <span className="shrink-0 text-end tabular">
                  <span className="block text-[15px] font-semibold text-white">{formatUsd(price, true)}</span>
                  <span className={cn("text-xs font-medium", up ? "text-[#28c780]" : "text-[#ef5b6a]")}>
                    {formatPct(m?.change24h ?? 0)}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setEditingWatch(true)}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-[#1b1d28] px-5 text-xs font-semibold text-white hover:bg-[#242736]"
          >
            <SlidersHorizontal className="size-3.5" />
            Customize
          </button>
        </div>
      </div>

      {askOpen ? (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 px-4 pb-8"
          onClick={() => setAskOpen(false)}
        >
          <div className="w-full max-w-md rounded-2xl bg-[#181a24] p-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-white">Trust Wallet AI</h3>
            <p className="mt-1 text-sm text-zinc-400">Answers use this wallet and live prices.</p>
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                ask();
              }}
            >
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask anything"
                className="h-11 min-w-0 flex-1 rounded-full bg-[#11131a] px-4 text-sm text-white outline-none"
              />
              <button
                type="submit"
                className="h-11 shrink-0 rounded-full bg-[#5b57f5] px-4 text-sm font-semibold text-white"
              >
                Ask
              </button>
            </form>
            {answer ? <p className="mt-3 text-sm leading-relaxed text-zinc-200">{answer}</p> : null}
          </div>
        </div>
      ) : null}

      {editingWatch ? (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 px-4 pb-8"
          onClick={() => setEditingWatch(false)}
        >
          <div
            className="max-h-[70dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#181a24] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-semibold text-white">Customize watchlist</h3>
            <div className="mt-3">
              {COINS.map((coin) => {
                const on = watch.includes(coin.id);
                return (
                  <button
                    key={coin.id}
                    type="button"
                    onClick={() => toggleWatch(coin.id)}
                    className="flex w-full items-center gap-3 py-2 text-left"
                  >
                    <CoinIcon id={coin.id} symbol={coin.symbol} image={coin.image} size={32} />
                    <span className="min-w-0 flex-1 truncate text-white">{coin.symbol}</span>
                    <span className={cn("text-sm", on ? "text-[#28c780]" : "text-zinc-500")}>
                      {on ? "On" : "Off"}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setEditingWatch(false)}
              className="mt-3 h-11 w-full rounded-full bg-[#5b57f5] text-sm font-semibold text-white"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </WalletShell>
  );
}
