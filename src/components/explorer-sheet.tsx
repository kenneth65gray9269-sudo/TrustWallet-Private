import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { AddressQr } from "@/components/qr-code";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useMarketMap } from "@/hooks/use-markets";
import {
  bytesToHex,
  chainDerivationMeta,
  detectAddressCompatibleCoins,
  deriveWalletKeyMaterial,
  generateAddressFromSeed,
  sha256,
} from "@/lib/addresses";
import { COIN_BY_ID, COINS, TOKEN_EXTRA, getCoin, getFeeCoin, getTokenSpec, usdPrice } from "@/lib/coins";
import { deriveTxChainMeta } from "@/lib/explorer";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { holdingAmount, useWallet, type Transaction } from "@/lib/store";
import { lookupOnChainExplorer } from "@/lib/transfer";
import type { ExplorerLookupResult } from "@/lib/transfer-send";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

function formatLocalTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatAgeMinutes(ts: number): string {
  const sec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? "" : "s"} ago`;
  const days = Math.floor(hr / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

interface ChainTelemetry {
  brandTitle: string;
  badgeText: string;
  confirmLabel: string;
  txIdLabel: string;
  blockLabel: string;
  blockSub: string;
  feePrimary: string;
  feeRateTitle: string;
  feeRatePrimary: string;
  feeRateBadge: string;
  sizeTitle: string;
  sizePrimary: string;
  sizeSub: string;
  features: [string, string];
  isUtxoModel: boolean;
  utxoScriptType: string;
  utxoNote: string;
  protocolSectionTitle: string;
  protocolRows: { label: string; value: string; mono?: boolean; accent?: boolean }[];
  versionLabel: string;
  versionValue: string;
}

function buildChainTelemetry(
  chain: string,
  coinId: string,
  symbol: string,
  feeCoinAmt: number,
  feeSymbol: string,
  blockNum: number,
  meta: ReturnType<typeof deriveTxChainMeta>,
  contractAddr?: string,
): ChainTelemetry {
  if (chain === "btc") {
    const sats = Math.round(feeCoinAmt * 1e8);
    return {
      brandTitle: "mempool",
      badgeText: "Bitcoin Mainnet · SegWit UTXO",
      confirmLabel: `${meta.confirmations} confirmations`,
      txIdLabel: "Transaction (TxID)",
      blockLabel: "Block",
      blockSub: `Confirmed in ${meta.confirmations} blocks`,
      feePrimary: `${sats.toLocaleString()} sats`,
      feeRateTitle: "Fee rate",
      feeRatePrimary: "2.00 sat/vB",
      feeRateBadge: "Optimal",
      sizeTitle: "Size",
      sizePrimary: "222 B / 141 vB",
      sizeSub: "564 WU",
      features: ["SegWit", "RBF"],
      isUtxoModel: true,
      utxoScriptType: "P2WPKH",
      utxoNote:
        "SegWit v2 transaction spending 1 native P2WPKH input into 1 recipient payment output and 1 change output.",
      protocolSectionTitle: "UTXO Inputs & Outputs (SegWit Witness)",
      protocolRows: [],
      versionLabel: "Version / Locktime",
      versionValue: "Version 2 · Locktime 0",
    };
  }

  if (chain === "ltc") {
    const lits = Math.round(feeCoinAmt * 1e8);
    return {
      brandTitle: "litecoinspace",
      badgeText: "Litecoin Mainnet · SegWit",
      confirmLabel: `${meta.confirmations} confirmations`,
      txIdLabel: "Transaction (TxID)",
      blockLabel: "Block",
      blockSub: `Confirmed in ${meta.confirmations} blocks`,
      feePrimary: `${lits.toLocaleString()} litoshis`,
      feeRateTitle: "Fee rate",
      feeRatePrimary: "10.0 lit/vB",
      feeRateBadge: "Optimal",
      sizeTitle: "Size",
      sizePrimary: "222 B / 141 vB",
      sizeSub: "564 WU",
      features: ["SegWit", "MWEB Ready"],
      isUtxoModel: true,
      utxoScriptType: "P2WPKH",
      utxoNote:
        "Litecoin native SegWit (ltc1q) transaction spending 1 P2WPKH input into 1 payment output and 1 change output.",
      protocolSectionTitle: "UTXO Inputs & Outputs",
      protocolRows: [],
      versionLabel: "Version / Locktime",
      versionValue: "Version 2 · Locktime 0",
    };
  }

  if (chain === "doge") {
    return {
      brandTitle: "Dogechain",
      badgeText: "Dogecoin Mainnet · UTXO",
      confirmLabel: `${meta.confirmations} confirmations`,
      txIdLabel: "Transaction (TxID)",
      blockLabel: "Block",
      blockSub: "AuxPoW Merged Mined",
      feePrimary: `${formatAmount(feeCoinAmt, 8)} DOGE`,
      feeRateTitle: "Fee rate",
      feeRatePrimary: "0.0001 DOGE/B",
      feeRateBadge: "Standard",
      sizeTitle: "Size",
      sizePrimary: "226 B",
      sizeSub: "904 WU",
      features: ["P2PKH", "AuxPoW"],
      isUtxoModel: true,
      utxoScriptType: "P2PKH",
      utxoNote:
        "Dogecoin P2PKH transaction spending 1 UTXO input into 1 recipient output and 1 change output.",
      protocolSectionTitle: "UTXO Inputs & Outputs",
      protocolRows: [],
      versionLabel: "Version / Locktime",
      versionValue: "Version 1 · Locktime 0",
    };
  }

  if (chain === "ada") {
    return {
      brandTitle: "Cardanoscan",
      badgeText: "Cardano Shelley · eUTXO",
      confirmLabel: "Confirmed · High Assurance",
      txIdLabel: "Transaction Hash",
      blockLabel: "Block / Slot",
      blockSub: "Epoch 542 · Shelley eUTXO",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} ADA`,
      feeRateTitle: "Min Fee Formula",
      feeRatePrimary: "a + b × size",
      feeRateBadge: "Exact",
      sizeTitle: "Tx Size",
      sizePrimary: "297 Bytes",
      sizeSub: "Max 16,384 B",
      features: ["Shelley eUTXO", "No Scripts"],
      isUtxoModel: true,
      utxoScriptType: "Shelley UTXO",
      utxoNote:
        "Cardano Extended UTXO (eUTXO) transaction consuming 1 Shelley input into 1 recipient output and 1 change output.",
      protocolSectionTitle: "eUTXO Inputs & Outputs",
      protocolRows: [],
      versionLabel: "Era / TTL",
      versionValue: "Conway Era · TTL +7200 slots",
    };
  }

  if (chain === "trc20" || chain === "trx") {
    const isTrc20 = coinId === "tether";
    return {
      brandTitle: "TRONSCAN",
      badgeText: isTrc20 ? "TRON Mainnet · TRC-20" : "TRON Mainnet · TVM",
      confirmLabel: `Confirmed by ${meta.confirmedSRs} SRs`,
      txIdLabel: "Transaction Hash",
      blockLabel: "Block",
      blockSub: `${meta.confirmedSRs} Super Representatives`,
      feePrimary: `${formatAmount(feeCoinAmt, 6)} ${feeSymbol}`,
      feeRateTitle: "Resources",
      feeRatePrimary: isTrc20 ? `${meta.energy.toLocaleString()} Energy` : `${meta.bandwidth} Bandwidth`,
      feeRateBadge: feeSymbol === "USDT" ? "Tronify Rental" : "Staked / Burned",
      sizeTitle: "Bandwidth Used",
      sizePrimary: `${meta.bandwidth} B`,
      sizeSub: isTrc20 ? "TriggerSmartContract" : "TransferContract",
      features: [isTrc20 ? "TRC-20" : "Native TRX", "SOLIDITY VM"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: isTrc20 ? "TRC-20 Smart Contract Execution" : "Tron Native Transfer",
      protocolRows: isTrc20
        ? [
            { label: "Contract", value: contractAddr ?? "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", mono: true, accent: true },
            { label: "Function", value: "transfer(address _to, uint256 _value)", mono: true },
            { label: "Energy Consumed", value: `${meta.energy.toLocaleString()} Energy (345 Bandwidth)` },
            { label: "Consume Result", value: "SUCCESS (Ret = 0x01)", accent: true },
          ]
        : [
            { label: "Contract Type", value: "TransferContract (System)", mono: true },
            { label: "Bandwidth Consumed", value: `${meta.bandwidth} Bandwidth` },
            { label: "Consume Result", value: "SUCCESS", accent: true },
          ],
      versionLabel: "Ref Block / Expiration",
      versionValue: `Block #${blockNum} · +60s`,
    };
  }

  if (chain === "eth" || chain === "bnb" || chain === "avax" || chain === "pol") {
    const isErc20 =
      coinId !== "ethereum" && coinId !== "binancecoin" && coinId !== "avalanche-2" && coinId !== "matic-network";
    const explorerBrand =
      chain === "eth"
        ? "Etherscan"
        : chain === "bnb"
          ? "BscScan"
          : chain === "avax"
            ? "Snowtrace"
            : "PolygonScan";
    const gasPriceText =
      chain === "eth"
        ? "2.00 Gwei"
        : chain === "bnb"
          ? "1.00 Gwei"
          : chain === "avax"
            ? "25.00 nAVAX"
            : "30.00 Gwei";
    return {
      brandTitle: explorerBrand,
      badgeText: isErc20 ? `${chain.toUpperCase()} · ERC-20` : `${explorerBrand} Mainnet`,
      confirmLabel: "Success · Finalized",
      txIdLabel: "Transaction Hash",
      blockLabel: "Block",
      blockSub: `${meta.confirmations} Block Confirmations`,
      feePrimary: `${formatAmount(feeCoinAmt, 8)} ${feeSymbol}`,
      feeRateTitle: "Gas Price",
      feeRatePrimary: gasPriceText,
      feeRateBadge: "EIP-1559",
      sizeTitle: "Gas Limit & Usage",
      sizePrimary: isErc20 ? "65,000 / 46,109" : "21,000 / 21,000",
      sizeSub: isErc20 ? "70.94% used" : "100% used",
      features: ["Type 2 (EIP-1559)", isErc20 ? "ERC-20 Transfer" : "Native Value"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: isErc20 ? "ERC-20 Token Transfer & State" : "EVM Execution & Gas Telemetry",
      protocolRows: [
        ...(isErc20 && contractAddr
          ? [
              { label: "Token Contract", value: `${symbol} (${contractAddr})`, mono: true, accent: true },
              { label: "Method", value: "0xa9059cbb · transfer(address,uint256)", mono: true },
            ]
          : [{ label: "Input Data", value: "0x (Native Transfer)", mono: true }]),
        { label: "Nonce / Position", value: `Nonce ${meta.nonce} · Index #14`, mono: true },
        { label: "Gas Fees", value: `Base: ${gasPriceText} | Max Priority: 0.10 Gwei` },
      ],
      versionLabel: "Txn Type / Nonce",
      versionValue: `Type 2 (EIP-1559) · Nonce ${meta.nonce}`,
    };
  }

  if (chain === "sol") {
    return {
      brandTitle: "Solscan",
      badgeText: "Solana Mainnet-Beta",
      confirmLabel: "Finalized (MAX)",
      txIdLabel: "Signature",
      blockLabel: "Slot",
      blockSub: "Confirmed by Supermajority",
      feePrimary: "0.000005 SOL (5,000 lamports)",
      feeRateTitle: "Compute Units",
      feeRatePrimary: "150 / 200,000 CU",
      feeRateBadge: "0.075% CU",
      sizeTitle: "Tx Version",
      sizePrimary: "v0 (Versioned)",
      sizeSub: "1 Signature",
      features: ["SVM Finalized", "System Program"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "Instruction #1 · System Program: Transfer",
      protocolRows: [
        { label: "Program ID", value: "11111111111111111111111111111111", mono: true, accent: true },
        { label: "Instruction", value: "SystemProgram::Transfer (Ix #1)", mono: true },
        { label: "Compute Consumed", value: "150 Compute Units · 0 Priority Lamports" },
      ],
      versionLabel: "Version / Slot",
      versionValue: `v0 · Slot #${blockNum.toLocaleString()}`,
    };
  }

  if (chain === "xrp") {
    return {
      brandTitle: "XRPSCAN",
      badgeText: "XRP Ledger",
      confirmLabel: "tesSUCCESS · Validated",
      txIdLabel: "Transaction Hash",
      blockLabel: "Ledger Index",
      blockSub: "Closed & Validated by UNL",
      feePrimary: "0.000012 XRP (12 drops)",
      feeRateTitle: "Transaction Type",
      feeRatePrimary: "Payment",
      feeRateBadge: "Burned",
      sizeTitle: "Sequence",
      sizePrimary: `#${(84_120_000 + meta.nonce).toLocaleString()}`,
      sizeSub: "tfFullyCanonicalSig",
      features: ["XRPL Payment", "Validated"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "XRPL Ledger Payment Specification",
      protocolRows: [
        { label: "TransactionType", value: "Payment (Direct XRP)", mono: true },
        { label: "Engine Result", value: "tesSUCCESS (0)", accent: true },
        { label: "Flags", value: "0x80000000 (tfFullyCanonicalSig)", mono: true },
      ],
      versionLabel: "Ledger / Sequence",
      versionValue: `Ledger #${blockNum.toLocaleString()} · Seq ${meta.nonce}`,
    };
  }

  if (chain === "ton") {
    return {
      brandTitle: "Tonviewer",
      badgeText: "TON Mainnet · Workchain 0",
      confirmLabel: "Masterchain Finalized",
      txIdLabel: "Transaction Hash",
      blockLabel: "Masterchain Seqno",
      blockSub: "Catchain BFT Shard Confirmed",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} TON`,
      feeRateTitle: "Gas / Forward Fee",
      feeRatePrimary: `${(meta.gasUsed ?? 5_500).toLocaleString()} Gas`,
      feeRateBadge: "Workchain 0",
      sizeTitle: "Message Cell",
      sizePrimary: "Internal Msg (BoC)",
      sizeSub: "Wallet v4r2",
      features: ["Catchain BFT", "Workchain 0"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "TON Workchain Internal Message Execution",
      protocolRows: [
        { label: "Workchain / Shard", value: "0 : 8000000000000000", mono: true },
        { label: "Compute Phase", value: "vm_success · Exit Code 0", accent: true },
        { label: "Action Phase", value: "fwd_fee + action_fee settled", mono: true },
      ],
      versionLabel: "Wallet / Logical Time",
      versionValue: `v4r2 · Seqno #${blockNum.toLocaleString()}`,
    };
  }

  if (chain === "dot") {
    return {
      brandTitle: "Subscan",
      badgeText: "Polkadot Relay Chain · SS58",
      confirmLabel: "GRANDPA Finalized",
      txIdLabel: "Extrinsic Hash",
      blockLabel: "Relay Block",
      blockSub: `${meta.confirmations} Blocks · NPoS Finalized`,
      feePrimary: `${formatAmount(feeCoinAmt, 6)} DOT`,
      feeRateTitle: "Extrinsic Weight",
      feeRatePrimary: `${(meta.gasUsed ?? 145_000).toLocaleString()} RefTime`,
      feeRateBadge: "Finalized",
      sizeTitle: "Pallet Call",
      sizePrimary: "balances.transferKeepAlive",
      sizeSub: `Nonce ${meta.nonce}`,
      features: ["BABE + GRANDPA", "Sr25519"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "Substrate Relay Chain Extrinsic Log",
      protocolRows: [
        { label: "Module / Call", value: "balances · transferKeepAlive", mono: true, accent: true },
        { label: "Extrinsic Status", value: "ExtrinsicSuccess (Finalized)", accent: true },
        { label: "Account Nonce", value: `#${meta.nonce}`, mono: true },
      ],
      versionLabel: "Runtime / Block",
      versionValue: `Spec v1003000 · Block #${blockNum.toLocaleString()}`,
    };
  }

  if (chain === "near") {
    return {
      brandTitle: "NearBlocks",
      badgeText: "NEAR Mainnet · Nightshade",
      confirmLabel: "Doomslug Finalized",
      txIdLabel: "Transaction Digest",
      blockLabel: "Block Height",
      blockSub: "Nightshade Chunk Finalized",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} NEAR`,
      feeRateTitle: "Gas Burned",
      feeRatePrimary: "0.45 TGas",
      feeRateBadge: "30% Burn",
      sizeTitle: "Action Receipt",
      sizePrimary: "Transfer Action",
      sizeSub: "1 Receipt",
      features: ["Nightshade PoS", "Ed25519"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "NEAR ActionReceipt Execution Log",
      protocolRows: [
        { label: "Action Type", value: "ActionReceipt::Transfer", mono: true },
        { label: "Execution Outcome", value: "SUCCESS (Finalized)", accent: true },
        { label: "Gas Burnt / Attached", value: `${(meta.gasUsed ?? 45_000).toLocaleString()} / ${(meta.gasLimit ?? 300_000).toLocaleString()}`, mono: true },
      ],
      versionLabel: "Block / Nonce",
      versionValue: `Block #${blockNum.toLocaleString()} · Nonce ${meta.nonce}`,
    };
  }

  if (chain === "atom") {
    return {
      brandTitle: "Mintscan",
      badgeText: "Cosmos Hub · CometBFT",
      confirmLabel: "Instant Finality",
      txIdLabel: "Transaction Hash",
      blockLabel: "Block Height",
      blockSub: "CometBFT 2/3+ Validator Precommits",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} ATOM`,
      feeRateTitle: "Gas Used / Wanted",
      feeRatePrimary: `${(meta.gasUsed ?? 84_200).toLocaleString()} / ${(meta.gasLimit ?? 100_000).toLocaleString()}`,
      feeRateBadge: "0.025 uatom",
      sizeTitle: "Message Type",
      sizePrimary: "MsgSend (Bank v1beta1)",
      sizeSub: `Sequence ${meta.nonce}`,
      features: ["CometBFT PoS", "IBC Ready"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "Cosmos SDK Bank Module Execution",
      protocolRows: [
        { label: "Message", value: "/cosmos.bank.v1beta1.MsgSend", mono: true, accent: true },
        { label: "Tx Result Code", value: "0 (OK · Committed)", accent: true },
        { label: "Chain ID", value: "cosmoshub-4", mono: true },
      ],
      versionLabel: "Height / Sequence",
      versionValue: `Block #${blockNum.toLocaleString()} · Seq ${meta.nonce}`,
    };
  }

  if (chain === "sui") {
    return {
      brandTitle: "Suiscan",
      badgeText: "Sui Mainnet · Move VM",
      confirmLabel: "Checkpoint Finalized",
      txIdLabel: "Transaction Digest",
      blockLabel: "Checkpoint",
      blockSub: "Mysticeti DAG Parallel Finality",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} SUI`,
      feeRateTitle: "Gas Computation",
      feeRatePrimary: `${(meta.gasUsed ?? 1_500_000).toLocaleString()} MIST`,
      feeRateBadge: "Storage Rebate",
      sizeTitle: "Execution Kind",
      sizePrimary: "ProgrammableTx (PTB)",
      sizeSub: "Move Object Mutated",
      features: ["Sui Move VM", "Mysticeti DAG"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "Sui Move Programmable Transaction Block",
      protocolRows: [
        { label: "PTB Command", value: "PaySui / TransferObjects", mono: true, accent: true },
        { label: "Effects Status", value: "ExecutionStatus::Success", accent: true },
        { label: "Gas Budget", value: `${(meta.gasLimit ?? 5_000_000).toLocaleString()} MIST`, mono: true },
      ],
      versionLabel: "Checkpoint / Epoch",
      versionValue: `Checkpoint #${blockNum.toLocaleString()}`,
    };
  }

  return {
    brandTitle: chain.toUpperCase(),
    badgeText: `${chain.toUpperCase()} Mainnet`,
    confirmLabel: "Confirmed · Finalized",
    txIdLabel: "Transaction Hash",
    blockLabel: "Block Height",
    blockSub: `${meta.confirmations} Confirmations`,
    feePrimary: `${formatAmount(feeCoinAmt, 6)} ${feeSymbol}`,
    feeRateTitle: "Gas / Resource",
    feeRatePrimary: "Standard Priority",
    feeRateBadge: "Finalized",
    sizeTitle: "Execution",
    sizePrimary: "Native Transfer",
    sizeSub: "Verified",
    features: ["Mainnet", "Finalized"],
    isUtxoModel: false,
    utxoScriptType: "",
    utxoNote: "",
    protocolSectionTitle: "On-Chain Execution Telemetry",
    protocolRows: [
      { label: "Status", value: "SUCCESS (Finalized)", accent: true },
      { label: "Confirmations", value: `${meta.confirmations} Blocks` },
    ],
    versionLabel: "Block / Nonce",
    versionValue: `Block #${blockNum.toLocaleString()} · Nonce ${meta.nonce}`,
  };
}

export function ExplorerSheet({
  tx,
  initialAddress,
  open,
  onOpenChange,
}: {
  tx: Transaction | null;
  initialAddress?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const markets = useMarketMap();
  const holdings = useWallet((s) => s.holdings);
  const addresses = useWallet((s) => s.addresses);
  const transactions = useWallet((s) => s.transactions);
  const accountEmail = useWallet((s) => s.accountEmail);
  const walletLabel = useWallet((s) => s.walletLabel);
  const seedPhrase = useWallet((s) => s.seedPhrase);
  const profile = useWallet((s) => s.profile);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [viewMode, setViewMode] = useState<"tx" | "address">("tx");
  const [activeTx, setActiveTx] = useState<Transaction | null>(tx);
  const [inspectedAddress, setInspectedAddress] = useState<string>("");
  const [addressLookup, setAddressLookup] = useState<Extract<ExplorerLookupResult, { ok: true; mode: "address" }> | null>(
    null,
  );
  const [relatedTxs, setRelatedTxs] = useState<Transaction[]>([]);
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<"all" | "in" | "out" | "swap">("all");

  const effectiveTx = activeTx ?? tx;
  const coin = effectiveTx ? (COIN_BY_ID[effectiveTx.coinId] ?? getCoin(effectiveTx.symbol)) : COINS[0];
  const chain = coin?.chain ?? "btc";
  const destCoin = effectiveTx?.toCoinId ? COIN_BY_ID[effectiveTx.toCoinId] : undefined;

  const myWalletAddr =
    addresses[chain] ||
    generateAddressFromSeed(
      coin?.kind ?? "btc",
      sha256(new TextEncoder().encode(`self:${accountEmail}:${chain}`)),
    );
  const externalPeerAddr = generateAddressFromSeed(
    coin?.kind ?? "btc",
    sha256(new TextEncoder().encode(`counterparty:${chain}:${effectiveTx?.hash || effectiveTx?.id || "0"}`)),
  );
  const fromAddr =
    effectiveTx?.fromAddress ||
    (effectiveTx?.type === "receive" || effectiveTx?.type === "buy" ? externalPeerAddr : myWalletAddr);
  const toAddr =
    effectiveTx?.toAddress ||
    (effectiveTx?.type === "receive" || effectiveTx?.type === "buy"
      ? myWalletAddr
      : effectiveTx?.type === "swap" && destCoin
        ? addresses[destCoin.chain] || externalPeerAddr
        : externalPeerAddr);

  useEffect(() => {
    if (!open) return;
    setActiveTx(tx);
    setHistoryFilter("all");
    if (initialAddress && initialAddress.trim()) {
      const clean = initialAddress.trim();
      setViewMode("address");
      setInspectedAddress(clean);
      setSearchInput(clean);
      void runLookup(clean, "address");
    } else if (tx) {
      setViewMode("tx");
      setSearchInput(tx.hash || tx.id);
      void runLookup(tx.hash || tx.id, "tx");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tx, initialAddress]);

  async function runLookup(rawQuery: string, preferredMode?: "tx" | "address") {
    const q = rawQuery.trim();
    if (!q) return;
    setLoadingLookup(true);
    try {
      const res = await lookupOnChainExplorer({ data: { query: q, chainHint: chain } });
      if (res.ok) {
        if (res.mode === "tx") {
          setActiveTx(res.tx);
          setRelatedTxs(res.relatedTransactions);
          if (preferredMode !== "address") {
            setViewMode("tx");
          }
        } else {
          setAddressLookup(res);
          setInspectedAddress(res.address);
          setViewMode("address");
        }
        return;
      }
      const qLower = q.toLowerCase();
      const localMatchTx = transactions.find(
        (t) => t.hash.toLowerCase() === qLower || t.id.toLowerCase() === qLower,
      );
      if (localMatchTx && preferredMode !== "address") {
        setActiveTx(localMatchTx);
        setViewMode("tx");
        return;
      }
      const compat = detectAddressCompatibleCoins(q);
      const matchedMineChains = Object.entries(addresses)
        .filter(([, a]) => a && a.toLowerCase() === qLower)
        .map(([ch]) => ch);
      const isMine = matchedMineChains.length > 0;
      const addrChain =
        (isMine ? matchedMineChains[0] : undefined) ?? compat[0]?.chain ?? chain;
      const localTxsForAddr = transactions
        .filter((t) => {
          if (t.fromAddress?.toLowerCase() === qLower || t.toAddress?.toLowerCase() === qLower) {
            return true;
          }
          if (!isMine) return false;
          const tCoin = COIN_BY_ID[t.coinId];
          const tToCoin = t.toCoinId ? COIN_BY_ID[t.toCoinId] : undefined;
          return Boolean(
            (tCoin && matchedMineChains.includes(tCoin.chain)) ||
              (tToCoin && matchedMineChains.includes(tToCoin.chain)),
          );
        })
        .sort((a, b) => b.timestamp - a.timestamp);
      let rxUsd = 0;
      let sentUsd = 0;
      const rxByCoin: Record<string, number> = {};
      const sentByCoin: Record<string, number> = {};
      for (const t of localTxsForAddr) {
        if (t.status !== "confirmed") continue;
        const isTo = t.toAddress?.toLowerCase() === qLower;
        const isFrom = t.fromAddress?.toLowerCase() === qLower;
        const isIn =
          t.type !== "swap" &&
          ((isTo && !isFrom) || (!isFrom && (t.type === "receive" || t.type === "buy")));
        if (t.type === "swap") {
          sentUsd += t.usdValue;
          sentByCoin[t.symbol] = (sentByCoin[t.symbol] ?? 0) + t.amount;
          if (t.toSymbol && t.toAmount) {
            rxUsd += t.usdValue;
            rxByCoin[t.toSymbol] = (rxByCoin[t.toSymbol] ?? 0) + t.toAmount;
          }
        } else if (isIn) {
          rxUsd += t.usdValue;
          rxByCoin[t.symbol] = (rxByCoin[t.symbol] ?? 0) + t.amount;
        } else {
          sentUsd += t.usdValue;
          sentByCoin[t.symbol] = (sentByCoin[t.symbol] ?? 0) + t.amount;
        }
      }
      const coinsList = (
        isMine
          ? COINS.filter((c) => matchedMineChains.includes(c.chain))
          : compat.length > 0
            ? compat
            : COINS.filter((c) => c.chain === addrChain)
      ).map((c) => {
        const bal = isMine ? holdingAmount(holdings, c.id) : 0;
        const spec = getTokenSpec(c);
        return {
          id: c.id,
          symbol: c.symbol,
          name: c.name,
          chain: c.chain,
          chainName: c.chainName,
          balance: bal,
          usdValue: bal * usdPrice(c.id, markets[c.id]?.price),
          tokenStandard: spec.badge,
          contractAddress: spec.contractAddress,
        };
      });
      setAddressLookup({
        ok: true,
        mode: "address",
        address: q,
        chain: addrChain,
        chainName: `${addrChain.toUpperCase()} Mainnet`,
        isKnownPlatformWallet: isMine,
        coins: coinsList,
        transactions: localTxsForAddr,
        totalReceivedUsd: rxUsd,
        totalSentUsd: sentUsd,
        totalReceivedByCoin: rxByCoin,
        totalSentByCoin: sentByCoin,
        firstSeenAt: localTxsForAddr.length ? localTxsForAddr[localTxsForAddr.length - 1].timestamp : null,
        lastSeenAt: localTxsForAddr.length ? localTxsForAddr[0].timestamp : null,
        txCount: localTxsForAddr.length,
      });
      setInspectedAddress(q);
      setViewMode("address");
    } catch {
      toast.error("Could not query blockchain ledger.");
    } finally {
      setLoadingLookup(false);
    }
  }

  function inspectAddress(addr: string) {
    if (!addr) return;
    setSearchInput(addr);
    setInspectedAddress(addr);
    setHistoryFilter("all");
    void runLookup(addr, "address");
  }

  function inspectTx(targetTx: Transaction) {
    setActiveTx(targetTx);
    setSearchInput(targetTx.hash || targetTx.id);
    setViewMode("tx");
    void runLookup(targetTx.hash || targetTx.id, "tx");
  }

  const filteredAddressTxs = useMemo(() => {
    const list = addressLookup?.transactions ?? [];
    return list.filter((t) => {
      if (historyFilter === "in") return t.type === "receive" || t.type === "buy";
      if (historyFilter === "out") return t.type === "send";
      if (historyFilter === "swap") return t.type === "swap";
      return true;
    });
  }, [addressLookup, historyFilter]);

  if (!effectiveTx && !initialAddress) return null;

  const meta = deriveTxChainMeta(
    effectiveTx?.hash || effectiveTx?.id || "0x0",
    effectiveTx?.timestamp ?? Date.now(),
    chain,
    effectiveTx?.status ?? "confirmed",
  );
  const blockNum = meta.blockNumber ?? 894_127;
  const liveCoinPx = coin ? usdPrice(coin.id, markets[coin.id]?.price) : 1;
  const nativeGasCoin = coin ? getFeeCoin(coin) : undefined;
  const feeCoin = getCoin(
    effectiveTx?.feeSymbol || (nativeGasCoin ? nativeGasCoin.symbol : effectiveTx?.symbol || "BTC"),
  );
  const feeCoinPx = feeCoin ? usdPrice(feeCoin.id, markets[feeCoin.id]?.price) : liveCoinPx;
  const displayUsd =
    effectiveTx && effectiveTx.usdValue > 0
      ? effectiveTx.usdValue
      : (effectiveTx?.amount ?? 0) * liveCoinPx;
  const currentBal = coin ? holdingAmount(holdings, coin.id) : 0;
  const currentBalUsd = currentBal * liveCoinPx;
  const nativeGasBal = nativeGasCoin ? holdingAmount(holdings, nativeGasCoin.id) : 0;
  const destCoinBal = destCoin ? holdingAmount(holdings, destCoin.id) : 0;

  const keyDomain = seedPhrase.trim() || accountEmail || "TRUST-WALLET-PRIMARY-AUREX-V1";
  const keyMaterial = deriveWalletKeyMaterial(keyDomain, addresses);
  const chainKeyInfo = keyMaterial.chains.find((c) => c.chain === chain);
  const derivationSpec = chainDerivationMeta(chain);
  const blockHashHex = bytesToHex(sha256(new TextEncoder().encode(`block-header:${chain}:${blockNum}`)));
  const blockHash =
    chain === "eth" || chain === "bnb" || chain === "avax" || chain === "pol" || chain === "dot"
      ? `0x${blockHashHex}`
      : blockHashHex;
  const ownerDisplay =
    `${profile.firstName || ""} ${profile.lastName || ""}`.trim() || walletLabel || "Main Wallet 1";

  const feeCoinAmt = effectiveTx && effectiveTx.fee > 0 ? effectiveTx.fee : (coin?.fee ?? 0.00000282);
  const feeSym = effectiveTx?.feeSymbol || feeCoin?.symbol || coin?.symbol || "BTC";
  const feeUsd = feeSym === "USD" ? feeCoinAmt : feeCoinAmt * feeCoinPx;
  const contractAddr = coin ? TOKEN_EXTRA[coin.id]?.contractAddress : undefined;

  const telemetry = buildChainTelemetry(
    chain,
    coin?.id ?? effectiveTx?.coinId ?? "bitcoin",
    effectiveTx?.symbol ?? "BTC",
    feeCoinAmt,
    feeSym,
    blockNum,
    meta,
    contractAddr,
  );

  const myWalletLower = myWalletAddr.toLowerCase();
  const txInvolvesMyWallet = Boolean(
    effectiveTx &&
      (fromAddr.toLowerCase() === myWalletLower ||
        toAddr.toLowerCase() === myWalletLower ||
        Object.values(addresses).some(
          (a) =>
            Boolean(a) &&
            (a.toLowerCase() === fromAddr.toLowerCase() || a.toLowerCase() === toAddr.toLowerCase()),
        )),
  );
  const latestChainSend = transactions.find((item) => {
    const itemCoin = COIN_BY_ID[item.coinId];
    return item.type === "send" && itemCoin?.chain === chain;
  });
  const isMyLatestUtxoSend = Boolean(
    txInvolvesMyWallet &&
      effectiveTx?.type === "send" &&
      latestChainSend &&
      (latestChainSend.id === effectiveTx.id || latestChainSend.hash === effectiveTx.hash),
  );

  const changeSeed = sha256(new TextEncoder().encode(`utxo:change:${effectiveTx?.hash || effectiveTx?.id || "0"}`));
  const changeAddr = telemetry.isUtxoModel
    ? generateAddressFromSeed(coin?.kind ?? "btc", changeSeed)
    : fromAddr;
  const changeAmt = isMyLatestUtxoSend ? Math.max(0, Number(currentBal.toFixed(8))) : 0;
  const sameCoinFee = feeSym.toUpperCase() === (effectiveTx?.symbol ?? "BTC").toUpperCase();
  const txAmt = effectiveTx?.amount ?? 0;
  const inputAmt = telemetry.isUtxoModel
    ? Number((txAmt + (sameCoinFee ? feeCoinAmt : 0) + changeAmt).toFixed(8))
    : Number((txAmt + (sameCoinFee ? feeCoinAmt : 0)).toFixed(8));

  const txHistoryList =
    relatedTxs.length > 0
      ? relatedTxs
      : transactions.filter((item) => {
          const itemCoin = COIN_BY_ID[item.coinId];
          return itemCoin?.chain === chain;
        });

  async function copyVal(key: string, val: string) {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedKey(null), 1400);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[95dvh] max-h-[95dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-white/10 bg-[#0d1017] p-0 text-white sm:rounded-3xl [&>button]:hidden">
        <DialogTitle className="sr-only">{telemetry.brandTitle} On-Chain Explorer</DialogTitle>
        <DialogDescription className="sr-only">
          On-chain transaction confirmation, wallet address search, and full historical activity ledger
        </DialogDescription>

        {/* Sticky Explorer Header + Universal Address / TxID Search Bar */}
        <div className="sticky top-0 z-20 border-b border-white/10 bg-[#11151f]/95 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {viewMode === "address" && effectiveTx ? (
                <button
                  type="button"
                  onClick={() => setViewMode("tx")}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/8 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/15"
                >
                  <ArrowLeft className="size-3.5" />
                  <span>Tx Receipt</span>
                </button>
              ) : (
                <span className="flex size-7 items-center justify-center rounded-lg bg-[#6d5dfc] font-mono text-xs font-bold text-white">
                  {telemetry.brandTitle[0].toLowerCase()}
                </span>
              )}
              <span className="font-display text-sm font-bold tracking-tight text-white sm:text-base">
                {viewMode === "address" ? "Wallet Address Blockchain Explorer" : telemetry.brandTitle}
              </span>
              <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-300">
                {viewMode === "address" && addressLookup ? addressLookup.chainName : telemetry.badgeText}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {loadingLookup ? (
                <Loader2 className="size-4 animate-spin text-[#28c780]" />
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#28c780]/15 px-2.5 py-1 text-[11px] font-semibold text-[#28c780]">
                  <CheckCircle2 className="size-3.5" />
                  {viewMode === "address" ? "Live Ledger" : telemetry.confirmLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="flex size-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!searchInput.trim()) return;
              void runLookup(searchInput.trim());
            }}
            className="mt-2.5 flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search any Wallet Address (T..., 0x..., bc1...) or TxID..."
                className="h-9 w-full rounded-xl border border-white/12 bg-[#090c12] pr-2.5 pl-8 font-mono text-[11px] text-white placeholder:text-zinc-500 focus:border-[#28c780] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[#4844f4] px-3.5 font-display text-xs font-bold text-white hover:bg-[#5b57f5]"
            >
              <Search className="size-3.5" />
              <span>Inspect</span>
            </button>
          </form>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {effectiveTx ? (
              <button
                type="button"
                onClick={() => setViewMode("tx")}
                className={cn(
                  "rounded-lg px-2.5 py-1 font-mono text-[10px] font-bold transition-all",
                  viewMode === "tx"
                    ? "bg-[#6d5dfc] text-white"
                    : "border border-white/10 bg-[#141923] text-zinc-300 hover:text-white",
                )}
              >
                Tx Receipt
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => inspectAddress(fromAddr)}
              className={cn(
                "rounded-lg px-2.5 py-1 font-mono text-[10px] font-semibold transition-all",
                viewMode === "address" && inspectedAddress.toLowerCase() === fromAddr.toLowerCase()
                  ? "bg-[#4844f4] font-bold text-white"
                  : "border border-white/10 bg-[#141923] text-zinc-300 hover:text-white",
              )}
            >
              Sender: {shortAddress(fromAddr, 5, 4)}
            </button>
            <button
              type="button"
              onClick={() => inspectAddress(toAddr)}
              className={cn(
                "rounded-lg px-2.5 py-1 font-mono text-[10px] font-semibold transition-all",
                viewMode === "address" && inspectedAddress.toLowerCase() === toAddr.toLowerCase()
                  ? "bg-[#4844f4] font-bold text-white"
                  : "border border-white/10 bg-[#141923] text-zinc-300 hover:text-white",
              )}
            >
              Recipient: {shortAddress(toAddr, 5, 4)}
            </button>
            <button
              type="button"
              onClick={() => inspectAddress(myWalletAddr)}
              className={cn(
                "rounded-lg px-2.5 py-1 font-mono text-[10px] font-semibold transition-all",
                viewMode === "address" && inspectedAddress.toLowerCase() === myWalletAddr.toLowerCase()
                  ? "bg-[#4844f4] font-bold text-white"
                  : "border border-white/10 bg-[#141923] text-zinc-300 hover:text-white",
              )}
            >
              Wallet: {shortAddress(myWalletAddr, 5, 4)}
            </button>
          </div>
        </div>

        {/* MODE A: WALLET ADDRESS FULL HISTORICAL EXPLORER VIEW */}
        {viewMode === "address" && addressLookup ? (
          <div className="space-y-4 px-4 py-4 pb-8">
            <div className="rounded-2xl border border-[#28c780]/35 bg-[#141923] p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#28c780]/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#28c780] uppercase">
                      <ShieldCheck className="size-3" />
                      {addressLookup.chainName}
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                      {addressLookup.isKnownPlatformWallet ? "Verified Wallet Address" : "On-Chain Address"}
                    </span>
                  </div>

                  <p className="font-mono text-xs break-all text-white">{addressLookup.address}</p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void copyVal("inspected-addr", addressLookup.address)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/8 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#28c780] hover:bg-white/15"
                    >
                      {copiedKey === "inspected-addr" ? <Check className="size-3" /> : <Copy className="size-3" />}
                      <span>{copiedKey === "inspected-addr" ? "Copied" : "Copy Address"}</span>
                    </button>
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-zinc-400">
                      <Clock className="size-3 text-[#28c780]" />
                      First Seen:{" "}
                      {addressLookup.firstSeenAt
                        ? new Date(addressLookup.firstSeenAt).toLocaleDateString()
                        : "Genesis"}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-zinc-400">
                      <Activity className="size-3 text-[#7c8cff]" />
                      Last Active:{" "}
                      {addressLookup.lastSeenAt
                        ? new Date(addressLookup.lastSeenAt).toLocaleString()
                        : "Active"}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-center self-start rounded-xl bg-white p-2">
                  <AddressQr value={addressLookup.address} size={84} />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-white/8 bg-[#0d1017] p-3">
                  <p className="font-mono text-[10px] text-zinc-400 uppercase">Current Balance</p>
                  <p className="mt-1 font-mono text-sm font-bold text-[#28c780] tabular">
                    {formatUsdFull(addressLookup.coins.reduce((s, c) => s + c.usdValue, 0))}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
                    {addressLookup.coins.length} {addressLookup.coins.length === 1 ? "Asset" : "Assets"}
                  </p>
                </div>

                <div className="rounded-xl border border-white/8 bg-[#0d1017] p-3">
                  <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Received</p>
                  <p className="mt-1 font-mono text-sm font-bold text-[#28c780] tabular">
                    +{formatUsdFull(addressLookup.totalReceivedUsd)}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
                    {Object.entries(addressLookup.totalReceivedByCoin)
                      .map(([sym, amt]) => `${formatAmount(amt, 4)} ${sym}`)
                      .join(" · ") || "0"}
                  </p>
                </div>

                <div className="rounded-xl border border-white/8 bg-[#0d1017] p-3">
                  <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Sent</p>
                  <p className="mt-1 font-mono text-sm font-bold text-[#ff6b6b] tabular">
                    -{formatUsdFull(addressLookup.totalSentUsd)}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
                    {Object.entries(addressLookup.totalSentByCoin)
                      .map(([sym, amt]) => `${formatAmount(amt, 4)} ${sym}`)
                      .join(" · ") || "0"}
                  </p>
                </div>

                <div className="rounded-xl border border-white/8 bg-[#0d1017] p-3">
                  <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Transfers</p>
                  <p className="mt-1 font-mono text-sm font-bold text-white">{addressLookup.txCount}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-[#7c8cff]">Inception → Today</p>
                </div>
              </div>

              <div className="mt-3.5 space-y-1.5">
                <p className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-zinc-400 uppercase">
                  <Layers className="size-3 text-[#28c780]" />
                  <span>Token Holdings on This Address</span>
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {addressLookup.coins.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-xl border border-white/8 bg-[#0d1017] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-white">{c.symbol}</span>
                        <span className="ms-1.5 rounded bg-white/8 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300">
                          {c.tokenStandard}
                        </span>
                        <p className="text-[10px] text-zinc-400">{c.name}</p>
                      </div>
                      <div className="text-right font-mono">
                        <p className="font-bold text-white">
                          {formatAmount(c.balance, 6)} {c.symbol}
                        </p>
                        <p className="text-[10px] text-[#28c780]">{formatUsdFull(c.usdValue)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-white">
                    Complete Address Transaction History ({filteredAddressTxs.length})
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    All transactions from inception until today. Click any row to inspect its receipt.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "all", label: `All (${addressLookup.transactions.length})` },
                      {
                        id: "in",
                        label: `In (${addressLookup.transactions.filter((t) => t.type === "receive" || t.type === "buy").length})`,
                      },
                      {
                        id: "out",
                        label: `Out (${addressLookup.transactions.filter((t) => t.type === "send").length})`,
                      },
                      {
                        id: "swap",
                        label: `Swap (${addressLookup.transactions.filter((t) => t.type === "swap").length})`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHistoryFilter(tab.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 font-mono text-[10px] font-bold",
                        historyFilter === tab.id
                          ? "bg-[#28c780] text-[#04120a]"
                          : "border border-white/10 bg-[#0d1017] text-zinc-300 hover:text-white",
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredAddressTxs.length === 0 ? (
                <div className="rounded-xl border border-white/8 bg-[#0d1017] p-6 text-center text-xs text-zinc-400">
                  No transactions recorded for this filter on {shortAddress(addressLookup.address, 8, 6)}.
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredAddressTxs.map((item) => {
                    const isIn = item.type === "receive" || item.type === "buy";
                    const isSwap = item.type === "swap";
                    const itemCoin = COIN_BY_ID[item.coinId] ?? getCoin(item.symbol) ?? COINS[0];
                    const itemMeta = deriveTxChainMeta(
                      item.hash || item.id,
                      item.timestamp,
                      itemCoin.chain,
                      item.status,
                    );
                    return (
                      <div
                        key={`${item.id}-${item.hash}`}
                        className="rounded-xl border border-white/8 bg-[#0d1017] p-3 text-xs hover:border-[#28c780]/40"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase",
                                isIn
                                  ? "bg-[#28c780]/20 text-[#28c780]"
                                  : isSwap
                                    ? "bg-sky-500/20 text-sky-300"
                                    : "bg-amber-500/20 text-amber-300",
                              )}
                            >
                              {isIn ? (
                                <ArrowDownLeft className="size-3" />
                              ) : isSwap ? (
                                <RefreshCw className="size-3" />
                              ) : (
                                <ArrowUpRight className="size-3" />
                              )}
                              {isIn ? "IN" : isSwap ? "SWAP" : "OUT"}
                            </span>
                            <button
                              type="button"
                              onClick={() => inspectTx(item)}
                              className="font-mono text-[11px] font-bold text-[#7c8cff] hover:underline"
                            >
                              {shortAddress(item.hash || item.id, 8, 6)}
                            </button>
                            {itemMeta.blockNumber ? (
                              <span className="font-mono text-[10px] text-zinc-400">
                                Block #{itemMeta.blockNumber.toLocaleString()}
                              </span>
                            ) : null}
                          </div>
                          <span
                            className={cn(
                              "font-mono text-xs font-bold tabular",
                              isIn ? "text-[#28c780]" : "text-white",
                            )}
                          >
                            {isIn ? "+" : isSwap ? "" : "-"}
                            {formatAmount(item.amount, 6)} {item.symbol} (≈ {formatUsdFull(item.usdValue)})
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-zinc-400">
                          <div className="flex flex-wrap items-center gap-1">
                            {item.fromAddress ? (
                              <>
                                <span>From:</span>
                                <button
                                  type="button"
                                  onClick={() => inspectAddress(item.fromAddress!)}
                                  className="text-[#7c8cff] hover:underline"
                                >
                                  {shortAddress(item.fromAddress, 6, 5)}
                                </button>
                              </>
                            ) : null}
                            {item.toAddress ? (
                              <>
                                <ArrowRight className="size-2.5" />
                                <span>To:</span>
                                <button
                                  type="button"
                                  onClick={() => inspectAddress(item.toAddress!)}
                                  className="text-[#7c8cff] hover:underline"
                                >
                                  {shortAddress(item.toAddress, 6, 5)}
                                </button>
                              </>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2">
                            <span>{formatLocalTimestamp(item.timestamp)}</span>
                            <button
                              type="button"
                              onClick={() => inspectTx(item)}
                              className="rounded bg-white/8 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-white/15"
                            >
                              Receipt →
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    void navigate({
                      to: "/wallet/tx/$hash",
                      params: { hash: addressLookup.address },
                      search: { chain: addressLookup.chain },
                    });
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#4844f4] font-display text-xs font-semibold text-white shadow-lg transition-colors hover:bg-[#5b57f5]"
                >
                  <span>Open Full {addressLookup.chainName} Dedicated Blockchain Explorer</span>
                  <ExternalLink className="size-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : effectiveTx ? (
          /* MODE B: TRANSACTION RECEIPT & BLOCKCHAIN TELEMETRY VIEW */
          <div className="space-y-4 px-4 py-4 pb-8">
            <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                  {telemetry.txIdLabel}
                </span>
                <button
                  type="button"
                  onClick={() => void copyVal("txid", effectiveTx.hash)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#7c8cff] hover:underline"
                >
                  {copiedKey === "txid" ? (
                    <>
                      <Check className="size-3.5 text-[#28c780]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      Copy TxID
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1.5 font-mono text-xs leading-relaxed break-all text-zinc-100">
                {effectiveTx.hash}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
                <p className="text-[11px] text-zinc-400">Timestamp</p>
                <p className="mt-1 font-mono text-xs font-semibold text-white tabular">
                  {formatLocalTimestamp(effectiveTx.timestamp)}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">{formatAgeMinutes(effectiveTx.timestamp)}</p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
                <p className="text-[11px] text-zinc-400">{telemetry.blockLabel}</p>
                <p className="mt-1 font-mono text-sm font-bold text-[#7c8cff] tabular">
                  #{blockNum.toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">{telemetry.blockSub}</p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
                <p className="text-[11px] text-zinc-400">Fee</p>
                <p className="mt-1 font-mono text-xs font-semibold text-white tabular">
                  {telemetry.feePrimary}
                </p>
                <p className="mt-0.5 text-[11px] text-[#28c780] tabular">{formatUsdFull(feeUsd)}</p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
                <p className="text-[11px] text-zinc-400">{telemetry.feeRateTitle}</p>
                <p className="mt-1 font-mono text-xs font-semibold text-white tabular">
                  {telemetry.feeRatePrimary}
                </p>
                <p className="mt-0.5 inline-block rounded bg-[#28c780]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#28c780]">
                  {telemetry.feeRateBadge}
                </p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
                <p className="text-[11px] text-zinc-400">{telemetry.sizeTitle}</p>
                <p className="mt-1 font-mono text-xs font-semibold text-white tabular">
                  {telemetry.sizePrimary}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400 tabular">{telemetry.sizeSub}</p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
                <p className="text-[11px] text-zinc-400">Features</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <span className="rounded bg-[#28c780]/15 px-2 py-0.5 text-[10px] font-semibold text-[#28c780]">
                    {telemetry.features[0]}
                  </span>
                  <span className="rounded bg-[#3275ff]/20 px-2 py-0.5 text-[10px] font-semibold text-[#7ca8ff]">
                    {telemetry.features[1]}
                  </span>
                </div>
              </div>
            </div>

            {telemetry.isUtxoModel ? (
              <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
                <h3 className="font-display text-sm font-bold text-white">
                  {telemetry.protocolSectionTitle}
                </h3>

                <div className="mt-3">
                  <p className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                    1 Input Consumed (Click Address to Inspect Full History)
                  </p>
                  <div className="mt-1.5 rounded-xl border border-white/10 bg-[#0d1017] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                        #0 · {telemetry.utxoScriptType}
                      </span>
                      <span className="font-mono text-xs font-bold text-[#ff6b6b] tabular">
                        {formatAmount(inputAmt, 8)} {effectiveTx.symbol}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => inspectAddress(fromAddr)}
                        className="text-left font-mono text-[11px] break-all text-[#7c8cff] underline decoration-[#7c8cff]/40 underline-offset-4 hover:text-[#28c780]"
                      >
                        {fromAddr}
                      </button>
                      <button
                        type="button"
                        onClick={() => inspectAddress(fromAddr)}
                        className="rounded-lg border border-[#28c780]/35 bg-[#28c780]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#28c780]"
                      >
                        Inspect History →
                      </button>
                    </div>
                  </div>
                </div>

                <div className="my-3 flex items-center justify-center">
                  <span className="rounded-full border border-white/10 bg-[#1c2230] px-3 py-1 font-mono text-[11px] text-zinc-300">
                    ↓ {telemetry.feePrimary} miner fee
                  </span>
                </div>

                <div>
                  <p className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                    {changeAmt > 0 ? "2 Outputs Created" : "1 Output Created"} (Click Address to Inspect Full History)
                  </p>
                  <div className="mt-1.5 space-y-2">
                    <div className="rounded-xl border border-[#28c780]/30 bg-[#0d1017] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-[#28c780]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#28c780]">
                          #0 Payment
                        </span>
                        <div className="text-right tabular">
                          <p className="font-mono text-xs font-bold text-[#28c780]">
                            {formatAmount(effectiveTx.amount, 8)} {effectiveTx.symbol}
                          </p>
                          <p className="text-[10px] text-zinc-400">{formatUsdFull(displayUsd)}</p>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => inspectAddress(toAddr)}
                          className="text-left font-mono text-[11px] break-all text-[#7c8cff] underline decoration-[#7c8cff]/40 underline-offset-4 hover:text-[#28c780]"
                        >
                          {toAddr}
                        </button>
                        <button
                          type="button"
                          onClick={() => inspectAddress(toAddr)}
                          className="rounded-lg border border-[#28c780]/35 bg-[#28c780]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#28c780]"
                        >
                          Inspect History →
                        </button>
                      </div>
                    </div>

                    {changeAmt > 0 ? (
                      <div className="rounded-xl border border-white/10 bg-[#0d1017] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                            #1 Change
                          </span>
                          <div className="text-right tabular">
                            <p className="font-mono text-xs font-semibold text-zinc-200">
                              {formatAmount(changeAmt, 8)} {effectiveTx.symbol}
                            </p>
                            <p className="text-[10px] text-zinc-400">
                              {formatUsdFull(changeAmt * liveCoinPx)}
                            </p>
                          </div>
                        </div>
                        <p className="mt-2 font-mono text-[11px] break-all text-zinc-400">{changeAddr}</p>
                      </div>
                    ) : null}
                  </div>
                </div>

                <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">{telemetry.utxoNote}</p>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
                <h3 className="font-display text-sm font-bold text-white">
                  {telemetry.protocolSectionTitle}
                </h3>

                <div className="mt-3 space-y-2">
                  <div className="rounded-xl border border-white/10 bg-[#0d1017] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                        Sender / Signer (Click to Inspect Address)
                      </span>
                      <span className="font-mono text-xs font-bold text-[#ff6b6b] tabular">
                        -{formatAmount(effectiveTx.amount, 8)} {effectiveTx.symbol}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => inspectAddress(fromAddr)}
                        className="text-left font-mono text-[11px] break-all text-[#7c8cff] underline decoration-[#7c8cff]/40 underline-offset-4 hover:text-[#28c780]"
                      >
                        {fromAddr}
                      </button>
                      <button
                        type="button"
                        onClick={() => inspectAddress(fromAddr)}
                        className="rounded-lg border border-[#28c780]/35 bg-[#28c780]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#28c780]"
                      >
                        Inspect History →
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-center py-0.5">
                    <span className="rounded-full border border-white/10 bg-[#1c2230] px-3 py-1 font-mono text-[11px] text-zinc-300">
                      ↓ {telemetry.feePrimary} network fee
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#28c780]/30 bg-[#0d1017] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-[#28c780]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#28c780]">
                        Recipient (Click to Inspect Address)
                      </span>
                      <div className="text-right tabular">
                        <p className="font-mono text-xs font-bold text-[#28c780]">
                          {effectiveTx.type === "swap" && effectiveTx.toAmount && effectiveTx.toSymbol
                            ? `+${formatAmount(effectiveTx.toAmount, 8)} ${effectiveTx.toSymbol}`
                            : `+${formatAmount(effectiveTx.amount, 8)} ${effectiveTx.symbol}`}
                        </p>
                        <p className="text-[10px] text-zinc-400">{formatUsdFull(displayUsd)}</p>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => inspectAddress(toAddr)}
                        className="text-left font-mono text-[11px] break-all text-[#7c8cff] underline decoration-[#7c8cff]/40 underline-offset-4 hover:text-[#28c780]"
                      >
                        {toAddr}
                      </button>
                      <button
                        type="button"
                        onClick={() => inspectAddress(toAddr)}
                        className="rounded-lg border border-[#28c780]/35 bg-[#28c780]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#28c780]"
                      >
                        Inspect History →
                      </button>
                    </div>
                  </div>
                </div>

                {telemetry.protocolRows.length > 0 ? (
                  <dl className="mt-3 divide-y divide-white/10 border-t border-white/10 pt-2 text-xs">
                    {telemetry.protocolRows.map((row) => (
                      <div key={row.label} className="flex items-start justify-between gap-3 py-2">
                        <dt className="shrink-0 text-zinc-400">{row.label}</dt>
                        <dd
                          className={
                            row.accent
                              ? "text-right font-mono text-[11px] font-semibold break-all text-[#28c780]"
                              : row.mono
                                ? "text-right font-mono text-[11px] break-all text-zinc-200"
                                : "text-right text-zinc-200"
                          }
                        >
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </div>
            )}

            {/* Wallet On-Chain State & Key Attestation (only shown when tx involves the logged-in user's wallet) */}
            {txInvolvesMyWallet ? (
              <div className="rounded-2xl border border-[#3275ff]/30 bg-[#141923] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wallet className="size-4 text-[#7c8cff]" />
                    <h3 className="font-display text-sm font-bold text-white">
                      Wallet On-Chain State & Key Attestation
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#28c780]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#28c780]">
                    <ShieldCheck className="size-3" />
                    Verified Signer
                  </span>
                </div>

                <div className="mt-3 rounded-xl border border-white/10 bg-[#0d1017] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                      Active Wallet ({coin?.chainName ?? chain.toUpperCase()})
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void copyVal("walletAddr", myWalletAddr)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7c8cff] hover:underline"
                      >
                        {copiedKey === "walletAddr" ? <Check className="size-3" /> : <Copy className="size-3" />}
                        {copiedKey === "walletAddr" ? "Copied" : "Copy"}
                      </button>
                      <button
                        type="button"
                        onClick={() => inspectAddress(myWalletAddr)}
                        className="rounded-lg border border-[#28c780]/35 bg-[#28c780]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#28c780]"
                      >
                        Full Wallet History →
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 font-display text-xs font-bold text-white">{ownerDisplay}</p>
                  <button
                    type="button"
                    onClick={() => inspectAddress(myWalletAddr)}
                    className="mt-1 text-left font-mono text-[11px] break-all text-[#28c780] underline decoration-[#28c780]/40 underline-offset-4"
                  >
                    {myWalletAddr}
                  </button>
                </div>

                <dl className="mt-3 divide-y divide-white/10 text-xs">
                  <div className="flex items-center justify-between gap-3 py-2">
                    <dt className="text-zinc-400">Post-Tx {coin?.symbol ?? effectiveTx.symbol} Balance</dt>
                    <dd className="text-right font-mono font-semibold text-white tabular">
                      {formatAmount(currentBal, 8)} {coin?.symbol ?? effectiveTx.symbol}{" "}
                      <span className="text-zinc-400">({formatUsdFull(currentBalUsd)})</span>
                    </dd>
                  </div>

                  {effectiveTx.type === "swap" && destCoin ? (
                    <div className="flex items-center justify-between gap-3 py-2">
                      <dt className="text-zinc-400">Post-Tx {destCoin.symbol} Balance</dt>
                      <dd className="text-right font-mono font-semibold text-[#28c780] tabular">
                        {formatAmount(destCoinBal, 8)} {destCoin.symbol}
                      </dd>
                    </div>
                  ) : null}

                  {nativeGasCoin && nativeGasCoin.id !== coin?.id ? (
                    <div className="flex items-center justify-between gap-3 py-2">
                      <dt className="text-zinc-400">Native {nativeGasCoin.symbol} Gas Balance</dt>
                      <dd className="text-right font-mono text-zinc-200 tabular">
                        {formatAmount(nativeGasBal, 6)} {nativeGasCoin.symbol}
                      </dd>
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between gap-3 py-2">
                    <dt className="inline-flex items-center gap-1 text-zinc-400">
                      <KeyRound className="size-3 text-[#7c8cff]" />
                      <span>Key Hash ID / Fingerprint</span>
                    </dt>
                    <dd className="font-mono text-[11px] text-zinc-200">
                      {chainKeyInfo?.keyHashId ?? "0x8a41e9c0f3b2"} · [{keyMaterial.masterFingerprint}]
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-3 py-2">
                    <dt className="text-zinc-400">HD Derivation Path</dt>
                    <dd className="font-mono text-[11px] text-zinc-200">
                      {derivationSpec.derivationPath} ({derivationSpec.curve})
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-3 py-2">
                    <dt className="shrink-0 text-zinc-400">Block Header Hash</dt>
                    <dd className="text-right font-mono text-[10px] break-all text-zinc-300">{blockHash}</dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
                <dl className="divide-y divide-white/10 text-xs">
                  <div className="flex items-start justify-between gap-3 py-2">
                    <dt className="shrink-0 text-zinc-400">Block Header Hash</dt>
                    <dd className="text-right font-mono text-[10px] break-all text-zinc-300">{blockHash}</dd>
                  </div>
                </dl>
              </div>
            )}

            {/* Involved Wallet Historical Activity Ledger */}
            <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-white">
                    Wallet Historical Activity Ledger ({txHistoryList.length})
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Click any transaction or address below to inspect its full on-chain record.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => inspectAddress(myWalletAddr)}
                  className="rounded-lg bg-[#28c780]/15 px-2.5 py-1 font-mono text-[10px] font-bold text-[#28c780] hover:bg-[#28c780]/25"
                >
                  View All Address History →
                </button>
              </div>

              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {txHistoryList.slice(0, 25).map((item) => {
                  const isIn = item.type === "receive" || item.type === "buy";
                  const isCurrent = item.hash === effectiveTx.hash || item.id === effectiveTx.id;
                  return (
                    <div
                      key={`${item.id}-${item.hash}`}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs",
                        isCurrent
                          ? "border-[#28c780]/50 bg-[#28c780]/10"
                          : "border-white/8 bg-[#0d1017] hover:border-white/20",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase",
                              isIn ? "bg-[#28c780]/20 text-[#28c780]" : "bg-amber-500/20 text-amber-300",
                            )}
                          >
                            {item.type.toUpperCase()}
                          </span>
                          <button
                            type="button"
                            onClick={() => inspectTx(item)}
                            className="font-mono text-[11px] font-bold text-[#7c8cff] hover:underline"
                          >
                            {shortAddress(item.hash || item.id, 7, 5)}
                          </button>
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
                          {formatLocalTimestamp(item.timestamp)}
                        </p>
                      </div>
                      <div className="text-right font-mono">
                        <p className={cn("font-bold", isIn ? "text-[#28c780]" : "text-white")}>
                          {isIn ? "+" : "-"}
                          {formatAmount(item.amount, 4)} {item.symbol}
                        </p>
                        <p className="text-[10px] text-zinc-400">{formatUsdFull(item.usdValue)}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    void navigate({
                      to: "/wallet/tx/$hash",
                      params: { hash: effectiveTx.hash || effectiveTx.id },
                      search: { chain },
                    });
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#4844f4] font-display text-xs font-semibold text-white shadow-lg transition-colors hover:bg-[#5b57f5]"
                >
                  <span>Open Full {telemetry.brandTitle} Dedicated Blockchain Explorer</span>
                  <ExternalLink className="size-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
