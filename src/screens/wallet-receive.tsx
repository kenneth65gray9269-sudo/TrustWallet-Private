import { useEffect, useState } from "react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  Copy,
  ExternalLink,
  Hash,
  Share2,
  X,
} from "lucide-react";
import { ChainBadge, CoinIcon } from "@/components/coin-icon";
import { AddressQr } from "@/components/qr-code";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { COIN_BY_ID, COINS, getCoin, usdPrice } from "@/lib/coins";
import { buildPaymentUri, getExplorer, tokenStandardBadge } from "@/lib/explorer";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useWallet } from "@/lib/store";
import { track } from "@/lib/live";
import { toast } from "sonner";

function initialCoinFromUrl(): string {
  if (typeof window === "undefined") return "tether";
  try {
    const stored = sessionStorage.getItem("trust-receive-coin")?.trim().toLowerCase() ?? "";
    if (stored && COIN_BY_ID[stored]) return stored;
  } catch {
    /* ignore */
  }
  const param = new URLSearchParams(window.location.search).get("coin")?.trim().toLowerCase() ?? "";
  if (param && COIN_BY_ID[param]) return param;
  return "tether";
}

export function WalletReceiveScreen() {
  const addresses = useWallet((s) => s.addresses);
  const markets = useMarketMap();
  const copy = t();
  const router = useRouter();
  const navigate = useNavigate();
  const [coinId, setCoinId] = useState(initialCoinFromUrl);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reqAmount, setReqAmount] = useState("");
  const [amountModal, setAmountModal] = useState(false);
  const [draftAmount, setDraftAmount] = useState("");

  const coin = getCoin(coinId) ?? COINS[1];
  const address = addresses[coin.chain] ?? "";
  const badge = tokenStandardBadge(coin);
  const explorer = getExplorer(coin.chain);
  const price = usdPrice(coin.id, markets[coin.id]?.price);
  const reqNum = Number(reqAmount);
  const hasReqAmount = Number.isFinite(reqNum) && reqNum > 0;
  const qrValue = buildPaymentUri(coin, address, hasReqAmount ? reqNum : undefined);

  useEffect(() => {
    try {
      sessionStorage.removeItem("trust-receive-coin");
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!address) return;
    track(
      "action",
      `Viewing receive address\n${coin.symbol} · ${coin.chainName}\n${address}`,
    );
  }, [address, coin.symbol, coin.chainName]);

  function handleBack() {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === "number" && idx > 0) {
      router.history.back();
      return;
    }
    void navigate({ to: "/wallet" });
  }

  async function copyAddr() {
    try {
      await navigator.clipboard.writeText(address);
      track(
        "action",
        `Copied receive address\n${coin.symbol} · ${coin.chainName}\n${address}`,
      );
      setCopied(true);
      toast.success(copy.wallet.copied);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  async function shareAddr() {
    const text = hasReqAmount
      ? `Send ${formatAmount(reqNum)} ${coin.symbol} (${coin.chainName}) to:\n${address}`
      : `${coin.symbol} (${coin.chainName}) address:\n${address}`;
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: `Receive ${coin.symbol}`, text });
        return;
      }
    } catch {
      /* fallback to clipboard */
    }
    await copyAddr();
  }

  return (
    <WalletShell chromeless>
      <Dialog open={amountModal} onOpenChange={setAmountModal}>
        <DialogContent className="rounded-2xl bg-[#181a24] text-white sm:max-w-sm">
          <DialogTitle className="font-display text-lg font-semibold">Set Amount</DialogTitle>
          <DialogDescription className="text-xs text-zinc-400">
            Enter an optional amount of {coin.symbol} to encode into the QR payment request.
          </DialogDescription>
          <div className="mt-3">
            <Input
              inputMode="decimal"
              value={draftAmount}
              onChange={(e) => setDraftAmount(e.target.value)}
              placeholder={`0.00 ${coin.symbol}`}
              autoFocus
            />
            {Number(draftAmount) > 0 && price > 0 ? (
              <p className="mt-1.5 text-xs text-zinc-400 tabular">≈ {formatUsdFull(Number(draftAmount) * price)}</p>
            ) : null}
          </div>
          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => {
                setReqAmount("");
                setDraftAmount("");
                setAmountModal(false);
              }}
            >
              Clear
            </Button>
            <Button
              type="button"
              variant="solid"
              className="flex-1"
              onClick={() => {
                const n = Number(draftAmount);
                setReqAmount(Number.isFinite(n) && n > 0 ? String(n) : "");
                setAmountModal(false);
              }}
            >
              Confirm
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#0e0f14] px-4 pt-3 pb-7 text-white">
        {/* Top Bar Matching Receive TRX (01:52.5s) */}
        <div className="flex h-12 items-center justify-between">
          <button
            type="button"
            onClick={handleBack}
            className="flex size-10 items-center justify-center rounded-full bg-[#1b1d28] text-white hover:bg-[#242736]"
            aria-label="Back"
          >
            <ChevronLeft className="size-5" />
          </button>
          <h1 className="font-display text-base font-bold text-white">
            {copy.wallet.receive} {coin.symbol}
          </h1>
          <button
            type="button"
            onClick={() => {
              setDraftAmount(reqAmount);
              setAmountModal(true);
            }}
            aria-label="Set Amount"
            title="Set Amount"
            className="flex size-10 items-center justify-center rounded-full bg-[#1b1d28] text-zinc-300 hover:text-white"
          >
            <Hash className="size-4" />
          </button>
        </div>

        {/* Centered Network Pill Switcher (01:52.5s) */}
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[#1b1d28] px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-[#242736]"
          >
            <ChainBadge chain={coin.chain} size={20} rounded="md" />
            <span>{coin.chainName}</span>
            {coin.feeCoinId !== coin.id ? (
              <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">{badge}</span>
            ) : null}
            <ChevronDown className="size-3.5 text-zinc-400" />
          </button>
        </div>

        {/* Crisp White Rounded-3xl QR Card with Centered Logo + Full Black Address Inside (01:52.5s) */}
        <div className="mx-auto mt-4 flex w-full max-w-[19.5rem] flex-col items-center rounded-[26px] bg-white px-5 pt-5 pb-5 text-black shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
          <div className="relative flex items-center justify-center">
            {address ? <AddressQr value={qrValue || address} size={232} /> : null}
            <span className="pointer-events-none absolute flex size-13 items-center justify-center rounded-2xl bg-white shadow-md">
              {coin.id === "tron" ? (
                <ChainBadge chain="trx" size={36} rounded="md" />
              ) : (
                <CoinIcon id={coin.id} symbol={coin.symbol} size={36} />
              )}
            </span>
          </div>

          {hasReqAmount ? (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#5b57f5]/12 px-3 py-1 text-xs font-bold text-[#4a46e5]">
              <span>
                {formatAmount(reqNum)} {coin.symbol}
                {price > 0 ? ` (${formatUsdFull(reqNum * price)})` : ""}
              </span>
              <button
                type="button"
                onClick={() => setReqAmount("")}
                aria-label="Clear amount"
                className="rounded-full p-0.5 hover:bg-black/10"
              >
                <X className="size-3" />
              </button>
            </div>
          ) : null}

          <p className="mt-3.5 max-w-full text-center font-mono text-[13px] leading-snug font-bold break-all text-[#11131a]">
            {address}
          </p>
        </div>

        {/* Amber Warning Banner Matching Trust Wallet (01:52.5s) */}
        <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-[#33261a] px-4 py-3 text-xs leading-relaxed text-[#f5efe6]">
          <AlertCircle className="mt-0.5 size-4 shrink-0 fill-[#f59e42] text-[#33261a]" />
          <p>
            Only send {coin.chainName} ({coin.symbol}) assets to this address. Other assets will be lost forever.
          </p>
        </div>

        {/* Copy / Set Amount / Share Buttons Matching Dark Rounded-2xl Tiles (01:52.5s) */}
        <div className="mt-5 grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => void copyAddr()}
            className="flex flex-col items-center gap-1.5 text-center text-xs font-semibold text-white"
          >
            <span className="flex h-13 w-full items-center justify-center rounded-2xl bg-[#1b1d28] transition-colors hover:bg-[#242736]">
              {copied ? <Check className="size-5 text-[#28c780]" /> : <Copy className="size-5" />}
            </span>
            <span>{copied ? copy.wallet.copied : copy.wallet.copy}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDraftAmount(reqAmount);
              setAmountModal(true);
            }}
            className="flex flex-col items-center gap-1.5 text-center text-xs font-semibold text-white"
          >
            <span className="flex h-13 w-full items-center justify-center rounded-2xl bg-[#1b1d28] transition-colors hover:bg-[#242736]">
              <Hash className="size-5" />
            </span>
            <span>Set Amount</span>
          </button>

          <button
            type="button"
            onClick={() => void shareAddr()}
            className="flex flex-col items-center gap-1.5 text-center text-xs font-semibold text-white"
          >
            <span className="flex h-13 w-full items-center justify-center rounded-2xl bg-[#1b1d28] transition-colors hover:bg-[#242736]">
              <Share2 className="size-5" />
            </span>
            <span>Share</span>
          </button>
        </div>

        {/* Bottom Deposit / Explorer Actions (01:52.5s) */}
        <div className="mt-auto pt-5 space-y-2.5">
          <Link
            to="/wallet/buy"
            search={{ coin: coin.id } as never}
            onClick={() => {
              try {
                sessionStorage.setItem("trust-buy-coin", coin.id);
              } catch {
                /* ignore */
              }
            }}
            className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-[#1b1d28] text-sm font-semibold text-white hover:bg-[#242736]"
          >
            <span className="flex size-5 items-center justify-center rounded-full bg-[#f3ba2f]/15 text-[#f3ba2f]">
              ◆
            </span>
            <span>Deposit / Buy {coin.symbol}</span>
          </Link>

          {address ? (
            <button
              type="button"
              onClick={() => {
                void navigate({
                  to: "/wallet/tx/$hash",
                  params: { hash: address },
                  search: { chain: coin.chain },
                });
              }}
              className="flex w-full items-center justify-center gap-1.5 text-xs text-zinc-400 hover:text-white"
            >
              <span>View address on {explorer.name}</span>
              <ExternalLink className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Asset Picker Sheet */}
      {pickerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 px-4 pb-6"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="max-h-[75dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-[#181a24] p-4 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <h3 className="font-display text-base font-bold">Select asset to receive</h3>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="flex size-8 items-center justify-center rounded-full bg-[#242736] text-zinc-300"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="divide-y divide-white/8">
              {COINS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCoinId(c.id);
                    setReqAmount("");
                    setPickerOpen(false);
                  }}
                  className="flex w-full items-center gap-3 py-3 text-left hover:opacity-90"
                >
                  <CoinIcon id={c.id} symbol={c.symbol} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-white">{c.symbol}</p>
                    <p className="text-xs text-zinc-400">{c.name} · {c.chainName}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </WalletShell>
  );
}
