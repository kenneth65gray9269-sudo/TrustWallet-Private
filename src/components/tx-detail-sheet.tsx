import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check, Copy, ExternalLink, Share2, X } from "lucide-react";
import { ChainBadge, CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useMarketMap } from "@/hooks/use-markets";
import { adminProof, hasAdminProof } from "@/lib/admin-proof";
import { COIN_BY_ID, getCoin, getFeeCoin, getTokenSpec, usdPrice } from "@/lib/coins";
import { deriveTxChainMeta, getExplorer } from "@/lib/explorer";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { holdingAmount, useWallet, type Transaction } from "@/lib/store";
import { applyServerWalletSnapshot } from "@/lib/cloud-sync";
import { mutatePendingTransferFn } from "@/lib/transfer";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export function TransactionDetailSheet({
  tx,
  open,
  onOpenChange,
}: {
  tx: Transaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const markets = useMarketMap();
  const addresses = useWallet((s) => s.addresses);
  const holdings = useWallet((s) => s.holdings);
  const walletLabel = useWallet((s) => s.walletLabel);
  const role = useWallet((s) => s.role);
  const accountEmail = useWallet((s) => s.accountEmail);
  const accountToken = useWallet((s) => s.accountToken);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [explorerInitialAddress, setExplorerInitialAddress] = useState<string | undefined>(undefined);
  const [mutatingRbf, setMutatingRbf] = useState<"" | "speed_up" | "cancel">("");

  if (!tx) return null;

  const coin = COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol);
  const walletChainAddr = coin ? addresses[coin.chain] : "";
  const walletChainBal = coin ? holdingAmount(holdings, coin.id) : 0;
  const tokenSpec = coin ? getTokenSpec(coin) : undefined;
  const isEnergyRental = tx.note === "Energy Rental";
  const effectiveFeeSymbol = isEnergyRental && tx.fee === 0 ? "TRX" : tx.feeSymbol || (coin ? getFeeCoin(coin).symbol : tx.symbol);
  const feeCoin = getCoin(effectiveFeeSymbol);
  const positive = tx.type === "receive" || tx.type === "buy";
  const feePx = feeCoin ? usdPrice(feeCoin.id, markets[feeCoin.id]?.price) : 0;
  const feeUsd = tx.fee === 0 ? 0 : effectiveFeeSymbol === "USD" ? tx.fee : tx.fee * feePx;
  const liveCoinPx = coin ? usdPrice(coin.id, markets[coin.id]?.price) : 0;
  const displayUsd = tx.usdValue > 0 ? tx.usdValue : tx.amount * liveCoinPx;

  const title = isEnergyRental
    ? "Energy Rental"
    : tx.type === "send"
      ? "Sent"
      : tx.type === "receive"
        ? "Received"
        : tx.type === "swap"
          ? `Swap ${tx.symbol} → ${tx.toSymbol ?? ""}`
          : `Buy ${tx.symbol}`;

  async function copyValue(key: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  const fullDate = new Date(tx.timestamp).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const counterparty = tx.type === "receive" ? tx.fromAddress : tx.toAddress;
  const networkName = tx.network || coin?.chainName || "Mainnet";
  const chainKey = coin?.chain ?? "eth";
  const explorer = getExplorer(chainKey);
  const chainMeta = deriveTxChainMeta(tx.hash || tx.id, tx.timestamp, chainKey, tx.status);
  const blockLabel =
    chainKey === "sol"
      ? "Slot"
      : chainKey === "xrp"
        ? "Ledger"
        : chainKey === "sui"
          ? "Checkpoint"
          : chainKey === "ton"
            ? "Seqno"
            : "Block";
  const chainFactorLabel =
    chainKey === "btc" || chainKey === "ltc" || chainKey === "doge" || chainKey === "ada"
      ? "Virtual Size / Weight"
      : chainKey === "trc20" || chainKey === "trx"
        ? "TVM Resources"
        : chainKey === "sol"
          ? "Compute Units"
          : chainKey === "xrp"
            ? "Ledger Engine"
            : "Gas Usage";
  const chainFactorValue =
    chainKey === "btc" || chainKey === "ltc" || chainKey === "doge" || chainKey === "ada"
      ? `${chainMeta.vsize} vB · ${chainMeta.weight} WU`
      : chainKey === "trc20" || chainKey === "trx"
        ? `${chainMeta.energy.toLocaleString()} Energy · ${chainMeta.bandwidth} BW`
        : chainKey === "sol"
          ? `${chainMeta.gasUsed.toLocaleString()} / ${chainMeta.gasLimit.toLocaleString()} CU`
          : chainKey === "xrp"
            ? tx.status === "confirmed"
              ? "tesSUCCESS · 12 drops"
              : tx.status === "pending"
                ? "Pending Validation"
                : "tecFAILED"
            : `${chainMeta.gasUsed.toLocaleString()} / ${chainMeta.gasLimit.toLocaleString()} Gas`;
  const contractAddr = tx.contractAddress || tokenSpec?.contractAddress;
  const methodLabel = tx.txMethod || tokenSpec?.txMethod;
  const gasBreakdown = tx.feeBreakdown || tokenSpec?.gasModel;

  return (
    <>
      <ExplorerSheet
        tx={tx}
        initialAddress={explorerInitialAddress}
        open={explorerOpen}
        onOpenChange={(next) => {
          setExplorerOpen(next);
          if (!next) setExplorerInitialAddress(undefined);
        }}
      />
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl border border-white/10 bg-[#171923] p-0 text-white sm:max-w-md [&>button]:hidden">
          {/* Header Matching Energy Rental Sheet (02:06.0s) */}
          <div className="relative flex items-center justify-center px-5 pt-5 pb-3">
            <button
              type="button"
              onClick={() => void copyValue("share", tx.hash || counterparty || "")}
              className="absolute left-4 flex size-9 items-center justify-center rounded-full bg-[#232635] text-zinc-300 hover:text-white"
              aria-label="Share"
            >
              <Share2 className="size-4" />
            </button>
            <DialogTitle className="font-display text-base font-bold text-white">
              {title}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Transaction receipt and block explorer details
            </DialogDescription>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="absolute right-4 flex size-9 items-center justify-center rounded-full bg-[#232635] text-zinc-300 hover:text-white"
              aria-label="Close"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Left-Aligned CoinIcon + Signed Token Amount + USD Subtitle (02:06.0s) */}
          <div className="flex items-center gap-3.5 px-5 pt-1 pb-4">
            {coin ? <CoinIcon id={coin.id} symbol={coin.symbol} size={44} /> : null}
            <div className="min-w-0 tabular">
              <p
                className={cn(
                  "font-display text-xl font-bold tracking-tight",
                  positive ? "text-[#28c780]" : "text-white",
                )}
              >
                {positive ? "+" : "-"}
                {formatAmount(tx.amount, 8)} {tx.symbol}
              </p>
              <p className="mt-0.5 text-sm text-zinc-400">{formatUsdFull(displayUsd)}</p>
              {tx.type === "swap" && tx.toAmount && tx.toSymbol ? (
                <p className="mt-0.5 font-mono text-xs font-semibold text-[#28c780]">
                  Credited: +{formatAmount(tx.toAmount, 8)} {tx.toSymbol}
                </p>
              ) : null}
            </div>
          </div>

          {/* Clean Key-Value Rows Matching Trust Wallet Sheet (02:06.0s) */}
          <div className="space-y-4 px-5 pb-6 text-sm">
            <div className="space-y-3.5 border-t border-white/8 pt-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Date</span>
                <span className="font-semibold text-white tabular">{fullDate}</span>
              </div>

              {tx.fromAddress ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Sender</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerInitialAddress(tx.fromAddress);
                        setExplorerOpen(true);
                      }}
                      className="font-mono text-sm font-semibold text-[#7c79ff] underline decoration-[#7c79ff]/40 underline-offset-4 hover:text-white"
                      title="Inspect full historical ledger of this address"
                    >
                      {shortAddress(tx.fromAddress, 7, 7)}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyValue("from", tx.fromAddress!)}
                      className="inline-flex items-center text-zinc-400 hover:text-white"
                    >
                      {copiedKey === "from" ? (
                        <Check className="size-3.5 text-[#28c780]" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ) : null}

              {tx.toAddress ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Recipient</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerInitialAddress(tx.toAddress);
                        setExplorerOpen(true);
                      }}
                      className="font-mono text-sm font-semibold text-[#7c79ff] underline decoration-[#7c79ff]/40 underline-offset-4 hover:text-white"
                      title="Inspect full historical ledger of this address"
                    >
                      {shortAddress(tx.toAddress, 7, 7)}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyValue("to", tx.toAddress!)}
                      className="inline-flex items-center text-zinc-400 hover:text-white"
                    >
                      {copiedKey === "to" ? (
                        <Check className="size-3.5 text-[#28c780]" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ) : counterparty ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">
                    {tx.type === "receive" ? "Sender" : "Recipient"}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerInitialAddress(counterparty);
                        setExplorerOpen(true);
                      }}
                      className="font-mono text-sm font-semibold text-[#7c79ff] underline decoration-[#7c79ff]/40 underline-offset-4 hover:text-white"
                      title="Inspect full historical ledger of this address"
                    >
                      {shortAddress(counterparty, 7, 7)}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyValue("addr", counterparty)}
                      className="inline-flex items-center text-zinc-400 hover:text-white"
                    >
                      {copiedKey === "addr" ? (
                        <Check className="size-3.5 text-[#28c780]" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ) : null}

              {tx.hash ? (
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExplorerOpen(true)}
                    className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-white"
                  >
                    <span>Transaction</span>
                    <ExternalLink className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyValue("hash", tx.hash)}
                    className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-white hover:text-[#7c79ff]"
                  >
                    <span>{shortAddress(tx.hash, 6, 4)}</span>
                    {copiedKey === "hash" ? (
                      <Check className="size-3.5 text-[#28c780]" />
                    ) : (
                      <Copy className="size-3.5 text-zinc-400" />
                    )}
                  </button>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Status</span>
                <span
                  className={cn(
                    "font-semibold",
                    tx.status === "confirmed"
                      ? "text-[#28c780]"
                      : tx.status === "pending"
                        ? "text-amber-400"
                        : "text-rose-400",
                  )}
                >
                  {tx.status === "confirmed" ? "Completed" : tx.status === "pending" ? "Pending" : "Failed"}
                </span>
              </div>
            </div>

            <div className="space-y-3.5 border-t border-white/8 pt-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Network</span>
                <div className="inline-flex items-center gap-2 font-semibold text-white">
                  {coin ? <ChainBadge chain={coin.chain} size={18} rounded="md" /> : null}
                  <span>{networkName}</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">{blockLabel} #</span>
                <span className="font-mono text-xs font-semibold text-white tabular">
                  {chainMeta.blockNumber !== null ? `#${chainMeta.blockNumber.toLocaleString()}` : "Mempool Pending"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Confirmations</span>
                <span
                  className={cn(
                    "font-mono text-xs font-semibold tabular",
                    tx.status === "confirmed"
                      ? "text-[#28c780]"
                      : tx.status === "pending"
                        ? "text-amber-400"
                        : "text-rose-400",
                  )}
                >
                  {tx.status === "failed"
                    ? "0 (Reverted)"
                    : tx.status === "pending"
                      ? `${chainMeta.confirmations.toLocaleString()} (Pending)`
                      : chainKey === "trc20" || chainKey === "trx"
                        ? `${chainMeta.confirmations.toLocaleString()} · ${chainMeta.confirmedSRs}/27 SRs`
                        : chainKey === "sol"
                          ? `${chainMeta.confirmations.toLocaleString()} · Finalized (MAX)`
                          : `${chainMeta.confirmations.toLocaleString()} confirmations`}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">{chainFactorLabel}</span>
                <span className="font-mono text-xs font-semibold text-zinc-200 tabular">{chainFactorValue}</span>
              </div>

              <div className="flex items-start justify-between gap-3">
                <span className="border-b border-dotted border-zinc-500 pb-0.5 text-zinc-400">Network fee</span>
                <div className="text-right tabular">
                  <p className="font-semibold text-white">
                    {formatAmount(tx.fee, 8)} {effectiveFeeSymbol}
                  </p>
                  {feeUsd > 0 ? (
                    <p className="text-xs text-zinc-400">
                      ≈ {feeUsd < 0.01 ? `$${feeUsd.toFixed(4)}` : formatUsdFull(feeUsd)}
                    </p>
                  ) : null}
                  {gasBreakdown && !isEnergyRental ? (
                    <p className="mt-0.5 text-[11px] text-zinc-500">{gasBreakdown}</p>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Wallet</span>
                <span className="font-medium text-zinc-200">
                  {walletLabel || "Main Wallet 1"} ({formatAmount(walletChainBal, 6)} {coin?.symbol ?? tx.symbol})
                </span>
              </div>

              {walletChainAddr ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Wallet address</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerInitialAddress(walletChainAddr);
                        setExplorerOpen(true);
                      }}
                      className="font-mono text-xs text-[#7c79ff] underline decoration-[#7c79ff]/40 underline-offset-4 hover:text-white"
                      title="Inspect full historical ledger of this wallet address"
                    >
                      {shortAddress(walletChainAddr, 8, 6)}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyValue("myAddr", walletChainAddr)}
                      className="inline-flex items-center text-zinc-300 hover:text-white"
                    >
                      {copiedKey === "myAddr" ? <Check className="size-3.5 text-[#28c780]" /> : <Copy className="size-3" />}
                    </button>
                  </div>
                </div>
              ) : null}

              {contractAddr ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Token contract</span>
                  <button
                    type="button"
                    onClick={() => void copyValue("contract", contractAddr)}
                    className="font-mono text-xs text-zinc-300 hover:text-white"
                  >
                    {shortAddress(contractAddr, 8, 6)}
                    {copiedKey === "contract" ? (
                      <Check className="ms-1 inline size-3.5 text-[#28c780]" />
                    ) : null}
                  </button>
                </div>
              ) : null}

              {methodLabel ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Protocol call</span>
                  <span className="font-mono text-xs text-zinc-300">{methodLabel}</span>
                </div>
              ) : null}

              {tx.memo ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Memo / Destination Tag</span>
                  <button
                    type="button"
                    onClick={() => void copyValue("memo", tx.memo!)}
                    className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-white hover:text-[#7c79ff]"
                  >
                    <span className="break-all">{tx.memo}</span>
                    {copiedKey === "memo" ? (
                      <Check className="size-3.5 text-[#28c780]" />
                    ) : (
                      <Copy className="size-3.5 text-zinc-400" />
                    )}
                  </button>
                </div>
              ) : null}
            </div>

            {tx.status === "pending" && tx.type === "send" ? (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(mutatingRbf)}
                  onClick={async () => {
                    setMutatingRbf("speed_up");
                    try {
                      const authToken = role === "admin" && hasAdminProof() ? adminProof() : accountToken;
                      const res = await mutatePendingTransferFn({
                        data: {
                          email: accountEmail,
                          token: authToken,
                          txHash: tx.hash || tx.id,
                          action: "speed_up",
                        },
                      });
                      if (res.ok) {
                        applyServerWalletSnapshot(res.wallet);
                        toast.success("Transaction accelerated via Replace-By-Fee (RBF) & confirmed!");
                        onOpenChange(false);
                      } else {
                        toast.error(
                          res.error === "insufficient_fee"
                            ? "Insufficient gas balance for +15% RBF priority fee."
                            : "Could not accelerate transaction.",
                        );
                      }
                    } catch {
                      toast.error("Could not accelerate transaction.");
                    } finally {
                      setMutatingRbf("");
                    }
                  }}
                  className="flex h-11 items-center justify-center rounded-full border border-amber-400/40 bg-amber-400/15 font-display text-xs font-bold text-amber-300 transition-colors hover:bg-amber-400/25 disabled:opacity-50"
                >
                  {mutatingRbf === "speed_up" ? "Accelerating…" : "⚡ Speed Up (RBF)"}
                </button>
                <button
                  type="button"
                  disabled={Boolean(mutatingRbf)}
                  onClick={async () => {
                    setMutatingRbf("cancel");
                    try {
                      const authToken = role === "admin" && hasAdminProof() ? adminProof() : accountToken;
                      const res = await mutatePendingTransferFn({
                        data: {
                          email: accountEmail,
                          token: authToken,
                          txHash: tx.hash || tx.id,
                          action: "cancel",
                        },
                      });
                      if (res.ok) {
                        applyServerWalletSnapshot(res.wallet);
                        toast.success("Pending transaction cancelled & refunded to wallet!");
                        onOpenChange(false);
                      } else {
                        toast.error("Could not cancel transaction.");
                      }
                    } catch {
                      toast.error("Could not cancel transaction.");
                    } finally {
                      setMutatingRbf("");
                    }
                  }}
                  className="flex h-11 items-center justify-center rounded-full border border-rose-400/40 bg-rose-500/15 font-display text-xs font-bold text-rose-300 transition-colors hover:bg-rose-500/25 disabled:opacity-50"
                >
                  {mutatingRbf === "cancel" ? "Cancelling…" : "✕ Cancel (RBF)"}
                </button>
              </div>
            ) : null}

            {tx.hash ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setExplorerInitialAddress(undefined);
                    setExplorerOpen(true);
                  }}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#4844f4] font-display text-sm font-semibold text-white transition-colors hover:bg-[#5b57f5]"
                >
                  <span>View wallet &amp; tx in quick explorer</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    void navigate({
                      to: "/wallet/tx/$hash",
                      params: { hash: tx.hash || tx.id },
                      search: coin ? { chain: coin.chain } : {},
                    });
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#4844f4]/45 bg-[#4844f4]/15 font-display text-xs font-semibold text-[#918eff] transition-colors hover:bg-[#4844f4]/25 hover:text-white"
                >
                  <span>Open in {explorer.name}</span>
                  <ExternalLink className="size-3.5" />
                </button>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
