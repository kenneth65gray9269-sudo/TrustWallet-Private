import { useEffect, useState } from "react";
import { Copy, Check, Share2, Hash, ExternalLink, AlertTriangle, X } from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { AddressQr } from "@/components/qr-code";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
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
  const param = new URLSearchParams(window.location.search).get("coin")?.trim().toLowerCase() ?? "";
  if (param && COIN_BY_ID[param]) return param;
  return "tether";
}

export function WalletReceiveScreen() {
  const addresses = useWallet((s) => s.addresses);
  const markets = useMarketMap();
  const copy = t();
  const [coinId, setCoinId] = useState(initialCoinFromUrl);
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
    if (!address) return;
    track("action", `Viewing receive address
${coin.symbol} · ${coin.chainName}
${address}`);
  }, [address, coin.symbol, coin.chainName]);

  async function copyAddr() {
    try {
      await navigator.clipboard.writeText(address);
      track("action", `Copied receive address
${coin.symbol} · ${coin.chainName}
${address}`);
      setCopied(true);
      toast.success(copy.wallet.copied);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  async function shareAddr() {
    const text = hasReqAmount
      ? `Send ${formatAmount(reqNum)} ${coin.symbol} (${coin.chainName}) to:
${address}`
      : `${coin.symbol} (${coin.chainName}) address:
${address}`;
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
    <WalletShell title={`${copy.wallet.receive} ${coin.symbol}`}>
      <Dialog open={amountModal} onOpenChange={setAmountModal}>
        <DialogContent className="rounded-2xl sm:max-w-sm">
          <DialogTitle className="font-display text-lg font-semibold">Set Amount</DialogTitle>
          <DialogDescription className="text-xs text-muted">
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
              <p className="mt-1.5 text-xs tabular text-muted">≈ {formatUsdFull(Number(draftAmount) * price)}</p>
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

      <div className="mx-auto w-full max-w-md px-4 py-8">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-xl font-semibold">
            {copy.wallet.receive} {coin.symbol}
          </h1>
          <span className="rounded-full bg-card px-2.5 py-1 text-xs font-semibold text-muted shadow-border">
            {badge}
          </span>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-warning/10 p-3.5 text-xs leading-relaxed text-warning shadow-border">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>
            Only send <span className="font-semibold text-foreground">{coin.name} ({badge})</span> assets on the{" "}
            <span className="font-semibold text-foreground">{coin.chainName}</span> network to this address. Other assets will be lost forever.
          </p>
        </div>

        <label className="mt-5 block">
          <span className="text-xs font-medium text-muted">Asset & Network</span>
          <select
            value={coin.id}
            onChange={(e) => {
              setCoinId(e.target.value);
              setReqAmount("");
            }}
            className="mt-2 h-12 w-full rounded-xl bg-input px-3 text-sm text-foreground shadow-border"
          >
            {COINS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.symbol} — {c.name} ({c.chainName})
              </option>
            ))}
          </select>
        </label>

        <div className="mt-6 flex flex-col items-center rounded-2xl bg-card px-5 py-7 shadow-border">
          <div className="mb-4 flex items-center gap-2 text-sm font-medium">
            <CoinIcon id={coin.id} symbol={coin.symbol} size={24} />
            <span>{coin.name}</span>
            <span className="rounded bg-card-elevated px-1.5 py-0.5 text-[10px] font-semibold text-muted">
              {badge}
            </span>
          </div>

          {address ? <AddressQr value={qrValue || address} size={208} /> : null}

          {hasReqAmount ? (
            <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3.5 py-1 text-xs font-medium text-primary">
              <span>
                Requesting {formatAmount(reqNum)} {coin.symbol}
                {price > 0 ? ` (${formatUsdFull(reqNum * price)})` : ""}
              </span>
              <button
                type="button"
                onClick={() => setReqAmount("")}
                className="rounded-full p-0.5 hover:bg-primary/20"
                aria-label="Clear amount"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}

          <p className="mt-4 max-w-full break-all text-center font-mono text-xs leading-relaxed text-foreground">
            {address}
          </p>
          <p className="mt-2 text-center text-[11px] text-muted">
            {copy.wallet.qrHint} {coin.chainName}. Another user on this platform can also send to this address or to your sign-in email.
          </p>

          <div className="mt-6 grid w-full grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => void copyAddr()}
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl bg-card-elevated py-3 text-xs font-medium text-foreground transition-colors hover:bg-primary/15"
            >
              <span className="flex size-10 items-center justify-center rounded-full bg-card shadow-border">
                {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
              </span>
              {copied ? copy.wallet.copied : copy.wallet.copy}
            </button>

            <button
              type="button"
              onClick={() => {
                setDraftAmount(reqAmount);
                setAmountModal(true);
              }}
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl bg-card-elevated py-3 text-xs font-medium text-foreground transition-colors hover:bg-primary/15"
            >
              <span className="flex size-10 items-center justify-center rounded-full bg-card shadow-border">
                <Hash className="size-4" />
              </span>
              Set Amount
            </button>

            <button
              type="button"
              onClick={() => void shareAddr()}
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl bg-card-elevated py-3 text-xs font-medium text-foreground transition-colors hover:bg-primary/15"
            >
              <span className="flex size-10 items-center justify-center rounded-full bg-card shadow-border">
                <Share2 className="size-4" />
              </span>
              Share
            </button>
          </div>

          {address ? (
            <a
              href={explorer.addressUrl(address)}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground"
            >
              View address on {explorer.name}
              <ExternalLink className="size-3.5" />
            </a>
          ) : null}
        </div>
      </div>
    </WalletShell>
  );
}
