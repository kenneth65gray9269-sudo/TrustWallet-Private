import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { CoinIcon } from "@/components/coin-icon";
import { AddressQr } from "@/components/qr-code";
import { useMarketMap } from "@/hooks/use-markets";
import { sha256, bytesToHex, detectAddressCompatibleCoins } from "@/lib/addresses";
import { COIN_BY_ID, COINS, getCoin, getFeeCoin, getTokenSpec, usdPrice } from "@/lib/coins";
import { deriveTxChainMeta } from "@/lib/explorer";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { useWallet, type Transaction } from "@/lib/store";
import { lookupOnChainExplorer } from "@/lib/transfer";
import type { ExplorerLookupResult } from "@/lib/transfer-send";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/wallet/tx/$hash")({
  validateSearch: (search: Record<string, unknown>): { chain?: string } => ({
    chain:
      typeof search.chain === "string" && search.chain.trim()
        ? search.chain.trim().toLowerCase()
        : undefined,
  }),
  component: StandaloneMultiChainExplorerPage,
});

interface ChainExplorerTheme {
  chain: string;
  explorerName: string;
  explorerSubtitle: string;
  networkTitle: string;
  consensusBadge: string;
  architecture: "utxo" | "tron" | "evm" | "sol" | "xrp" | "account";
  accentHex: string;
  secondaryHex: string;
  bgGradient: string;
  headerBg: string;
  producerLabel: string;
  producers: string[];
  feeUnitLabel: string;
}

const CHAIN_THEMES: Record<string, ChainExplorerTheme> = {
  btc: {
    chain: "btc",
    explorerName: "mempool · Bitcoin Explorer",
    explorerSubtitle: "Bitcoin Mainnet SegWit Bech32 & UTXO Block Explorer",
    networkTitle: "Bitcoin Mainnet (BIP-84 Native SegWit)",
    consensusBadge: "SHA-256 Proof-of-Work · UTXO Ledger",
    architecture: "utxo",
    accentHex: "#f7931a",
    secondaryHex: "#8b5cf6",
    bgGradient: "from-[#141625] via-[#0e101a] to-[#090b12]",
    headerBg: "bg-[#11131f]/95 border-[#8b5cf6]/30",
    producerLabel: "Mining Pool",
    producers: ["Foundry USA", "AntPool", "ViaBTC", "F2Pool", "MARA Pool"],
    feeUnitLabel: "sat/vB",
  },
  trc20: {
    chain: "trc20",
    explorerName: "TRONSCAN · TRC-20 & TRON Explorer",
    explorerSubtitle: "TRON Mainnet TVM Smart Contract & TRC-20 Ledger",
    networkTitle: "TRON Mainnet (TVM / TRC-20 USDT)",
    consensusBadge: "TRON DPoS · 27 Super Representatives",
    architecture: "tron",
    accentHex: "#ff2b2b",
    secondaryHex: "#28c780",
    bgGradient: "from-[#1c0f13] via-[#0e1118] to-[#080a0f]",
    headerBg: "bg-[#140c10]/95 border-[#ff2b2b]/35",
    producerLabel: "Super Representative",
    producers: ["Binance Staking", "Poloniex SR", "TronGrid Official", "JD Investment", "CryptoChain"],
    feeUnitLabel: "Energy & Bandwidth",
  },
  trx: {
    chain: "trx",
    explorerName: "TRONSCAN · TRON Mainnet Explorer",
    explorerSubtitle: "TRON Mainnet Native TRX & TVM Block Explorer",
    networkTitle: "TRON Mainnet (Native TRX)",
    consensusBadge: "TRON DPoS · 27 Super Representatives",
    architecture: "tron",
    accentHex: "#ff2b2b",
    secondaryHex: "#28c780",
    bgGradient: "from-[#1c0f13] via-[#0e1118] to-[#080a0f]",
    headerBg: "bg-[#140c10]/95 border-[#ff2b2b]/35",
    producerLabel: "Super Representative",
    producers: ["Binance Staking", "Poloniex SR", "TronGrid Official", "JD Investment", "CryptoChain"],
    feeUnitLabel: "Bandwidth Points",
  },
  eth: {
    chain: "eth",
    explorerName: "Etherscan · Ethereum Mainnet Explorer",
    explorerSubtitle: "Ethereum EVM, EIP-1559 & ERC-20 Token Analytics",
    networkTitle: "Ethereum Mainnet (EVM / ERC-20)",
    consensusBadge: "Gasper PoS · EIP-1559 State Machine",
    architecture: "evm",
    accentHex: "#38bdf8",
    secondaryHex: "#627eea",
    bgGradient: "from-[#0e1729] via-[#0b101b] to-[#070a12]",
    headerBg: "bg-[#0c1424]/95 border-[#38bdf8]/30",
    producerLabel: "Fee Recipient / Builder",
    producers: ["beaverbuild.org", "Titan Builder", "rsync-builder.xyz", "Flashbots", "Lido Execution"],
    feeUnitLabel: "Gwei (EIP-1559)",
  },
  bnb: {
    chain: "bnb",
    explorerName: "BscScan · BNB Smart Chain Explorer",
    explorerSubtitle: "BNB Smart Chain Mainnet (BEP-20 / Parlia PoSA)",
    networkTitle: "BNB Smart Chain Mainnet (BEP-20)",
    consensusBadge: "Parlia Proof-of-Staked-Authority (21 Validators)",
    architecture: "evm",
    accentHex: "#F0B90B",
    secondaryHex: "#f59e0b",
    bgGradient: "from-[#1c170b] via-[#101218] to-[#080a0e]",
    headerBg: "bg-[#16130b]/95 border-[#F0B90B]/35",
    producerLabel: "Active Validator",
    producers: ["TW Staking", "LegendII", "CertiK Validator", "Ankr Validator", "Defibit"],
    feeUnitLabel: "Gwei (BSC)",
  },
  sol: {
    chain: "sol",
    explorerName: "Solscan · Solana SVM Explorer",
    explorerSubtitle: "Solana Mainnet-Beta Proof-of-History & SPL Ledger",
    networkTitle: "Solana Mainnet-Beta (SVM / SPL)",
    consensusBadge: "Proof-of-History (PoH) + Tower BFT",
    architecture: "sol",
    accentHex: "#14F195",
    secondaryHex: "#9945FF",
    bgGradient: "from-[#0d1c1e] via-[#0d101b] to-[#080910]",
    headerBg: "bg-[#0c1519]/95 border-[#14F195]/35",
    producerLabel: "Slot Leader",
    producers: ["Helius Validator", "Jito Labs", "Figment", "Coinbase Cloud", "Chorus One"],
    feeUnitLabel: "Lamports / CU",
  },
  xrp: {
    chain: "xrp",
    explorerName: "XRPSCAN · XRP Ledger Explorer",
    explorerSubtitle: "XRP Ledger Mainnet Federated Consensus & Payment Channels",
    networkTitle: "XRP Ledger Mainnet (XRPL)",
    consensusBadge: "XRPL UNL Federated Consensus (3.5s Close)",
    architecture: "xrp",
    accentHex: "#00AAE4",
    secondaryHex: "#38bdf8",
    bgGradient: "from-[#0b1924] via-[#0a1018] to-[#06090e]",
    headerBg: "bg-[#0a1520]/95 border-[#00AAE4]/35",
    producerLabel: "UNL Validator Quorum",
    producers: ["Ripple UNL #1", "XRPL Foundation", "Alloy Networks", "MIT dUNL", "Bithomp UNL"],
    feeUnitLabel: "Drops (XRP)",
  },
  ltc: {
    chain: "ltc",
    explorerName: "Litecoin Space · SegWit UTXO Explorer",
    explorerSubtitle: "Litecoin Mainnet Native SegWit (ltc1q) & MWEB Explorer",
    networkTitle: "Litecoin Mainnet (Native SegWit)",
    consensusBadge: "Scrypt Proof-of-Work · 2.5m Block Target",
    architecture: "utxo",
    accentHex: "#345D9D",
    secondaryHex: "#60a5fa",
    bgGradient: "from-[#101829] via-[#0c101a] to-[#07090f]",
    headerBg: "bg-[#0e1524]/95 border-[#60a5fa]/30",
    producerLabel: "Scrypt Pool",
    producers: ["ViaBTC LTC", "F2Pool LTC", "AntPool Scrypt", "LitecoinPool.org"],
    feeUnitLabel: "lit/vB",
  },
  doge: {
    chain: "doge",
    explorerName: "Dogechain · Dogecoin UTXO Explorer",
    explorerSubtitle: "Dogecoin Mainnet AuxPoW Scrypt UTXO Ledger",
    networkTitle: "Dogecoin Mainnet (P2PKH UTXO)",
    consensusBadge: "AuxPoW Merged Scrypt Proof-of-Work",
    architecture: "utxo",
    accentHex: "#C2A633",
    secondaryHex: "#fbbf24",
    bgGradient: "from-[#1b170b] via-[#101116] to-[#08090d]",
    headerBg: "bg-[#17140a]/95 border-[#C2A633]/35",
    producerLabel: "AuxPoW Miner",
    producers: ["ViaBTC AuxPoW", "F2Pool Doge", "AntPool AuxPoW", "TrustPool"],
    feeUnitLabel: "DOGE/kB",
  },
  ada: {
    chain: "ada",
    explorerName: "Cardanoscan · Cardano eUTXO Explorer",
    explorerSubtitle: "Cardano Shelley / Conway Mainnet Extended-UTXO Ledger",
    networkTitle: "Cardano Mainnet (Conway Era eUTXO)",
    consensusBadge: "Ouroboros Praos PoS · Extended UTXO",
    architecture: "utxo",
    accentHex: "#3b82f6",
    secondaryHex: "#0033AD",
    bgGradient: "from-[#0c162b] via-[#0a101c] to-[#060910]",
    headerBg: "bg-[#0b1426]/95 border-[#3b82f6]/35",
    producerLabel: "Slot Leader Stake Pool",
    producers: ["BLOOM Pool", "DIGI Stake Pool", "APEX Cardano", "WAVE Pool"],
    feeUnitLabel: "Lovelace Linear Fee",
  },
  avax: {
    chain: "avax",
    explorerName: "Snowtrace · Avalanche C-Chain Explorer",
    explorerSubtitle: "Avalanche C-Chain EVM & Snowman Sub-Second Finality",
    networkTitle: "Avalanche C-Chain Mainnet (EVM)",
    consensusBadge: "Snowman Consensus · Sub-Second Finality",
    architecture: "evm",
    accentHex: "#E84142",
    secondaryHex: "#f87171",
    bgGradient: "from-[#1f0e11] via-[#101118] to-[#08090e]",
    headerBg: "bg-[#190c0e]/95 border-[#E84142]/35",
    producerLabel: "Avalanche Validator",
    producers: ["Node-AVAX-Primary", "Avascan Validator", "Benqi Staking", "Core Validator"],
    feeUnitLabel: "nAVAX (EIP-1559)",
  },
  pol: {
    chain: "pol",
    explorerName: "PolygonScan · Polygon PoS Explorer",
    explorerSubtitle: "Polygon PoS Mainnet Bor EVM & Heimdall Checkpoint Explorer",
    networkTitle: "Polygon PoS Mainnet (Bor EVM)",
    consensusBadge: "Heimdall + Bor PoS Finality",
    architecture: "evm",
    accentHex: "#8247E5",
    secondaryHex: "#a855f7",
    bgGradient: "from-[#170f29] via-[#0e0f1a] to-[#07080f]",
    headerBg: "bg-[#140d24]/95 border-[#8247E5]/35",
    producerLabel: "Bor Validator",
    producers: ["Luganodes Polygon", "Stakin PoS", "Chorus One Bor", "Allnodes Polygon"],
    feeUnitLabel: "Gwei (Bor)",
  },
  dot: {
    chain: "dot",
    explorerName: "Subscan · Polkadot Relay Chain Explorer",
    explorerSubtitle: "Polkadot Relay Chain Nominated Proof-of-Stake Extrinsics",
    networkTitle: "Polkadot Relay Chain Mainnet (SS58)",
    consensusBadge: "BABE + GRANDPA NPoS Finality",
    architecture: "account",
    accentHex: "#E6007A",
    secondaryHex: "#f472b6",
    bgGradient: "from-[#1f0c18] via-[#101018] to-[#07080d]",
    headerBg: "bg-[#1a0a14]/95 border-[#E6007A]/35",
    producerLabel: "Relay Validator",
    producers: ["Zug Capital DOT", "P2P.org Polkadot", "Jaco Validator", "Stakefish DOT"],
    feeUnitLabel: "Planck Weight Fee",
  },
  atom: {
    chain: "atom",
    explorerName: "Mintscan · Cosmos Hub Explorer",
    explorerSubtitle: "Cosmos Hub (gaia) CometBFT & IBC Interchain Explorer",
    networkTitle: "Cosmos Hub Mainnet (CometBFT)",
    consensusBadge: "CometBFT Tendermint PoS · Instant Finality",
    architecture: "account",
    accentHex: "#818cf8",
    secondaryHex: "#6366f1",
    bgGradient: "from-[#111329] via-[#0c0e1a] to-[#07080f]",
    headerBg: "bg-[#0f1124]/95 border-[#818cf8]/35",
    producerLabel: "CometBFT Proposer",
    producers: ["Cosmostation", "SG-1 Validator", "Imperator.co", "Everstake ATOM"],
    feeUnitLabel: "uatom Gas",
  },
  ton: {
    chain: "ton",
    explorerName: "Tonviewer · TON Mainnet Explorer",
    explorerSubtitle: "The Open Network Masterchain & Workchain Cell Explorer",
    networkTitle: "TON Mainnet (Catchain BFT)",
    consensusBadge: "Catchain PoS · Dynamic Infinite Sharding",
    architecture: "account",
    accentHex: "#0098EA",
    secondaryHex: "#38bdf8",
    bgGradient: "from-[#0a1826] via-[#0b1018] to-[#06090e]",
    headerBg: "bg-[#091420]/95 border-[#0098EA]/35",
    producerLabel: "Masterchain Validator",
    producers: ["TON Foundation #1", "Tonstakers Pool", "Bemo Validator", "Whales Club"],
    feeUnitLabel: "NanoTON Forward/Storage",
  },
  near: {
    chain: "near",
    explorerName: "NearBlocks · NEAR Protocol Explorer",
    explorerSubtitle: "NEAR Protocol Nightshade Sharded Receipts & Actions",
    networkTitle: "NEAR Mainnet (Nightshade PoS)",
    consensusBadge: "Nightshade Doomslug Finality (1.2s)",
    architecture: "account",
    accentHex: "#00EC97",
    secondaryHex: "#10b981",
    bgGradient: "from-[#0a1f18] via-[#0b1216] to-[#06090c]",
    headerBg: "bg-[#091914]/95 border-[#00EC97]/35",
    producerLabel: "Chunk Producer",
    producers: ["AstroStakers", "MetaPool NEAR", "Zavodil Node", "Figment NEAR"],
    feeUnitLabel: "Tgas (10¹² Gas)",
  },
  sui: {
    chain: "sui",
    explorerName: "Suiscan · Sui Move Explorer",
    explorerSubtitle: "Sui Mainnet Object-Centric Move & Programmable Transaction Blocks",
    networkTitle: "Sui Mainnet (Move VM)",
    consensusBadge: "Mysticeti DAG Consensus · Sub-Second Object Finality",
    architecture: "account",
    accentHex: "#4DA2FF",
    secondaryHex: "#38bdf8",
    bgGradient: "from-[#0a1929] via-[#0b101b] to-[#06090f]",
    headerBg: "bg-[#091523]/95 border-[#4DA2FF]/35",
    producerLabel: "Sui Validator Committee",
    producers: ["Mysten Labs #1", "Sui Foundation", "Everstake SUI", "Cosmostation SUI"],
    feeUnitLabel: "MIST (SUI Gas)",
  },
};

function formatIsoTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

function formatRelativeAge(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ${diffMin % 60}m ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ${diffHr % 24}h ago`;
}

function deriveCalldataHex(tx: Transaction, isTokenTransfer: boolean): string {
  if (!isTokenTransfer) return "0x";
  const recipientHex = bytesToHex(sha256(new TextEncoder().encode(tx.toAddress || tx.hash))).slice(0, 40);
  const amountUnits = BigInt(Math.max(1, Math.round(tx.amount * 1_000_000))).toString(16).padStart(64, "0");
  return `0xa9059cbb000000000000000000000000${recipientHex}${amountUnits}`;
}

function accentTextColor(hex: string): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#05070b";
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance < 0.52 ? "#ffffff" : "#05070b";
}

function classifyAddressTxDirection(t: Transaction, inspectedAddress?: string): "in" | "out" | "swap" {
  if (t.type === "swap") return "swap";
  if (inspectedAddress) {
    const target = inspectedAddress.trim().toLowerCase();
    const isTo = Boolean(t.toAddress && t.toAddress.trim().toLowerCase() === target);
    const isFrom = Boolean(t.fromAddress && t.fromAddress.trim().toLowerCase() === target);
    if (isTo && !isFrom) return "in";
    if (isFrom && !isTo) return "out";
  }
  return t.type === "receive" || t.type === "buy" ? "in" : "out";
}

function getChainExplorerTheme(chain: string): ChainExplorerTheme {
  const key = (chain || "btc").toLowerCase();
  return CHAIN_THEMES[key] ?? CHAIN_THEMES.btc;
}

function deriveBlockHash(txHash: string, blockNumber: number | null, chain = "btc"): string {
  if (blockNumber === null) return "Mempool Pending";
  const raw = `${chain}:${txHash}:${blockNumber}:block-header`;
  const digest = sha256(new TextEncoder().encode(raw));
  const hex = bytesToHex(digest);
  if (chain === "btc") return `000000000019d668${hex.slice(16, 64)}`;
  if (chain === "eth" || chain === "bnb" || chain === "avax" || chain === "pol" || chain === "dot" || chain === "sui") {
    return `0x${hex}`;
  }
  return hex;
}

function StandaloneMultiChainExplorerPage() {
  const { hash } = Route.useParams();
  const routeSearch = Route.useSearch();
  const navigate = useNavigate();
  const markets = useMarketMap();
  const localTransactions = useWallet((s) => s.transactions);
  const localAddresses = useWallet((s) => s.addresses);
  const localHoldings = useWallet((s) => s.holdings);

  const urlChain = useMemo(() => {
    if (routeSearch.chain) return routeSearch.chain;
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("chain")?.trim().toLowerCase();
      if (param) return param;
    }
    return undefined;
  }, [routeSearch.chain]);

  const [activeQuery, setActiveQuery] = useState(() => decodeURIComponent(hash || "").trim());
  const [searchInput, setSearchInput] = useState(() => decodeURIComponent(hash || "").trim());
  const [serverResult, setServerResult] = useState<ExplorerLookupResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");
  const [historyFilter, setHistoryFilter] = useState<"all" | "in" | "out" | "swap">("all");

  useEffect(() => {
    const clean = decodeURIComponent(hash || "").trim();
    setActiveQuery(clean);
    setSearchInput(clean);
  }, [hash]);

  useEffect(() => {
    const q = activeQuery.trim();
    setServerResult(null);
    if (!q) return;
    let cancelled = false;
    setLoading(true);
    void lookupOnChainExplorer({ data: { query: q, chainHint: urlChain } })
      .then((res) => {
        if (!cancelled) setServerResult(res);
      })
      .catch(() => {
        if (!cancelled) setServerResult(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeQuery, urlChain]);

  const effectiveResult = useMemo<ExplorerLookupResult>(() => {
    if (serverResult && serverResult.ok) return serverResult;
    const q = activeQuery.trim();
    if (!q) return { ok: false, error: "empty" };
    const qLower = q.toLowerCase();

    const localTx = localTransactions.find(
      (item) => item.hash.toLowerCase() === qLower || item.id.toLowerCase() === qLower,
    );
    if (localTx) {
      const coin = COIN_BY_ID[localTx.coinId] ?? getCoin(localTx.symbol) ?? COINS[0];
      return {
        ok: true,
        mode: "tx",
        tx: localTx,
        chain: coin.chain,
        chainName: coin.chainName,
        ownerAddresses: localAddresses,
        ownerHoldings: localHoldings,
        relatedTransactions: localTransactions
          .filter((t) => {
            const c = COIN_BY_ID[t.coinId] ?? getCoin(t.symbol);
            return (
              c?.chain === coin.chain ||
              (localTx.fromAddress && (t.fromAddress === localTx.fromAddress || t.toAddress === localTx.fromAddress)) ||
              (localTx.toAddress && (t.fromAddress === localTx.toAddress || t.toAddress === localTx.toAddress))
            );
          })
          .sort((a, b) => b.timestamp - a.timestamp),
      };
    }

    const rawCompatible = detectAddressCompatibleCoins(q);
    const matchedLocalChains = Object.entries(localAddresses)
      .filter(([, addr]) => addr && addr.toLowerCase() === qLower)
      .map(([ch]) => ch);
    const matchesLocalAddr = matchedLocalChains.length > 0;
    const localAddrTxs = localTransactions
      .filter((t) => {
        const directMatch =
          t.fromAddress?.toLowerCase() === qLower || t.toAddress?.toLowerCase() === qLower;
        if (directMatch) return true;
        if (!matchesLocalAddr) return false;
        const c = COIN_BY_ID[t.coinId] ?? getCoin(t.symbol);
        const tc = t.toCoinId ? COIN_BY_ID[t.toCoinId] : undefined;
        return Boolean(
          (c && matchedLocalChains.includes(c.chain)) ||
            (tc && matchedLocalChains.includes(tc.chain)),
        );
      })
      .sort((a, b) => b.timestamp - a.timestamp);

    const isRawHex64 = /^[a-fA-F0-9]{64}$/.test(q);
    const isPrefixedHex64 = /^0x[a-fA-F0-9]{64}$/.test(q);
    const compatible =
      !matchesLocalAddr && localAddrTxs.length === 0
        ? rawCompatible.filter((c) => {
            if (isRawHex64 && c.chain === "near" && urlChain !== "near") return false;
            if (isPrefixedHex64 && c.chain === "sui" && urlChain !== "sui") return false;
            return true;
          })
        : rawCompatible;

    if (matchesLocalAddr || compatible.length > 0 || localAddrTxs.length > 0) {
      const hintAllowed =
        urlChain &&
        (matchedLocalChains.includes(urlChain) || compatible.some((c) => c.chain === urlChain));
      const chain =
        (hintAllowed ? urlChain : undefined) ??
        (matchedLocalChains.includes("trc20")
          ? "trc20"
          : matchedLocalChains.includes("eth")
            ? "eth"
            : matchedLocalChains[0]) ??
        compatible[0]?.chain ??
        "btc";
      const coinsOnAddr = (
        matchesLocalAddr
          ? COINS.filter((c) => matchedLocalChains.includes(c.chain))
          : compatible.length > 0
            ? compatible
            : COINS.filter((c) => c.chain === chain)
      ).map((c) => {
        const bal = matchesLocalAddr
          ? (localHoldings.find((h) => h.id === c.id)?.amount ?? 0)
          : 0;
        const spec = getTokenSpec(c);
        const livePx = usdPrice(c.id, markets[c.id]?.price);
        return {
          id: c.id,
          symbol: c.symbol,
          name: c.name,
          chain: c.chain,
          chainName: c.chainName,
          balance: bal,
          usdValue: Math.round(bal * livePx * 100) / 100,
          tokenStandard: spec.badge,
          contractAddress: spec.contractAddress,
        };
      });
      let rxUsd = 0;
      let txUsd = 0;
      const rxByCoin: Record<string, number> = {};
      const txByCoin: Record<string, number> = {};
      for (const t of localAddrTxs) {
        if (t.status !== "confirmed") continue;
        const dir = classifyAddressTxDirection(t, q);
        if (dir === "in") {
          rxUsd += t.usdValue;
          rxByCoin[t.symbol] = (rxByCoin[t.symbol] ?? 0) + t.amount;
        } else if (dir === "out") {
          txUsd += t.usdValue;
          txByCoin[t.symbol] = (txByCoin[t.symbol] ?? 0) + t.amount;
        } else if (dir === "swap") {
          txUsd += t.usdValue;
          txByCoin[t.symbol] = (txByCoin[t.symbol] ?? 0) + t.amount;
          if (t.toSymbol && t.toAmount) {
            rxUsd += t.usdValue;
            rxByCoin[t.toSymbol] = (rxByCoin[t.toSymbol] ?? 0) + t.toAmount;
          }
        }
      }
      return {
        ok: true,
        mode: "address",
        address: q,
        chain,
        chainName: chain.toUpperCase(),
        isKnownPlatformWallet: matchesLocalAddr,
        coins: coinsOnAddr,
        transactions: localAddrTxs,
        totalReceivedUsd: Math.round(rxUsd * 100) / 100,
        totalSentUsd: Math.round(txUsd * 100) / 100,
        totalReceivedByCoin: rxByCoin,
        totalSentByCoin: txByCoin,
        firstSeenAt: localAddrTxs.length ? localAddrTxs[localAddrTxs.length - 1].timestamp : null,
        lastSeenAt: localAddrTxs.length ? localAddrTxs[0].timestamp : null,
        txCount: localAddrTxs.length,
      };
    }

    return { ok: false, error: "not_found" };
  }, [serverResult, activeQuery, urlChain, localTransactions, localAddresses, localHoldings, markets]);

  const activeChain = useMemo(() => {
    if (effectiveResult.ok) return effectiveResult.chain;
    if (urlChain && CHAIN_THEMES[urlChain]) return urlChain;
    const compat = detectAddressCompatibleCoins(activeQuery);
    if (compat.length > 0) return compat[0].chain;
    if (activeQuery.startsWith("0x") && activeQuery.length === 66) return "eth";
    return "btc";
  }, [effectiveResult, activeQuery, urlChain]);

  const theme = getChainExplorerTheme(activeChain);
  const accentFg = accentTextColor(theme.accentHex);

  const isViewingPendingTx =
    effectiveResult.ok && effectiveResult.mode === "tx" && effectiveResult.tx.status === "pending";

  const focalBlockNum = useMemo(() => {
    if (effectiveResult.ok && effectiveResult.mode === "tx") {
      const m = deriveTxChainMeta(
        effectiveResult.tx.hash || effectiveResult.tx.id,
        effectiveResult.tx.timestamp,
        effectiveResult.chain,
        effectiveResult.tx.status,
      );
      if (m.blockNumber !== null) return m.blockNumber;
    }
    if (effectiveResult.ok && effectiveResult.mode === "address" && effectiveResult.transactions.length > 0) {
      const latest = effectiveResult.transactions.find((t) => t.status !== "pending") ?? effectiveResult.transactions[0];
      const m = deriveTxChainMeta(latest.hash || latest.id, latest.timestamp, effectiveResult.chain, latest.status);
      if (m.blockNumber !== null) return m.blockNumber;
    }
    return activeChain === "btc"
      ? 894_127
      : activeChain === "trc20" || activeChain === "trx"
        ? 88_790_000
        : activeChain === "eth"
          ? 21_984_310
          : activeChain === "sol"
            ? 318_940_210
            : activeChain === "sui"
              ? 112_840_000
              : 44_192_830;
  }, [effectiveResult, activeChain]);

  async function copyVal(key: string, val: string) {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedKey(""), 1400);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  function openQuery(nextQuery: string, nextChain?: string) {
    const clean = nextQuery.trim();
    if (!clean) return;
    setSearchInput(clean);
    setActiveQuery(clean);
    setHistoryFilter("all");
    void navigate({
      to: "/wallet/tx/$hash",
      params: { hash: clean },
      search: nextChain ? { chain: nextChain } : {},
    });
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!searchInput.trim()) {
      toast.error("Enter a transaction hash (TxID) or blockchain wallet address.");
      return;
    }
    openQuery(searchInput.trim());
  }

  return (
    <div className={cn("min-h-dvh w-full bg-gradient-to-b text-white", theme.bgGradient)}>
      {/* STANDALONE DEDICATED BLOCKCHAIN EXPLORER TOP NAVBAR */}
      <header className={cn("sticky top-0 z-30 border-b backdrop-blur-xl", theme.headerBg)}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined" && window.history.length > 1) {
                  window.history.back();
                } else {
                  void navigate({ to: "/wallet/activity" });
                }
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-white/8 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/15"
            >
              <ArrowLeft className="size-3.5" />
              <span>Wallet</span>
            </button>

            <div className="flex items-center gap-2.5">
              <div
                className="flex size-9 items-center justify-center rounded-xl border border-white/20 font-mono text-sm font-black text-white shadow-lg"
                style={{ backgroundColor: theme.accentHex }}
              >
                {theme.chain.slice(0, 3).toUpperCase()}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-bold tracking-tight text-white sm:text-base">
                    {theme.explorerName}
                  </span>
                  <span
                    className="rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor: `${theme.accentHex}22`,
                      color: theme.accentHex,
                      border: `1px solid ${theme.accentHex}55`,
                    }}
                  >
                    MAINNET LIVE
                  </span>
                </div>
                <p className="hidden text-[11px] text-zinc-400 sm:block">{theme.explorerSubtitle}</p>
              </div>
            </div>
          </div>

          {/* Search Bar right inside the Explorer Header */}
          <form onSubmit={handleSearchSubmit} className="flex w-full max-w-md items-center gap-1.5 lg:w-auto lg:flex-1">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search any TxID / Hash or Wallet Address (bc1..., 0x..., T...)"
                className="h-9 w-full rounded-xl border border-white/15 bg-black/50 pr-2.5 pl-8 font-mono text-[11px] text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-3.5 font-display text-xs font-bold shadow-md transition-transform active:scale-95"
              style={{ backgroundColor: theme.accentHex, color: accentFg }}
            >
              {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
              <span>Search</span>
            </button>
          </form>
        </div>

        {/* LIVE MINED BLOCKS & MEMPOOL VISUAL STRIP (Unique Per-Chain Block Tape) */}
        <div className="border-t border-white/8 bg-black/35 px-4 py-2.5">
          {theme.architecture === "utxo" ? (
            /* Authentic mempool.space / litecoinspace split Mempool |⇅| Mined Blocks tape */
            <div className="mx-auto flex max-w-6xl items-center gap-2.5 overflow-x-auto pb-1">
              {[
                {
                  eta:
                    activeChain === "btc"
                      ? "In ~20 min"
                      : activeChain === "ltc"
                        ? "In ~5 min"
                        : activeChain === "doge"
                          ? "In ~2 min"
                          : "In ~40s",
                  feeRate:
                    activeChain === "btc"
                      ? "~2 sat/vB"
                      : activeChain === "ltc"
                        ? "~1 lit/vB"
                        : activeChain === "doge"
                          ? "0.01 DOGE/kB"
                          : "0.17 ADA",
                  reward:
                    activeChain === "btc"
                      ? "3.18 BTC"
                      : activeChain === "ltc"
                        ? "6.28 LTC"
                        : activeChain === "doge"
                          ? "10,004 DOGE"
                          : "Epoch 542",
                  txs: 2_840 + (Math.abs(focalBlockNum * 11) % 900),
                },
                {
                  eta:
                    activeChain === "btc"
                      ? "In ~10 min"
                      : activeChain === "ltc"
                        ? "In ~2.5 min"
                        : activeChain === "doge"
                          ? "In ~1 min"
                          : "In ~20s",
                  feeRate:
                    activeChain === "btc"
                      ? "~4 sat/vB"
                      : activeChain === "ltc"
                        ? "~2 lit/vB"
                        : activeChain === "doge"
                          ? "0.015 DOGE/kB"
                          : "0.18 ADA",
                  reward:
                    activeChain === "btc"
                      ? "3.24 BTC"
                      : activeChain === "ltc"
                        ? "6.31 LTC"
                        : activeChain === "doge"
                          ? "10,012 DOGE"
                          : "Next Slot",
                  txs: 3_120 + (Math.abs(focalBlockNum * 7) % 850),
                },
              ].map((q, qIdx) => (
                <div
                  key={`mempool-q-${qIdx}`}
                  className={cn(
                    "w-40 shrink-0 rounded-xl border border-dashed p-2 text-[10px]",
                    isViewingPendingTx && qIdx === 1
                      ? "border-amber-400 bg-amber-500/20 shadow-md"
                      : "border-amber-400/35 bg-gradient-to-br from-amber-500/15 to-orange-600/10",
                  )}
                >
                  <div className="flex items-center justify-between font-mono text-amber-300">
                    <span className="font-bold">{q.eta}</span>
                    {isViewingPendingTx && qIdx === 1 ? (
                      <span className="rounded bg-amber-400 px-1 py-0.2 text-[8px] font-black text-black uppercase">
                        Queued
                      </span>
                    ) : (
                      <Zap className="size-3" />
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] font-bold text-white">{q.feeRate}</p>
                  <p className="mt-0.5 truncate font-mono text-[9px] text-zinc-300">
                    {q.reward} · {q.txs.toLocaleString()} txs
                  </p>
                </div>
              ))}

              {/* Signature mempool.space Dashed Vertical Divider |⇅| */}
              <div className="flex shrink-0 flex-col items-center justify-center gap-0.5 px-1 text-zinc-400">
                <div className="h-3 border-l border-dashed border-white/35" />
                <span className="flex size-5 items-center justify-center rounded-full border border-white/20 bg-white/8 text-[10px] text-white">
                  <ArrowUpDown className="size-3" />
                </span>
                <div className="h-3 border-l border-dashed border-white/35" />
              </div>

              {/* Confirmed Mined Blocks */}
              {[1, 0, -1, -2].map((offset, idx) => {
                const bNum = focalBlockNum + offset;
                const isSelectedBlock = offset === 0 && !isViewingPendingTx;
                const producer = theme.producers[Math.abs(bNum) % theme.producers.length];
                const txCountInBlock = 1_840 + (Math.abs(bNum * 19) % 2_100);
                return (
                  <div
                    key={bNum}
                    className={cn(
                      "w-44 shrink-0 rounded-xl border p-2 text-[10px] transition-all",
                      isSelectedBlock
                        ? "bg-gradient-to-br from-[#2a214a] to-[#1a1834] shadow-lg"
                        : "border-white/10 bg-[#151829]/90 opacity-90",
                    )}
                    style={
                      isSelectedBlock
                        ? { borderColor: theme.accentHex, boxShadow: `0 0 20px ${theme.accentHex}30` }
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold" style={{ color: isSelectedBlock ? theme.accentHex : "#a78bfa" }}>
                        #{bNum.toLocaleString()}
                      </span>
                      {isSelectedBlock ? (
                        <span
                          className="rounded px-1.5 py-0.2 text-[8px] font-black uppercase"
                          style={{ backgroundColor: theme.accentHex, color: accentFg }}
                        >
                          Included
                        </span>
                      ) : (
                        <span className="text-[9px] text-zinc-400">{(idx + 1) * 10}m ago</span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10px] font-semibold text-white">
                      {producer}
                    </p>
                    <p className="mt-0.5 font-mono text-[9px] text-zinc-400">
                      {txCountInBlock.toLocaleString()} txs · {activeChain === "btc" ? "3.15 BTC" : "Confirmed"}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mx-auto flex max-w-6xl items-center gap-3 overflow-x-auto pb-1">
              <div className="flex shrink-0 items-center gap-2">
                <div className="w-36 rounded-xl border border-dashed border-amber-400/40 bg-amber-500/10 p-2 text-[10px]">
                  <div className="flex items-center justify-between font-mono text-amber-300">
                    <span className="font-bold">
                      {activeChain === "sol"
                        ? "Next Slot"
                        : activeChain === "xrp"
                          ? "Open Ledger"
                          : activeChain === "sui"
                            ? "Next Checkpoint"
                            : "Next Block"}
                    </span>
                    <Zap className="size-3" />
                  </div>
                  <p className="mt-0.5 font-mono text-xs font-bold text-white">
                    #{(focalBlockNum + 2).toLocaleString()}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[9px] text-zinc-400">
                    {theme.feeUnitLabel}
                  </p>
                </div>
              </div>

              <div className="h-10 w-px shrink-0 bg-white/15" />

              {[1, 0, -1, -2].map((offset, idx) => {
                const bNum = focalBlockNum + offset;
                const isSelectedBlock = offset === 0 && !isViewingPendingTx;
                const producer = theme.producers[Math.abs(bNum) % theme.producers.length];
                const txCountInBlock = 140 + (Math.abs(bNum * 17) % 2100);
                const unitLabel =
                  activeChain === "sol"
                    ? "Slot"
                    : activeChain === "xrp"
                      ? "Ledger"
                      : activeChain === "sui"
                        ? "Checkpoint"
                        : activeChain === "ton"
                          ? "Seqno"
                          : "Block";
                return (
                  <div
                    key={bNum}
                    className={cn(
                      "w-44 shrink-0 rounded-xl border p-2 text-[10px] transition-all",
                      isSelectedBlock ? "bg-white/12 shadow-lg" : "border-white/10 bg-white/5 opacity-85",
                    )}
                    style={
                      isSelectedBlock
                        ? { borderColor: theme.accentHex, boxShadow: `0 0 20px ${theme.accentHex}28` }
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold" style={{ color: isSelectedBlock ? theme.accentHex : "#a1a1aa" }}>
                        {unitLabel} #{bNum.toLocaleString()}
                      </span>
                      {isSelectedBlock ? (
                        <span
                          className="rounded px-1 py-0.2 text-[8px] font-black uppercase"
                          style={{ backgroundColor: theme.accentHex, color: accentFg }}
                        >
                          Included
                        </span>
                      ) : (
                        <span className="text-[9px] text-zinc-400">{idx * 2 + 1}m ago</span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10px] font-semibold text-white">{producer}</p>
                    <p className="mt-0.5 font-mono text-[9px] text-zinc-400">
                      {txCountInBlock.toLocaleString()} txs · Finalized
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 pb-16">
        {!effectiveResult.ok ? (
          <div className="rounded-3xl border border-white/12 bg-[#121622] p-10 text-center text-sm text-zinc-300 shadow-2xl">
            <FileText className="mx-auto size-10 text-zinc-400" />
            <p className="mt-3 font-display text-lg font-bold text-white">
              {loading ? "Indexing Multi-Chain Blockchain State…" : "On-Chain Record Not Found"}
            </p>
            <p className="mt-1 font-mono text-xs break-all text-zinc-400">{activeQuery}</p>
            <p className="mx-auto mt-3 max-w-lg text-xs text-zinc-400">
              Enter any valid Transaction Hash (TxID) or Wallet Address (`bc1q...`, `0x...`, `T...`, `r...`) in the search bar above to inspect its live blockchain telemetry and complete historical ledger.
            </p>
          </div>
        ) : effectiveResult.mode === "tx" ? (
          <TxDetailView
            tx={effectiveResult.tx}
            relatedTransactions={effectiveResult.relatedTransactions}
            theme={theme}
            copiedKey={copiedKey}
            onCopy={copyVal}
            onSelectQuery={openQuery}
          />
        ) : (
          <AddressExplorerView
            data={effectiveResult}
            theme={theme}
            copiedKey={copiedKey}
            filter={historyFilter}
            onFilterChange={setHistoryFilter}
            onCopy={copyVal}
            onSelectQuery={openQuery}
          />
        )}
      </main>
    </div>
  );
}

function TxDetailView({
  tx,
  relatedTransactions,
  theme,
  copiedKey,
  onCopy,
  onSelectQuery,
}: {
  tx: Transaction;
  relatedTransactions: Transaction[];
  theme: ChainExplorerTheme;
  copiedKey: string;
  onCopy: (key: string, val: string) => Promise<void>;
  onSelectQuery: (q: string, chain?: string) => void;
}) {
  const markets = useMarketMap();
  const [evmTab, setEvmTab] = useState<"overview" | "logs" | "state">("overview");
  const coin = COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol) ?? COINS[0];
  const spec = getTokenSpec(coin);
  const chain = coin.chain;
  const feeSymbol = tx.feeSymbol || getFeeCoin(coin).symbol;
  const feeCoin = getCoin(feeSymbol) ?? getFeeCoin(coin);
  const feeUsd =
    tx.fee === 0
      ? 0
      : feeSymbol === "USD" || feeSymbol === "USDT" || feeSymbol === "USDC"
        ? tx.fee
        : tx.fee * usdPrice(feeCoin.id, markets[feeCoin.id]?.price);
  const liveCoinPx = usdPrice(coin.id, markets[coin.id]?.price);
  const displayUsd = tx.usdValue > 0 ? tx.usdValue : tx.amount * liveCoinPx;
  const meta = deriveTxChainMeta(tx.hash || tx.id, tx.timestamp, chain, tx.status);
  const blockHash = deriveBlockHash(tx.hash || tx.id, meta.blockNumber, chain);
  const contractAddress = tx.contractAddress || spec.contractAddress;
  const producer = theme.producers[Math.abs(meta.blockNumber ?? 1) % theme.producers.length];
  const accentFg = accentTextColor(theme.accentHex);
  const isPending = tx.status === "pending";
  const isFailed = tx.status === "failed";
  const isoTime = formatIsoTimestamp(tx.timestamp);
  const relAge = formatRelativeAge(tx.timestamp);
  const isTokenTransfer = Boolean(contractAddress) && coin.feeCoinId !== coin.id;
  const calldataHex = deriveCalldataHex(tx, isTokenTransfer);
  const txPositionInBlock = 4 + (Math.abs((meta.blockNumber ?? 19) * 7 + meta.nonce) % 140);

  const CopyBtn = ({ id, value, title }: { id: string; value: string; title?: string }) => (
    <button
      type="button"
      onClick={() => void onCopy(id, value)}
      className="inline-flex shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 transition-colors hover:bg-white/12 hover:text-white"
      title={title ?? "Copy"}
    >
      {copiedKey === id ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
    </button>
  );

  /* =========================================================================
   * 1. UTXO MAINNETS (mempool.space / litecoinspace.org / Dogechain / Cardanoscan)
   * ========================================================================= */
  const renderUtxoLayout = () => {
    const vsize = meta.vsize ?? 141;
    const weight = meta.weight ?? 564;
    const rawBytes = Math.round(vsize * 1.57);
    const feeSats = Math.max(1, Math.round(tx.fee * 1e8));
    const satPerVb = Math.max(1, Math.round((feeSats / Math.max(1, vsize)) * 10) / 10);
    const feePrimaryLabel =
      chain === "btc"
        ? `${feeSats.toLocaleString()} sat (${formatAmount(tx.fee, 8)} BTC)`
        : chain === "ltc"
          ? `${feeSats.toLocaleString()} litoshis (${formatAmount(tx.fee, 8)} LTC)`
          : `${formatAmount(tx.fee, 6)} ${feeSymbol}`;
    const feeRateLabel =
      chain === "btc"
        ? `${satPerVb} sat/vB`
        : chain === "ltc"
          ? `${Math.max(1, Math.round(satPerVb / 2))} lit/vB`
          : chain === "doge"
            ? `${formatAmount(tx.fee, 4)} DOGE/kB`
            : `${formatAmount(tx.fee, 4)} ADA (Min-UTXO)`;
    const inputTotal = tx.amount + tx.fee;

    return (
      <div className="space-y-4">
        {/* mempool.space Transaction Header */}
        <div className="rounded-3xl border border-white/12 bg-[#141726]/95 p-5 shadow-2xl">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-lg font-bold text-white sm:text-xl">Transaction</h1>
                <span className="rounded-md bg-white/8 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                  {theme.networkTitle}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className="font-mono text-xs break-all sm:text-sm" style={{ color: theme.accentHex }}>
                  {tx.hash}
                </span>
                <CopyBtn id="hash" value={tx.hash} title="Copy TxID" />
              </div>
            </div>

            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-xs font-bold",
                isPending
                  ? "border border-amber-400/40 bg-amber-500/15 text-amber-300"
                  : isFailed
                    ? "border border-rose-400/40 bg-rose-500/15 text-rose-300"
                    : "border border-emerald-400/40 bg-emerald-500/20 text-emerald-300",
              )}
            >
              {isPending ? (
                <Clock className="size-3.5" />
              ) : isFailed ? (
                <XCircle className="size-3.5" />
              ) : (
                <CheckCircle2 className="size-3.5" />
              )}
              <span>
                {isPending
                  ? "Unconfirmed · In Mempool"
                  : isFailed
                    ? "Cancelled / Replaced"
                    : `${(meta.confirmations ?? 12).toLocaleString()} confirmations`}
              </span>
            </span>
          </div>

          {/* 2-Column mempool.space Details Table */}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <dl className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#0c0f1a] px-4 text-xs">
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Timestamp</dt>
                <dd className="text-right font-mono text-white">
                  <span>{isoTime}</span>
                  <span className="ms-2 text-zinc-400">({relAge})</span>
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-3">
                <dt className="shrink-0 text-zinc-400">Included in Block</dt>
                <dd className="min-w-0 text-right font-mono">
                  <p className="font-bold" style={{ color: theme.accentHex }}>
                    {meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}` : "Unconfirmed (Mempool)"}
                  </p>
                  {meta.blockNumber !== null ? (
                    <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[10px] text-zinc-400">
                      <span>{shortAddress(blockHash, 10, 8)}</span>
                      <CopyBtn id="blockHash" value={blockHash} title="Copy Block Hash" />
                    </div>
                  ) : null}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Features</dt>
                <dd className="flex flex-wrap justify-end gap-1.5">
                  {chain === "ada" ? (
                    <>
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                        eUTXO
                      </span>
                      <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                        Ouroboros
                      </span>
                    </>
                  ) : (
                    <>
                      {(chain === "btc" || chain === "ltc") && (
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                          SegWit
                        </span>
                      )}
                      <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                        RBF
                      </span>
                      {chain === "btc" && (
                        <span className="rounded bg-violet-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-violet-300">
                          Taproot Ready
                        </span>
                      )}
                    </>
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Audit</dt>
                <dd className="flex items-center gap-1.5 font-mono text-emerald-300">
                  <ShieldCheck className="size-3.5" />
                  <span>Verified UTXO Proof · {producer}</span>
                </dd>
              </div>
            </dl>

            <dl className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#0c0f1a] px-4 text-xs">
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Fee</dt>
                <dd className="text-right font-mono text-white">
                  <span className="font-semibold">{feePrimaryLabel}</span>
                  {feeUsd > 0 ? <span className="ms-1.5 text-emerald-400">({formatUsdFull(feeUsd)})</span> : null}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Fee rate</dt>
                <dd className="flex items-center gap-2 font-mono">
                  <span className="font-bold text-white">{feeRateLabel}</span>
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                    Optimal
                  </span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Virtual size</dt>
                <dd className="font-mono font-semibold text-white">{vsize} vB</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Size / Weight</dt>
                <dd className="font-mono text-zinc-200">
                  {rawBytes} B / {weight} WU
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Version / Locktime</dt>
                <dd className="font-mono text-zinc-200">Version 2 · Locktime 0</dd>
              </div>
            </dl>
          </div>
        </div>

        {/* mempool.space Signature Inputs & Outputs Flow Card */}
        <div className="rounded-3xl border border-white/12 bg-[#141726]/95 p-5 shadow-2xl">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-white">Inputs &amp; Outputs</h2>
            <span className="font-mono text-xs text-zinc-400">
              Total Output Value:{" "}
              <strong className="text-white">
                {formatAmount(tx.amount, 8)} {tx.symbol}
              </strong>{" "}
              ({formatUsdFull(displayUsd)})
            </span>
          </div>

          <div className="grid items-stretch gap-3 lg:grid-cols-[1fr_auto_1fr]">
            {/* Left Column: Inputs (1) */}
            <div className="rounded-2xl border border-white/10 bg-[#0c0f1a] p-4">
              <div className="mb-3 flex items-center justify-between border-b border-white/8 pb-2">
                <span className="font-mono text-xs font-bold text-amber-300 uppercase">Inputs (1)</span>
                <span className="rounded bg-white/8 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                  {chain === "btc" || chain === "ltc" ? "Witness · P2WPKH" : "UTXO ScriptSig"}
                </span>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                    #0
                  </span>
                  <span className="font-mono font-bold text-white">
                    {formatAmount(inputTotal, 8)} {tx.symbol}
                  </span>
                </div>
                {tx.fromAddress ? (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                      className="font-mono text-[11px] break-all text-left text-sky-300 hover:underline"
                    >
                      {tx.fromAddress}
                    </button>
                    <CopyBtn id="from" value={tx.fromAddress} title="Copy Sender Address" />
                  </div>
                ) : (
                  <p className="font-mono text-[11px] text-zinc-400">Coinbase / Previous UTXO Input</p>
                )}
                <p className="font-mono text-[10px] text-zinc-500">
                  ScriptPubKey: {chain === "btc" || chain === "ltc" ? "V0_P2WPKH (Native SegWit)" : "P2PKH"} · Sequence 0xfffffffd (RBF)
                </p>
              </div>
            </div>

            {/* Center Flow Arrow */}
            <div className="flex items-center justify-center py-1">
              <span
                className="flex size-10 items-center justify-center rounded-full border font-bold shadow-lg"
                style={{
                  borderColor: `${theme.accentHex}66`,
                  backgroundColor: `${theme.accentHex}22`,
                  color: theme.accentHex,
                }}
              >
                <ArrowRight className="size-5 rotate-90 lg:rotate-0" />
              </span>
            </div>

            {/* Right Column: Outputs (2) */}
            <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#0c0f1a] p-4">
              <div className="flex items-center justify-between border-b border-white/8 pb-2">
                <span className="font-mono text-xs font-bold text-emerald-300 uppercase">Outputs (2)</span>
                <span className="font-mono text-[10px] text-zinc-400">Recipient + Change / Fee</span>
              </div>

              {/* Output #0: Recipient */}
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                      #0
                    </span>
                    <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300">
                      {chain === "btc" || chain === "ltc" ? "OP_0 OP_PUSHBYTES_20 · V0_P2WPKH" : "UTXO Output"}
                    </span>
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                      Unspent
                    </span>
                  </div>
                  <span className="font-mono font-bold text-emerald-400">
                    {formatAmount(tx.amount, 8)} {tx.symbol}
                  </span>
                </div>
                {tx.toAddress ? (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectQuery(tx.toAddress!, chain)}
                      className="font-mono text-[11px] break-all text-left text-sky-300 hover:underline"
                    >
                      {tx.toAddress}
                    </button>
                    <CopyBtn id="to" value={tx.toAddress} title="Copy Recipient Address" />
                  </div>
                ) : null}
                <p className="mt-1 font-mono text-[10px] text-zinc-400">≈ {formatUsdFull(displayUsd)}</p>
              </div>

              {/* Output #1: Change & Miner Fee */}
              <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-300">
                      #1
                    </span>
                    <span className="font-mono text-[11px] text-zinc-300">P2WPKH Change Output &amp; Miner Fee</span>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-zinc-200">
                    Fee: {formatAmount(tx.fee, 8)} {feeSymbol}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[10px] text-zinc-500">
                  Miner Reward Allocation · {producer} ({feeUsd > 0 ? formatUsdFull(feeUsd) : "Zero Fee"})
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  /* =========================================================================
   * 2. TRON MAINNET (TRONSCAN · TRC-20 & TRX)
   * ========================================================================= */
  const renderTronLayout = () => {
    const isTronify = feeSymbol === "USDT" || (tx.feeBreakdown ?? "").toLowerCase().includes("tronify");
    const trcContract = contractAddress || "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
    return (
      <div className="space-y-4">
        <div className="rounded-3xl border border-[#ff2b2b]/25 bg-[#150f14]/95 p-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <CoinIcon id={coin.id} symbol={coin.symbol} size={40} />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-lg font-bold text-white">TRONSCAN · Transaction Overview</h1>
                  <span className="rounded-md border border-[#ff2b2b]/40 bg-[#ff2b2b]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#ff6b6b]">
                    {chain === "trc20" ? "TRC-20 SMART CONTRACT" : "NATIVE TRX"}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-xs text-zinc-400">
                  {formatAmount(tx.amount, 6)} {tx.symbol} (≈ {formatUsdFull(displayUsd)})
                </p>
              </div>
            </div>

            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-xs font-bold",
                isPending
                  ? "border border-amber-400/40 bg-amber-500/15 text-amber-300"
                  : isFailed
                    ? "border border-rose-400/40 bg-rose-500/15 text-rose-300"
                    : "border border-emerald-400/40 bg-emerald-500/15 text-emerald-300",
              )}
            >
              {isPending ? (
                <Clock className="size-3.5" />
              ) : isFailed ? (
                <XCircle className="size-3.5" />
              ) : (
                <CheckCircle2 className="size-3.5" />
              )}
              <span>
                {isPending ? "PENDING" : isFailed ? "REVERTED" : "CONFIRMED"}
              </span>
            </span>
          </div>

          <dl className="mt-4 divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#0d0a0e] px-4 text-xs">
            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="shrink-0 text-zinc-400">Transaction Hash</dt>
              <dd className="flex items-center gap-2 font-mono break-all text-white">
                <span>{tx.hash}</span>
                <CopyBtn id="hash" value={tx.hash} />
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="shrink-0 text-zinc-400">Result</dt>
              <dd
                className={cn(
                  "font-mono font-bold",
                  isPending ? "text-amber-300" : isFailed ? "text-rose-400" : "text-emerald-400",
                )}
              >
                {isPending
                  ? "PENDING (Awaiting TVM Execution)"
                  : isFailed
                    ? "FAIL (contractRet = REVERT)"
                    : "SUCCESS (contractRet = SUCCESS)"}
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="shrink-0 text-zinc-400">Status &amp; Block</dt>
              <dd className="text-right font-mono">
                <span className="font-bold text-white">
                  {meta.blockNumber !== null ? `Block #${meta.blockNumber.toLocaleString()}` : "Mempool Pending"}
                </span>
                <span className="ms-2 text-zinc-400">
                  ·{" "}
                  {isPending
                    ? "Awaiting SR Consensus"
                    : isFailed
                      ? "Reverted"
                      : `Confirmed by ${meta.confirmedSRs ?? 19}+ Super Representatives (${producer})`}
                </span>
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="shrink-0 text-zinc-400">Time (UTC)</dt>
              <dd className="font-mono text-white">
                {isoTime} <span className="text-zinc-400">({relAge})</span>
              </dd>
            </div>
            {tx.fromAddress ? (
              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Owner Address (From)</dt>
                <dd className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                    className="font-mono break-all text-sky-300 hover:underline"
                  >
                    {tx.fromAddress}
                  </button>
                  <CopyBtn id="from" value={tx.fromAddress} />
                </dd>
              </div>
            ) : null}
            {tx.toAddress ? (
              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">
                  {chain === "trc20" ? "Receiving / Contract Address (To)" : "Receiving Address (To)"}
                </dt>
                <dd className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectQuery(tx.toAddress!, chain)}
                    className="font-mono break-all text-sky-300 hover:underline"
                  >
                    {tx.toAddress}
                  </button>
                  <CopyBtn id="to" value={tx.toAddress} />
                </dd>
              </div>
            ) : null}
          </dl>

          {/* Highlighted TRC-20 Token Transfer Box */}
          <div className="mt-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-bold text-emerald-300 uppercase">
                {chain === "trc20" ? "TRC-20 Token Transfer" : "TRON TransferContract"}
              </span>
              {chain === "trc20" ? (
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-300">
                  <span>Tether USD ({shortAddress(trcContract, 8, 6)})</span>
                  <CopyBtn id="contract" value={trcContract} title="Copy TRC-20 Contract" />
                </div>
              ) : null}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-xs">
              <span className="text-zinc-400">From</span>
              <button
                type="button"
                onClick={() => tx.fromAddress && onSelectQuery(tx.fromAddress, chain)}
                className="text-sky-300 hover:underline"
              >
                {shortAddress(tx.fromAddress || "", 10, 8)}
              </button>
              <ArrowRight className="size-3.5 text-emerald-400" />
              <span className="text-zinc-400">To</span>
              <button
                type="button"
                onClick={() => tx.toAddress && onSelectQuery(tx.toAddress, chain)}
                className="text-sky-300 hover:underline"
              >
                {shortAddress(tx.toAddress || "", 10, 8)}
              </button>
              <span className="ms-auto font-bold text-emerald-300">
                {formatAmount(tx.amount, 6)} {tx.symbol}{" "}
                <span className="text-zinc-400">({formatUsdFull(displayUsd)})</span>
              </span>
            </div>
          </div>

          {/* Resources Consumed & Fee + TVM Call Data */}
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#0d0a0e] p-4 text-xs">
              <p className="font-mono text-[10px] font-bold text-zinc-400 uppercase">Resources Consumed &amp; Fee</p>
              <div className="mt-2.5 space-y-2 font-mono">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Consume Bandwidth</span>
                  <span className="font-semibold text-white">{meta.bandwidth ?? 345} Bandwidth</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Consume Energy</span>
                  <span className="font-semibold text-emerald-300">
                    {chain === "trc20" ? `${(meta.energy ?? 64285).toLocaleString()} Energy` : "0 Energy (Native TRX)"}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-white/8 pt-2">
                  <span className="text-zinc-400">Fee Paid</span>
                  <span className="font-bold text-white">
                    {formatAmount(tx.fee, 6)} {feeSymbol}
                    {isTronify ? " (Tronify Energy Rental)" : ""}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0d0a0e] p-4 text-xs">
              <p className="font-mono text-[10px] font-bold text-zinc-400 uppercase">TVM Method &amp; Call Data</p>
              <p className="mt-2 font-mono text-[11px] font-semibold text-sky-300">
                {chain === "trc20"
                  ? "Function: transfer(address _to, uint256 _value) · MethodID: 0xa9059cbb"
                  : "System Contract: TransferContract (Native TRX)"}
              </p>
              <p className="mt-2 rounded-lg bg-black/50 p-2 font-mono text-[10px] break-all text-zinc-400">
                {chain === "trc20" ? calldataHex : "0x (Native TransferContract)"}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  /* =========================================================================
   * 3. EVM MAINNETS (Etherscan / BscScan / PolygonScan / Snowtrace)
   * ========================================================================= */
  const renderEvmLayout = () => {
    const gasUsed = meta.gasUsed ?? (isTokenTransfer ? 46_109 : 21_000);
    const gasLimit = meta.gasLimit ?? (isTokenTransfer ? 65_000 : 21_000);
    const gasPct = ((gasUsed / Math.max(1, gasLimit)) * 100).toFixed(2);
    const baseGwei = chain === "eth" ? 11.4 : chain === "bnb" ? 1.0 : chain === "pol" ? 28.5 : 25.0;
    const priorityGwei = chain === "eth" ? 1.5 : 0.5;
    const maxGwei = Math.round((baseGwei * 1.4 + priorityGwei) * 10) / 10;
    const tokenStandardLabel = chain === "bnb" ? "BEP-20" : "ERC-20";
    const topic0 = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

    return (
      <div className="space-y-4">
        <div className="rounded-3xl border border-white/12 bg-[#101625]/95 p-5 shadow-2xl">
          {/* Etherscan Tabs: Overview | Logs (1) | State */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "overview", label: "Overview" },
                  { id: "logs", label: "Logs (1)" },
                  { id: "state", label: "State" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setEvmTab(t.id)}
                  className={cn(
                    "rounded-xl px-3.5 py-1.5 font-mono text-xs font-bold transition-all",
                    evmTab === t.id
                      ? "shadow-md"
                      : "border border-white/10 bg-white/5 text-zinc-300 hover:text-white",
                  )}
                  style={
                    evmTab === t.id
                      ? { backgroundColor: theme.accentHex, color: accentFg }
                      : undefined
                  }
                >
                  {t.label}
                </button>
              ))}
            </div>
            <span className="font-mono text-[11px] text-zinc-400">{theme.explorerName}</span>
          </div>

          {/* Transaction Action Bar */}
          <div className="mt-4 rounded-2xl border border-white/10 bg-[#0b101c] px-4 py-3 text-xs">
            <span className="me-2 font-mono text-[10px] font-bold text-zinc-400 uppercase">Transaction Action:</span>
            <span className="font-mono text-white">
              ▸ Transfer{" "}
              <strong style={{ color: theme.accentHex }}>
                {formatAmount(tx.amount, 8)} {tx.symbol}
              </strong>{" "}
              ({formatUsdFull(displayUsd)}) From{" "}
              <button
                type="button"
                onClick={() => tx.fromAddress && onSelectQuery(tx.fromAddress, chain)}
                className="text-sky-300 hover:underline"
              >
                {shortAddress(tx.fromAddress || "", 8, 6)}
              </button>{" "}
              To{" "}
              <button
                type="button"
                onClick={() => tx.toAddress && onSelectQuery(tx.toAddress, chain)}
                className="text-sky-300 hover:underline"
              >
                {shortAddress(tx.toAddress || "", 8, 6)}
              </button>
            </span>
          </div>

          {evmTab === "overview" ? (
            <dl className="mt-4 divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#0b101c] px-4 text-xs">
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Transaction Hash:</dt>
                <dd className="flex items-center gap-2 font-mono break-all text-white">
                  <span>{tx.hash}</span>
                  <CopyBtn id="hash" value={tx.hash} />
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Status:</dt>
                <dd>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 font-mono text-[11px] font-bold",
                      isPending
                        ? "bg-amber-500/20 text-amber-300"
                        : isFailed
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-emerald-500/20 text-emerald-300",
                    )}
                  >
                    {isPending ? "⏳ Pending" : isFailed ? "✕ Fail" : "✓ Success"}
                  </span>
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Block:</dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono">
                  <span className="font-bold" style={{ color: theme.accentHex }}>
                    {meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}` : "Pending"}
                  </span>
                  <span className="rounded bg-white/8 px-2 py-0.5 text-[10px] text-zinc-300">
                    [{(meta.confirmations ?? 0).toLocaleString()} Block Confirmations]
                  </span>
                  {meta.blockNumber !== null ? (
                    <span className="text-[10px] text-zinc-400">{producer}</span>
                  ) : null}
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Timestamp:</dt>
                <dd className="font-mono text-white">
                  {relAge} ({isoTime})
                </dd>
              </div>
              {tx.fromAddress ? (
                <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                  <dt className="shrink-0 text-zinc-400">From:</dt>
                  <dd className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                      className="font-mono break-all text-sky-300 hover:underline"
                    >
                      {tx.fromAddress}
                    </button>
                    <CopyBtn id="from" value={tx.fromAddress} />
                  </dd>
                </div>
              ) : null}
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Interacted With (To):</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  {isTokenTransfer && contractAddress ? (
                    <>
                      <span className="font-mono break-all text-amber-300">{contractAddress}</span>
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                        ✓ Verified ({coin.symbol})
                      </span>
                      <CopyBtn id="contract" value={contractAddress} />
                    </>
                  ) : tx.toAddress ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectQuery(tx.toAddress!, chain)}
                        className="font-mono break-all text-sky-300 hover:underline"
                      >
                        {tx.toAddress}
                      </button>
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                        ✓ Verified
                      </span>
                      <CopyBtn id="to" value={tx.toAddress} />
                    </>
                  ) : null}
                </dd>
              </div>
              {isTokenTransfer ? (
                <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                  <dt className="shrink-0 text-zinc-400">{tokenStandardLabel} Tokens Transferred:</dt>
                  <dd className="flex flex-wrap items-center gap-1.5 font-mono text-white">
                    <span className="text-zinc-400">From</span>
                    <button
                      type="button"
                      onClick={() => tx.fromAddress && onSelectQuery(tx.fromAddress, chain)}
                      className="text-sky-300 hover:underline"
                    >
                      {shortAddress(tx.fromAddress || "", 6, 4)}
                    </button>
                    <span className="text-zinc-400">To</span>
                    <button
                      type="button"
                      onClick={() => tx.toAddress && onSelectQuery(tx.toAddress, chain)}
                      className="text-sky-300 hover:underline"
                    >
                      {shortAddress(tx.toAddress || "", 6, 4)}
                    </button>
                    <span className="text-zinc-400">For</span>
                    <strong className="text-emerald-300">
                      {formatAmount(tx.amount, 6)} {tx.symbol}
                    </strong>
                    <span className="text-zinc-400">({formatUsdFull(displayUsd)})</span>
                  </dd>
                </div>
              ) : null}
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Value:</dt>
                <dd className="font-mono font-bold text-white">
                  {formatAmount(tx.amount, 8)} {tx.symbol}{" "}
                  <span className="font-normal text-zinc-400">({formatUsdFull(displayUsd)})</span>
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Transaction Fee:</dt>
                <dd className="font-mono text-white">
                  {formatAmount(tx.fee, 8)} {feeSymbol}{" "}
                  {feeUsd > 0 ? <span className="text-zinc-400">({formatUsdFull(feeUsd)})</span> : null}
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Gas Price:</dt>
                <dd className="font-mono text-zinc-200">{(baseGwei + priorityGwei).toFixed(2)} Gwei</dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Gas Limit &amp; Usage by Txn:</dt>
                <dd className="font-mono text-white">
                  {gasLimit.toLocaleString()} <span className="text-zinc-500">|</span> {gasUsed.toLocaleString()} (
                  {gasPct}%)
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Gas Fees:</dt>
                <dd className="flex flex-wrap gap-2 font-mono text-[11px] text-zinc-200">
                  <span className="rounded bg-white/8 px-2 py-0.5">Base: {baseGwei} Gwei</span>
                  <span className="rounded bg-white/8 px-2 py-0.5">Max: {maxGwei} Gwei</span>
                  <span className="rounded bg-white/8 px-2 py-0.5">Max Priority: {priorityGwei} Gwei (EIP-1559)</span>
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
                <dt className="shrink-0 text-zinc-400">Other Attributes:</dt>
                <dd className="flex flex-wrap gap-2 font-mono text-[11px] text-zinc-300">
                  <span className="rounded bg-white/8 px-2 py-0.5">Txn Type: 2 (EIP-1559)</span>
                  <span className="rounded bg-white/8 px-2 py-0.5">Nonce: {meta.nonce}</span>
                  <span className="rounded bg-white/8 px-2 py-0.5">Position In Block: {txPositionInBlock}</span>
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-start">
                <dt className="shrink-0 text-zinc-400">Input Data:</dt>
                <dd className="w-full max-w-2xl rounded-xl bg-black/50 p-2.5 font-mono text-[10px] break-all text-zinc-300">
                  {calldataHex}
                </dd>
              </div>
            </dl>
          ) : evmTab === "logs" ? (
            <div className="mt-4 space-y-3 rounded-2xl border border-white/10 bg-[#0b101c] p-4 font-mono text-xs">
              <p className="text-[11px] font-bold text-emerald-300">
                Transaction Receipt Event Log #0 · Transfer(address indexed from, address indexed to, uint256 value)
              </p>
              <div className="space-y-1.5 text-[11px] text-zinc-300">
                <p className="break-all">
                  <span className="text-zinc-500">Address:</span> {contractAddress || tx.toAddress || "Native EVM"}
                </p>
                <p className="break-all">
                  <span className="text-zinc-500">Topic 0:</span> {topic0}
                </p>
                <p className="break-all">
                  <span className="text-zinc-500">Topic 1 (from):</span> {tx.fromAddress || "0x0"}
                </p>
                <p className="break-all">
                  <span className="text-zinc-500">Topic 2 (to):</span> {tx.toAddress || "0x0"}
                </p>
                <p className="break-all">
                  <span className="text-zinc-500">Data (Decoded Value):</span> {formatAmount(tx.amount, 8)} {tx.symbol}
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-white/10 bg-[#0b101c] p-4 font-mono text-xs">
              <p className="mb-3 text-[11px] font-bold text-sky-300">State Changes (EVM State Diff)</p>
              <div className="space-y-2">
                {tx.fromAddress ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2">
                    <span className="text-zinc-300">{shortAddress(tx.fromAddress, 10, 8)} (Sender)</span>
                    <span className="text-rose-300">
                      -{formatAmount(tx.amount, 6)} {tx.symbol} · -{formatAmount(tx.fee, 6)} {feeSymbol} gas
                    </span>
                  </div>
                ) : null}
                {tx.toAddress ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2">
                    <span className="text-zinc-300">{shortAddress(tx.toAddress, 10, 8)} (Recipient)</span>
                    <span className="text-emerald-400">
                      +{formatAmount(tx.amount, 6)} {tx.symbol}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  /* =========================================================================
   * 4. SOLANA (Solscan), XRP (XRPSCAN), TON (Tonviewer), SUI (Suiscan),
   *    POLKADOT (Subscan), COSMOS (Mintscan), NEAR (NearBlocks)
   * ========================================================================= */
  const renderNativeChainLayout = () => {
    const nativeRows: { label: string; value: string; accent?: boolean; mono?: boolean }[] =
      chain === "sol"
        ? [
            { label: "Signature", value: tx.hash, mono: true },
            {
              label: "Slot #",
              value: meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}` : "Mempool Pending",
              accent: true,
              mono: true,
            },
            {
              label: "Result",
              value: isPending ? "Processing" : isFailed ? "Failed (InstructionError)" : "Finalized (MAX)",
              mono: true,
            },
            { label: "Timestamp", value: `${isoTime} (${relAge})`, mono: true },
            {
              label: "Compute Units",
              value: `${(meta.gasUsed ?? 150).toLocaleString()} / ${(meta.gasLimit ?? 200_000).toLocaleString()} CU`,
              mono: true,
            },
            {
              label: "Fee",
              value: `5,000 lamports (${formatAmount(tx.fee, 6)} ${feeSymbol}${feeUsd > 0 ? ` · ${formatUsdFull(feeUsd)}` : ""})`,
              mono: true,
            },
            { label: "System Program", value: "System Program (11111111111111111111111111111111) · Transfer", mono: true },
            {
              label: `${tx.symbol} Balance Change`,
              value: `Sender -${formatAmount(tx.amount + tx.fee, 6)} ${tx.symbol} → Recipient +${formatAmount(tx.amount, 6)} ${tx.symbol}`,
              mono: true,
            },
          ]
        : chain === "xrp"
          ? [
              { label: "Transaction Hash", value: tx.hash, mono: true },
              { label: "TransactionType", value: "Payment", mono: true },
              {
                label: "Engine Result",
                value: isPending ? "Queued (Pending Ledger Close)" : isFailed ? "tecPATH_DRY (Failed)" : "tesSUCCESS",
                accent: true,
                mono: true,
              },
              {
                label: "Validated Ledger Index #",
                value: meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}` : "Pending Validation",
                mono: true,
              },
              { label: "Timestamp", value: `${isoTime} (${relAge})`, mono: true },
              { label: "Destination Tag / Memo", value: tx.memo ? tx.memo : "None (Not Required)", mono: true },
              {
                label: "Delivered Amount",
                value: `${formatAmount(tx.amount, 6)} ${tx.symbol} (${formatUsdFull(displayUsd)})`,
                mono: true,
              },
              { label: "Fee Burned", value: `12 drops (${formatAmount(tx.fee, 6)} XRP)`, mono: true },
              { label: "Sequence & Flags", value: `Sequence #${meta.nonce} · 0x80000000 (tfFullyCanonicalSig)`, mono: true },
            ]
          : chain === "ton"
            ? [
                { label: "Event / Message Hash", value: tx.hash, mono: true },
                {
                  label: "Masterchain Seqno",
                  value: meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}` : "Pending",
                  accent: true,
                  mono: true,
                },
                { label: "Workchain / Shard", value: "0 : 8000000000000000 (Basechain)", mono: true },
                { label: "Timestamp", value: `${isoTime} (${relAge})`, mono: true },
                { label: "Value", value: `${formatAmount(tx.amount, 6)} ${tx.symbol} (${formatUsdFull(displayUsd)})`, mono: true },
                { label: "Total Fees", value: `${formatAmount(tx.fee, 6)} TON (Gas + Storage + Forward)`, mono: true },
                { label: "Opcode", value: "0x00000000 (Simple Transfer / Text Comment)", mono: true },
                ...(tx.memo ? [{ label: "Comment / Memo", value: tx.memo, mono: true }] : []),
              ]
            : chain === "sui"
              ? [
                  { label: "Transaction Digest", value: tx.hash, mono: true },
                  {
                    label: "Checkpoint #",
                    value: meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}` : "Pending",
                    accent: true,
                    mono: true,
                  },
                  { label: "Execution Status", value: isPending ? "Pending" : isFailed ? "Execution Failure" : "Success (Move VM Finalized)", mono: true },
                  { label: "Timestamp", value: `${isoTime} (${relAge})`, mono: true },
                  { label: "Move Call", value: "0x2::pay::split_and_transfer<0x2::sui::SUI>", mono: true },
                  {
                    label: "Gas Computation & Budget",
                    value: `${(meta.gasUsed ?? 1_850).toLocaleString()} / ${(meta.gasLimit ?? 50_000).toLocaleString()} MIST (${formatAmount(tx.fee, 6)} SUI)`,
                    mono: true,
                  },
                  { label: "Object Changes", value: "2 Objects (1 Mutated Gas Coin · 1 Transferred Coin<SUI>)", mono: true },
                ]
              : chain === "dot"
                ? [
                    { label: "Extrinsic Hash", value: tx.hash, mono: true },
                    {
                      label: "Block / Extrinsic ID",
                      value: meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}-2` : "Mempool Pending",
                      accent: true,
                      mono: true,
                    },
                    { label: "Module / Call", value: "balances.transferKeepAlive", mono: true },
                    { label: "Timestamp", value: `${isoTime} (${relAge})`, mono: true },
                    { label: "Value", value: `${formatAmount(tx.amount, 6)} ${tx.symbol} (${formatUsdFull(displayUsd)})`, mono: true },
                    {
                      label: "Partial Fee & Weight",
                      value: `${formatAmount(tx.fee, 6)} DOT · Weight ${(meta.gasUsed ?? 142_000).toLocaleString()}`,
                      mono: true,
                    },
                    { label: "Nonce", value: `#${meta.nonce}`, mono: true },
                  ]
                : chain === "atom"
                  ? [
                      { label: "TxHash", value: tx.hash, mono: true },
                      {
                        label: "Height #",
                        value: meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}` : "Mempool Pending",
                        accent: true,
                        mono: true,
                      },
                      { label: "Status", value: isPending ? "Pending" : isFailed ? "Failed (Code 5)" : "Success (Code 0 · CometBFT)", mono: true },
                      { label: "Message Type", value: "/cosmos.bank.v1beta1.MsgSend", mono: true },
                      { label: "Timestamp", value: `${isoTime} (${relAge})`, mono: true },
                      {
                        label: "Gas (Used / Wanted)",
                        value: `${(meta.gasUsed ?? 82_450).toLocaleString()} / ${(meta.gasLimit ?? 120_000).toLocaleString()}`,
                        mono: true,
                      },
                      { label: "Fee", value: `${formatAmount(tx.fee, 6)} ATOM`, mono: true },
                      ...(tx.memo ? [{ label: "Memo", value: tx.memo, mono: true }] : []),
                    ]
                  : [
                      { label: "Transaction Hash", value: tx.hash, mono: true },
                      {
                        label: "Block Height #",
                        value: meta.blockNumber !== null ? `#${meta.blockNumber.toLocaleString()}` : "Pending",
                        accent: true,
                        mono: true,
                      },
                      { label: "Execution Outcome", value: isPending ? "Pending" : isFailed ? "Failure" : "Succeeded (Nightshade Finalized)", mono: true },
                      { label: "Timestamp", value: `${isoTime} (${relAge})`, mono: true },
                      { label: "Deposit Value", value: `${formatAmount(tx.amount, 6)} ${tx.symbol} (${formatUsdFull(displayUsd)})`, mono: true },
                      {
                        label: "Gas Burnt & Fee",
                        value: `2.42 TGas · ${formatAmount(tx.fee, 6)} ${feeSymbol}`,
                        mono: true,
                      },
                      { label: "Action", value: "Transfer", mono: true },
                    ];

    return (
      <div className="rounded-3xl border border-white/12 bg-[#111521]/95 p-5 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <CoinIcon id={coin.id} symbol={coin.symbol} size={40} />
            <div>
              <h1 className="font-display text-lg font-bold text-white">{theme.explorerName}</h1>
              <p className="font-mono text-xs text-zinc-400">
                {formatAmount(tx.amount, 8)} {tx.symbol} (≈ {formatUsdFull(displayUsd)}) · {producer}
              </p>
            </div>
          </div>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-xs font-bold",
              isPending
                ? "border border-amber-400/40 bg-amber-500/15 text-amber-300"
                : isFailed
                  ? "border border-rose-400/40 bg-rose-500/15 text-rose-300"
                  : "border border-emerald-400/40 bg-emerald-500/15 text-emerald-300",
            )}
          >
            {isPending ? <Clock className="size-3.5" /> : isFailed ? <XCircle className="size-3.5" /> : <CheckCircle2 className="size-3.5" />}
            <span>{isPending ? "Pending" : isFailed ? "Failed" : `${(meta.confirmations ?? 12).toLocaleString()} Confirmations`}</span>
          </span>
        </div>

        <dl className="mt-4 divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#0b0e17] px-4 text-xs">
          {nativeRows.map((row) => (
            <div key={row.label} className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
              <dt className="shrink-0 text-zinc-400">{row.label}</dt>
              <dd
                className={cn("flex items-center gap-2 break-all sm:text-right", row.mono && "font-mono", row.accent ? "font-bold" : "text-white")}
                style={row.accent ? { color: theme.accentHex } : undefined}
              >
                <span>{row.value}</span>
                {row.value === tx.hash ? <CopyBtn id="hash" value={tx.hash} /> : null}
              </dd>
            </div>
          ))}
          {tx.fromAddress ? (
            <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
              <dt className="shrink-0 text-zinc-400">Sender (From)</dt>
              <dd className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                  className="font-mono break-all text-sky-300 hover:underline"
                >
                  {tx.fromAddress}
                </button>
                <CopyBtn id="from" value={tx.fromAddress} />
              </dd>
            </div>
          ) : null}
          {tx.toAddress ? (
            <div className="flex flex-col justify-between gap-1.5 py-3 sm:flex-row sm:items-center">
              <dt className="shrink-0 text-zinc-400">Recipient (To)</dt>
              <dd className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectQuery(tx.toAddress!, chain)}
                  className="font-mono break-all text-sky-300 hover:underline"
                >
                  {tx.toAddress}
                </button>
                <CopyBtn id="to" value={tx.toAddress} />
              </dd>
            </div>
          ) : null}
        </dl>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {theme.architecture === "utxo"
        ? renderUtxoLayout()
        : theme.architecture === "tron"
          ? renderTronLayout()
          : theme.architecture === "evm"
            ? renderEvmLayout()
            : renderNativeChainLayout()}

      {/* Involved Wallet Address Historical Activity Ledger */}
      {relatedTransactions.length > 0 ? (
        <div className="rounded-3xl border border-white/12 bg-[#111521]/95 p-5 text-white shadow-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Involved Address Historical Ledger ({relatedTransactions.length} Transactions)
              </h2>
              <p className="text-xs text-zinc-400">
                Complete chronological record of transactions involving the sender or recipient address. Click any address or TxID to inspect.
              </p>
            </div>
          </div>

          <TransactionHistoryTable
            transactions={relatedTransactions}
            activeTxHash={tx.hash}
            accentHex={theme.accentHex}
            onSelectQuery={onSelectQuery}
          />
        </div>
      ) : null}
    </div>
  );
}

function AddressExplorerView({
  data,
  theme,
  copiedKey,
  filter,
  onFilterChange,
  onCopy,
  onSelectQuery,
}: {
  data: Extract<ExplorerLookupResult, { ok: true; mode: "address" }>;
  theme: ChainExplorerTheme;
  copiedKey: string;
  filter: "all" | "in" | "out" | "swap";
  onFilterChange: (next: "all" | "in" | "out" | "swap") => void;
  onCopy: (key: string, val: string) => Promise<void>;
  onSelectQuery: (q: string, chain?: string) => void;
}) {
  const markets = useMarketMap();
  const accentFg = accentTextColor(theme.accentHex);

  const liveCoins = useMemo(
    () =>
      data.coins.map((c) => {
        const px = usdPrice(c.id, markets[c.id]?.price);
        return { ...c, usdValue: Math.round(c.balance * px * 100) / 100 };
      }),
    [data.coins, markets],
  );
  const totalLiveUsd = liveCoins.reduce((sum, c) => sum + c.usdValue, 0);

  const directionCounts = useMemo(() => {
    let inbound = 0;
    let outbound = 0;
    let swaps = 0;
    for (const t of data.transactions) {
      const dir = classifyAddressTxDirection(t, data.address);
      if (dir === "in") inbound += 1;
      else if (dir === "out") outbound += 1;
      else swaps += 1;
    }
    return { inbound, outbound, swaps };
  }, [data.transactions, data.address]);

  const filteredTxs = useMemo(() => {
    if (filter === "all") return data.transactions;
    return data.transactions.filter((t) => classifyAddressTxDirection(t, data.address) === filter);
  }, [data.transactions, data.address, filter]);

  return (
    <div className="space-y-5">
      {/* Address Header & Live Balance Summary */}
      <div
        className="rounded-3xl border bg-[#111521]/95 p-5 text-white shadow-2xl"
        style={{ borderColor: `${theme.accentHex}45` }}
      >
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase"
                style={{
                  backgroundColor: `${theme.accentHex}22`,
                  color: theme.accentHex,
                  border: `1px solid ${theme.accentHex}44`,
                }}
              >
                <ShieldCheck className="size-3.5" />
                <span>{theme.networkTitle}</span>
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {data.isKnownPlatformWallet ? "Verified On-Chain Wallet" : "External / Counterparty Address"}
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {theme.architecture === "utxo"
                  ? data.chain === "ada"
                    ? "Shelley eUTXO Account"
                    : "Native SegWit P2WPKH UTXO"
                  : theme.architecture === "tron"
                    ? "TRON TVM Account · Bandwidth & Energy"
                    : theme.architecture === "evm"
                      ? "EVM Externally Owned Account (EOA)"
                      : data.chain === "sol"
                        ? "Solana System Program Account"
                        : data.chain === "xrp"
                          ? "XRP Ledger Account (10 XRP Reserve)"
                          : `${theme.networkTitle} Account`}
              </span>
            </div>

            <h1 className="font-display text-lg font-bold text-white sm:text-xl">
              {theme.explorerName} · Address Ledger
            </h1>

            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#0b0e17] px-3.5 py-2.5">
              <span className="font-mono text-xs break-all" style={{ color: theme.accentHex }}>
                {data.address}
              </span>
              <button
                type="button"
                onClick={() => void onCopy("addr-main", data.address)}
                className="ms-auto inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/6 px-2.5 py-1 font-mono text-[10px] font-semibold text-white hover:bg-white/15"
              >
                {copiedKey === "addr-main" ? (
                  <Check className="size-3 text-emerald-400" />
                ) : (
                  <Copy className="size-3" />
                )}
                <span>{copiedKey === "addr-main" ? "Copied" : "Copy Address"}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 font-mono text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" style={{ color: theme.accentHex }} />
                First Seen:{" "}
                <strong className="text-white">
                  {data.firstSeenAt ? new Date(data.firstSeenAt).toLocaleDateString() : "Genesis / Active"}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Activity className="size-3.5 text-sky-400" />
                Last Active:{" "}
                <strong className="text-white">
                  {data.lastSeenAt ? new Date(data.lastSeenAt).toLocaleString() : "Active"}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center rounded-2xl border border-white/15 bg-white p-2.5 shadow-lg">
            <AddressQr value={data.address} size={108} />
            <span className="mt-1 font-mono text-[9px] font-bold text-slate-900 uppercase">
              {data.chain.toUpperCase()} QR
            </span>
          </div>
        </div>

        {/* All-Time Telemetry Summary Cards */}
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-[#0b0e17] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Current On-Chain Balance</p>
            <p className="mt-1 font-mono text-base font-bold" style={{ color: theme.accentHex }}>
              {formatUsdFull(totalLiveUsd)}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
              Across {data.coins.length} {data.coins.length === 1 ? "asset" : "assets"} on this address
            </p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0b0e17] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Received (All-Time)</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-400">
              +{formatUsdFull(data.totalReceivedUsd)}
            </p>
            <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
              {Object.entries(data.totalReceivedByCoin)
                .map(([sym, amt]) => `${formatAmount(amt, 4)} ${sym}`)
                .join(" · ") || "0.00"}
            </p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0b0e17] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Sent (All-Time)</p>
            <p className="mt-1 font-mono text-base font-bold text-amber-300">
              -{formatUsdFull(data.totalSentUsd)}
            </p>
            <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
              {Object.entries(data.totalSentByCoin)
                .map(([sym, amt]) => `${formatAmount(amt, 4)} ${sym}`)
                .join(" · ") || "0.00"}
            </p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0b0e17] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Transactions</p>
            <p className="mt-1 font-mono text-base font-bold text-white">{data.txCount}</p>
            <p className="mt-0.5 font-mono text-[10px] text-sky-300">Full History (Inception → Today)</p>
          </div>
        </div>

        {/* Live Token Holdings on this Address */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-zinc-300 uppercase">
              <Layers className="size-3.5" style={{ color: theme.accentHex }} />
              <span>On-Chain Token Balances Bound to This Address</span>
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {liveCoins.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#0b0e17] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <CoinIcon id={c.id} symbol={c.symbol} size={28} />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-display font-bold text-white">{c.symbol}</span>
                      <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300">
                        {c.tokenStandard}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-400">{c.name}</p>
                  </div>
                </div>
                <div className="text-right font-mono">
                  <p className="font-bold text-white">
                    {formatAmount(c.balance, 6)} {c.symbol}
                  </p>
                  <p className="text-[11px] text-emerald-400">≈ {formatUsdFull(c.usdValue)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Complete Historical Transactions List (From Beginning Until Today) */}
      <div className="rounded-3xl border border-white/12 bg-[#111521]/95 p-5 text-white shadow-xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              Complete Chronological Transaction History ({filteredTxs.length})
            </h2>
            <p className="text-xs text-zinc-400">
              All inbound deposits, outbound transfers, and smart-contract executions from wallet creation until today.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: `All (${data.transactions.length})` },
                { id: "in", label: `Inbound (${directionCounts.inbound})` },
                { id: "out", label: `Outbound (${directionCounts.outbound})` },
                { id: "swap", label: `Swaps (${directionCounts.swaps})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                className={cn(
                  "rounded-xl px-3 py-1.5 font-mono text-[11px] font-bold transition-all",
                  filter === tab.id
                    ? "shadow-md"
                    : "border border-white/10 bg-[#0b0e17] text-zinc-300 hover:text-white",
                )}
                style={
                  filter === tab.id
                    ? { backgroundColor: theme.accentHex, color: accentFg }
                    : undefined
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredTxs.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#0b0e17] p-8 text-center text-xs text-zinc-400">
            No transactions match the selected filter for this address.
          </div>
        ) : (
          <TransactionHistoryTable
            transactions={filteredTxs}
            inspectedAddress={data.address}
            accentHex={theme.accentHex}
            onSelectQuery={onSelectQuery}
          />
        )}
      </div>
    </div>
  );
}

function TransactionHistoryTable({
  transactions,
  activeTxHash,
  inspectedAddress,
  accentHex,
  onSelectQuery,
}: {
  transactions: Transaction[];
  activeTxHash?: string;
  inspectedAddress?: string;
  accentHex: string;
  onSelectQuery: (q: string, chain?: string) => void;
}) {
  const accentFg = accentTextColor(accentHex);
  return (
    <div className="space-y-2.5">
      {transactions.map((item) => {
        const coin = COIN_BY_ID[item.coinId] ?? getCoin(item.symbol) ?? COINS[0];
        const meta = deriveTxChainMeta(item.hash || item.id, item.timestamp, coin.chain, item.status);
        const isCurrent = Boolean(
          activeTxHash &&
            (item.hash.toLowerCase() === activeTxHash.toLowerCase() ||
              item.id.toLowerCase() === activeTxHash.toLowerCase()),
        );
        const dir = classifyAddressTxDirection(item, inspectedAddress);
        const isReceive = dir === "in";
        const isSwap = dir === "swap";

        return (
          <div
            key={`${item.id}-${item.hash}`}
            className={cn(
              "rounded-2xl border p-3.5 transition-all",
              isCurrent
                ? "bg-white/10"
                : "border-white/8 bg-[#0b0e17] hover:border-white/20",
            )}
            style={isCurrent ? { borderColor: accentHex } : undefined}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold uppercase",
                    isSwap
                      ? "bg-sky-500/20 text-sky-300"
                      : isReceive
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-amber-500/20 text-amber-300",
                  )}
                >
                  {isSwap ? (
                    <RefreshCw className="size-3" />
                  ) : isReceive ? (
                    <ArrowDownLeft className="size-3" />
                  ) : (
                    <ArrowUpRight className="size-3" />
                  )}
                  <span>{isSwap ? "SWAP" : isReceive ? "INBOUND" : "OUTBOUND"}</span>
                </span>

                <button
                  type="button"
                  onClick={() => onSelectQuery(item.hash || item.id)}
                  className="font-mono text-xs font-bold hover:underline"
                  style={{ color: accentHex }}
                  title="Open full transaction receipt"
                >
                  {shortAddress(item.hash || item.id, 10, 8)}
                </button>

                {isCurrent ? (
                  <span
                    className="rounded-md px-1.5 py-0.5 font-mono text-[9px] font-black uppercase"
                    style={{ backgroundColor: accentHex, color: accentFg }}
                  >
                    Viewing Now
                  </span>
                ) : null}

                {item.status !== "confirmed" ? (
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase",
                      item.status === "pending"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-rose-500/20 text-rose-300",
                    )}
                  >
                    {item.status}
                  </span>
                ) : null}

                {meta.blockNumber !== null ? (
                  <span className="rounded bg-white/6 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                    Block #{meta.blockNumber.toLocaleString()}
                  </span>
                ) : (
                  <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                    Mempool Pending
                  </span>
                )}
              </div>

              <div className="text-right font-mono">
                <span
                  className={cn(
                    "text-xs font-bold sm:text-sm",
                    isSwap ? "text-sky-300" : isReceive ? "text-emerald-400" : "text-white",
                  )}
                >
                  {isSwap
                    ? `${formatAmount(item.amount, 6)} ${item.symbol} → ${formatAmount(item.toAmount ?? 0, 6)} ${item.toSymbol ?? ""}`
                    : `${isReceive ? "+" : "-"}${formatAmount(item.amount, 8)} ${item.symbol}`}
                </span>
                <span className="ms-2 text-[11px] text-zinc-400">({formatUsdFull(item.usdValue)})</span>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
              <div className="flex flex-wrap items-center gap-1.5">
                {item.fromAddress ? (
                  <>
                    <span>From:</span>
                    <button
                      type="button"
                      onClick={() => onSelectQuery(item.fromAddress!)}
                      className="text-zinc-200 underline decoration-white/25 underline-offset-2 hover:text-white"
                    >
                      {shortAddress(item.fromAddress, 8, 6)}
                    </button>
                  </>
                ) : null}
                {item.toAddress ? (
                  <>
                    <ArrowRight className="size-3 text-zinc-500" />
                    <span>To:</span>
                    <button
                      type="button"
                      onClick={() => onSelectQuery(item.toAddress!)}
                      className="text-zinc-200 underline decoration-white/25 underline-offset-2 hover:text-white"
                    >
                      {shortAddress(item.toAddress, 8, 6)}
                    </button>
                  </>
                ) : null}
              </div>

              <div className="flex items-center gap-3">
                <span>
                  Fee: {formatAmount(item.fee, 6)} {item.feeSymbol || coin.symbol}
                </span>
                <span>{new Date(item.timestamp).toLocaleString()}</span>
                <button
                  type="button"
                  onClick={() => onSelectQuery(item.hash || item.id)}
                  className="rounded-lg border border-white/10 bg-white/6 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-white/15"
                >
                  Inspect Tx →
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
