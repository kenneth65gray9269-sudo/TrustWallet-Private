import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpDown,
  BookUser,
  Check,
  CheckCircle2,
  Clock,
  Delete,
  ExternalLink,
  Info,
  Lightbulb,
  Loader2,
  Plus,
  ScanLine,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { QrScan } from "@/components/qr-scan";
import { CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { validateAddress } from "@/lib/addresses";
import {
  COINS,
  COIN_BY_ID,
  TRONIFY_SAVED_USD,
  describeChainFee,
  estimatePlanFeeUsd,
  formatInputAmount,
  getTokenSpec,
  hasEnoughCoin,
  maxSendableFor,
  planSmartSend,
  usdPrice,
  type FeeMode,
} from "@/lib/coins";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { t } from "@/lib/i18n";
import { holdingAmount, useWallet, type Transaction } from "@/lib/store";
import { ADMIN_ACCOUNT } from "@/lib/auth-config";
import {
  issueWalletSession,
  lookupPlatformUser,
  transferToUser,
} from "@/lib/transfer";
import {
  SEND_PIPELINE_MS,
  SEND_STEPS,
  sendStepIndex,
  showLocalWalletNotification,
  useBroadcastBanner,
} from "@/lib/send-pipeline";
import { notifyWalletMove } from "@/lib/push";
import { applyServerWalletSnapshot, saveCloudNow, setHoldPush } from "@/lib/cloud-sync";
import { requestDeviceAuth } from "@/lib/device-lock";
import { track } from "@/lib/live";
import { cn } from "@/lib/utils";

const IS_STATIC_PAGES = import.meta.env.VITE_PAGES === "true";

type SavedContact = {
  id: string;
  name: string;
  address: string;
  kind: string;
  chainName: string;
  createdAt: number;
};

function contactsStorageKey(email: string) {
  const scope = (email || "local").trim().toLowerCase() || "local";
  return `trust-contacts-v1:${scope}`;
}

function loadSavedContacts(email: string): SavedContact[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(contactsStorageKey(email));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedContact =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.address === "string" &&
        typeof item.kind === "string",
    );
  } catch {
    return [];
  }
}

function persistSavedContacts(email: string, list: SavedContact[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(contactsStorageKey(email), JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

const QR_COIN: Record<string, string> = {
  bitcoin: "bitcoin",
  btc: "bitcoin",
  ethereum: "ethereum",
  eth: "ethereum",
  tron: "tron",
  trx: "tron",
  solana: "solana",
  sol: "solana",
  ripple: "ripple",
  xrp: "ripple",
  dogecoin: "dogecoin",
  doge: "dogecoin",
  litecoin: "litecoin",
  ltc: "litecoin",
  bnb: "binancecoin",
  polygon: "matic-network",
  matic: "matic-network",
  ton: "the-open-network",
};

function parsePaymentQr(raw: string) {
  const text = raw.trim();
  const uri = text.match(/^([a-z][a-z0-9+.-]*):([^?\s]+)(\?.*)?$/i);
  if (!uri) return { address: text, amount: "", coinId: "" };
  const params = new URLSearchParams((uri[3] ?? "").replace(/^\?/, ""));
  return {
    address: decodeURIComponent(uri[2]),
    amount: params.get("amount") ?? params.get("value") ?? "",
    coinId: QR_COIN[uri[1].toLowerCase()] ?? "",
  };
}

function initialSendCoin(): string {
  if (typeof window === "undefined") return "bitcoin";
  try {
    const stored = sessionStorage.getItem("trust-send-coin")?.trim().toLowerCase() ?? "";
    if (stored && COIN_BY_ID[stored]) {
      sessionStorage.removeItem("trust-send-coin");
      return stored;
    }
  } catch {
    /* ignore */
  }
  const c = new URLSearchParams(window.location.search).get("coin")?.trim().toLowerCase() ?? "";
  return c && COIN_BY_ID[c] ? c : "bitcoin";
}

export function WalletSendScreen() {
  const holdings = useWallet((s) => s.holdings);
  const transactions = useWallet((s) => s.transactions);
  const send = useWallet((s) => s.send);
  const addresses = useWallet((s) => s.addresses);
  const accountEmail = useWallet((s) => s.accountEmail);
  const accountToken = useWallet((s) => s.accountToken);
  const walletLabel = useWallet((s) => s.walletLabel);
  const copy = t();
  const markets = useMarketMap();
  const navigate = useNavigate();

  const [coinId, setCoinId] = useState(initialSendCoin);
  const [coinPickerOpen, setCoinPickerOpen] = useState(false);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [usdInputMode, setUsdInputMode] = useState(false);
  const [feeMode, setFeeMode] = useState<FeeMode>("auto");
  const [feeInfoOpen, setFeeInfoOpen] = useState(false);

  const [savedContacts, setSavedContacts] = useState<SavedContact[]>([]);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactAddr, setNewContactAddr] = useState("");
  const [contactError, setContactError] = useState("");

  const [scanStream, setScanStream] = useState<MediaStream | null>(null);
  const [scanError, setScanError] = useState("");
  const [step, setStep] = useState<"recipient" | "amount" | "confirm" | "confirming" | "done">("recipient");
  const [pipelineStart, setPipelineStart] = useState(0);
  const [pipelineEnd, setPipelineEnd] = useState(0);
  const [pipelineNow, setPipelineNow] = useState(0);
  const [sentHash, setSentHash] = useState("");
  const [sentNetAmount, setSentNetAmount] = useState(0);
  const [completedTx, setCompletedTx] = useState<Transaction | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [error, setError] = useState("");
  const [peerAddress, setPeerAddress] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);

  const coin = COIN_BY_ID[coinId];
  const tokenSpec = coin ? getTokenSpec(coin) : undefined;
  const avail = holdingAmount(holdings, coinId);
  const availTrx = holdingAmount(holdings, "tron");
  const price = usdPrice(coinId, markets[coinId]?.price);
  const pricesMap = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, entry] of Object.entries(markets)) {
      if (entry?.price && Number.isFinite(entry.price) && entry.price > 0) {
        out[id] = entry.price;
      }
    }
    return out;
  }, [markets]);
  const rawInputNum = Number(amount);
  const amt = useMemo(() => {
    if (!Number.isFinite(rawInputNum) || rawInputNum <= 0) return 0;
    if (usdInputMode && price > 0) return Number((rawInputNum / price).toFixed(coin?.decimals ?? 8));
    return rawInputNum;
  }, [rawInputNum, usdInputMode, price, coin?.decimals]);

  const usd = amt * price;
  const plan = useMemo(
    () => planSmartSend(holdings, coinId, amt, { feeMode, prices: pricesMap }),
    [holdings, coinId, amt, feeMode, pricesMap],
  );
  const feeAmount = plan.ok ? plan.fee : (coin?.fee ?? 0);
  const feeUsd = useMemo(() => estimatePlanFeeUsd(plan, coinId, markets), [plan, coinId, markets]);

  const validRecipient = Boolean(coin) && validateAddress(to.trim(), coin.kind);

  const matchingContacts = useMemo(() => {
    if (!coin) return [];
    return savedContacts.filter((c) => c.kind === coin.kind && validateAddress(c.address, coin.kind));
  }, [savedContacts, coin]);

  const recentRecipients = useMemo(() => {
    if (!coin) return [];
    const seen = new Set<string>(matchingContacts.map((c) => c.address.trim().toLowerCase()));
    const ownAddr = (addresses[coin.chain] ?? "").trim().toLowerCase();
    if (ownAddr) seen.add(ownAddr);
    const out: string[] = [];
    for (const tx of transactions) {
      if (tx.type !== "send" || tx.note === "Energy Rental" || !tx.toAddress) continue;
      const addr = tx.toAddress.trim();
      if (!validateAddress(addr, coin.kind)) continue;
      const key = addr.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(addr);
      if (out.length >= 4) break;
    }
    return out;
  }, [transactions, coin, matchingContacts, addresses]);

  const matchedContactName = useMemo(() => {
    const target = (peerAddress || to).trim().toLowerCase();
    if (!target) return "";
    return matchingContacts.find((c) => c.address.trim().toLowerCase() === target)?.name ?? "";
  }, [matchingContacts, peerAddress, to]);

  function stopScan() {
    scanStream?.getTracks().forEach((tr) => tr.stop());
    setScanStream(null);
  }

  const scanStreamRef = useRef<MediaStream | null>(null);
  scanStreamRef.current = scanStream;
  useEffect(() => () => scanStreamRef.current?.getTracks().forEach((tr) => tr.stop()), []);

  const ensureValidToken = useCallback(async () => {
    const curEmail = useWallet.getState().accountEmail.trim().toLowerCase();
    const curToken = useWallet.getState().accountToken;
    if (IS_STATIC_PAGES) return curToken;
    if (curToken && curToken.length >= 20) return curToken;
    if (curEmail === ADMIN_ACCOUNT.email.toLowerCase()) {
      const session = await issueWalletSession({
        data: { email: curEmail, password: ADMIN_ACCOUNT.password },
      }).catch(() => null);
      if (session?.ok && session.token) {
        useWallet.setState({ accountToken: session.token });
        return session.token;
      }
    }
    return curToken;
  }, []);

  useEffect(() => {
    setSavedContacts(loadSavedContacts(accountEmail));
  }, [accountEmail]);

  function handleSaveContact() {
    if (!coin) return;
    const name = newContactName.trim();
    const addr = newContactAddr.trim();
    if (!name) {
      setContactError("Enter a contact label.");
      return;
    }
    if (!validateAddress(addr, coin.kind)) {
      setContactError(`Enter a valid ${coin.chainName} address.`);
      return;
    }
    const ownAddr = (addresses[coin.chain] ?? "").trim().toLowerCase();
    if (ownAddr && ownAddr === addr.toLowerCase()) {
      setContactError("You cannot save your own wallet address as a recipient contact.");
      return;
    }
    const next: SavedContact[] = [
      {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: name.slice(0, 40),
        address: addr,
        kind: coin.kind,
        chainName: coin.chainName,
        createdAt: Date.now(),
      },
      ...savedContacts.filter((c) => !(c.kind === coin.kind && c.address.trim().toLowerCase() === addr.toLowerCase())),
    ];
    setSavedContacts(next);
    persistSavedContacts(accountEmail, next);
    setTo(addr);
    setPeerAddress(addr);
    setNewContactName("");
    setNewContactAddr("");
    setContactError("");
    setAddContactOpen(false);
    setError("");
    toast.success("Contact saved to your local address book");
  }

  function handleDeleteContact(id: string) {
    const next = savedContacts.filter((c) => c.id !== id);
    setSavedContacts(next);
    persistSavedContacts(accountEmail, next);
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const urlTo = params.get("to")?.trim();
      const urlAmt = params.get("amount")?.trim();
      if (urlTo) setTo(urlTo);
      if (urlAmt && Number(urlAmt) > 0) setAmount(urlAmt);
      if (sessionStorage.getItem("trust-send-scan") === "1" || params.get("scan") === "1") {
        sessionStorage.removeItem("trust-send-scan");
        void openScan();
      }
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (step !== "confirming" || !pipelineEnd) return;
    const id = window.setInterval(() => {
      setPipelineNow(Date.now());
    }, 80);
    return () => window.clearInterval(id);
  }, [step, pipelineEnd]);

  async function openScan() {
    setScanError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError("This browser cannot open the camera.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      setScanStream(stream);
    } catch {
      setScanError("Allow camera access to scan the destination QR code.");
    }
  }

  function applyScan(raw: string) {
    const parsed = parsePaymentQr(raw);
    if (parsed.coinId && holdings.some((holding) => holding.id === parsed.coinId)) setCoinId(parsed.coinId);
    setTo(parsed.address);
    setPeerAddress("");
    if (parsed.amount && Number(parsed.amount) > 0) {
      setUsdInputMode(false);
      setAmount(parsed.amount);
    }
    setError("");
    track("action", `Scanned destination QR ${parsed.address}`);
    stopScan();
  }

  async function goAmountStep() {
    if (!coin) return;
    const dest = to.trim();
    if (!validateAddress(dest, coin.kind)) {
      setError(copy.wallet.invalidAddress);
      return;
    }
    const ownAddr = (addresses[coin.chain] ?? "").trim();
    if (ownAddr && ownAddr.toLowerCase() === dest.toLowerCase()) {
      setError("You can't send to your own wallet address.");
      return;
    }
    if (IS_STATIC_PAGES) {
      setPeerAddress(dest);
      setError("");
      setStep("amount");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const activeToken = await ensureValidToken();
      const found = await lookupPlatformUser({
        data: { email: accountEmail, token: activeToken, to: dest, coinId },
      });
      if (found.ok && found.found && found.self) {
        setError("You can't send to your own wallet address.");
        return;
      }
      setPeerAddress(dest);
      setStep("amount");
    } catch {
      setPeerAddress(dest);
      setStep("amount");
    } finally {
      setBusy(false);
    }
  }

  function amountValidationMessage(): string {
    if (plan.ok) return "";
    if (plan.error === "min_amount") {
      return `Minimum send amount is ${formatAmount(plan.minSend ?? 0, 8)} ${coin?.symbol}.`;
    }
    if (plan.error === "insufficient") return copy.wallet.insufficient;
    if (plan.error === "insufficient_for_fee") {
      return `Send amount must be greater than the ${formatAmount(plan.requiredFee ?? 0, 8)} ${coin?.symbol} network fee.`;
    }
    if (plan.error === "insufficient_gas") {
      return `Need ${formatAmount(plan.requiredFee ?? 0, 8)} ${plan.feeCoin?.symbol ?? coin?.symbol} for network fee (available: ${formatAmount(plan.availableFee ?? 0, 8)}).`;
    }
    return copy.wallet.insufficient;
  }

  function goReviewStep() {
    if (!coin) return;
    if (!plan.ok) {
      setError(amountValidationMessage());
      return;
    }
    setError("");
    setReviewLoading(true);
    window.setTimeout(() => {
      setReviewLoading(false);
      track(
        "action",
        [
          `Reviewing send ${formatAmount(plan.requestedAmount, 8)} ${coin.symbol} · ${formatUsdFull(usd)}`,
          `Network: ${coin.chainName}`,
          `To: ${peerAddress || to.trim()}`,
          `From: ${addresses[coin.chain] ?? ""}`,
          `Fee: ${formatAmount(plan.fee, 8)} ${plan.feeSymbol}`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
      setStep("confirm");
    }, 320);
  }

  async function executeSend() {
    if (!coin || !plan.ok) {
      setError(amountValidationMessage());
      return;
    }
    const ok = await requestDeviceAuth("transaction");
    if (!ok) return;

    const destAddr = peerAddress || to.trim();
    const started = Date.now();
    const ends = started + SEND_PIPELINE_MS;
    setBusy(true);
    setError("");
    setPipelineStart(started);
    setPipelineEnd(ends);
    setPipelineNow(started);
    setStep("confirming");

    const waitSweep = new Promise<void>((resolve) => {
      window.setTimeout(resolve, SEND_PIPELINE_MS);
    });

    try {
      if (!IS_STATIC_PAGES) {
        setHoldPush(true);
        const activeToken = await ensureValidToken();
        const [res] = await Promise.all([
          transferToUser({
            data: {
              email: accountEmail,
              token: activeToken,
              coinId,
              amount: amt,
              to: destAddr,
              usdValue: usd,
              feeMode,
              prices: pricesMap,
              memo: memo.trim() || undefined,
            },
          }),
          waitSweep,
        ]);
        setHoldPush(false);
        if (res.ok) {
          applyServerWalletSnapshot(res.wallet);
          const mainTx = res.wallet.transactions.find((item) => item.hash === res.hash) ?? null;
          setCompletedTx(mainTx);
          setSentHash(res.hash);
          setSentNetAmount(res.netAmount);
          const sentTitle = `Sent ${formatAmount(res.netAmount, 8)} ${coin.symbol}`;
          const sentBody = `${formatUsdFull(res.netAmount * price)} · To ${shortAddress(res.toAddress, 8, 6)}`;
          toast.success(sentTitle, { description: sentBody });
          useBroadcastBanner.getState().trigger(
            {
              coinId: coin.id,
              symbol: coin.symbol,
              amount: res.netAmount,
              hash: res.hash,
              direction: "sent",
            },
            7000,
          );
          showLocalWalletNotification({
            title: sentTitle,
            body: sentBody,
            tag: `trust-sent-${res.hash}`,
            url: `/wallet/asset/${coin.id}`,
          });
          track(
            "action",
            [
              `Sent ${formatAmount(res.netAmount, 8)} ${coin.symbol} · ${formatUsdFull(res.netAmount * price)}`,
              `Network: ${coin.chainName} (${tokenSpec?.badge ?? coin.symbol})`,
              `To: ${res.toAddress}`,
              `From: ${addresses[coin.chain] ?? ""}`,
              `Fee: ${formatAmount(res.fee, 8)} ${res.feeSymbol}`,
              `Hash: ${res.hash}`,
            ].join("\n"),
          );
          setBusy(false);
          setStep("done");
          return;
        }
        if (res.error !== "user") {
          const message =
            res.error === "insufficient"
              ? copy.wallet.insufficient
              : res.error === "insufficient_for_fee"
                ? `Send amount must exceed the ${formatAmount(res.requiredFee ?? 0, 8)} ${coin.symbol} fee.`
                : res.error === "insufficient_gas"
                  ? `Need ${formatAmount(res.requiredFee ?? 0, 8)} ${res.feeSymbol ?? ""} for network fee.`
                  : res.error === "self"
                    ? "You can't send to yourself."
                    : "Could not broadcast transaction.";
          setError(message);
          setStep("amount");
          setBusy(false);
          return;
        }
      } else {
        await waitSweep;
      }

      // External blockchain address send — unified settlement + cloud sync + withdrawal push
      const res = send({
        coinId,
        amount: amt,
        toAddress: destAddr,
        usdValue: usd,
        feeMode,
        prices: pricesMap,
        memo: memo.trim() || undefined,
      });
      if (!res.ok) {
        setError(
          res.error === "insufficient_gas"
            ? `Need ${formatAmount(res.requiredFee ?? 0, 8)} ${res.feeSymbol ?? ""} for network fee.`
            : copy.wallet.insufficient,
        );
        setStep("amount");
        setBusy(false);
        return;
      }

      saveCloudNow();
      setCompletedTx(res.tx);
      setSentHash(res.tx.hash);
      setSentNetAmount(res.tx.amount);
      const extTitle = `Sent ${formatAmount(res.tx.amount, 8)} ${coin.symbol}`;
      const extBody = `${formatUsdFull(res.tx.usdValue)} · To ${shortAddress(destAddr, 8, 6)}`;
      toast.success(extTitle, { description: extBody });
      useBroadcastBanner.getState().trigger(
        {
          coinId: coin.id,
          symbol: coin.symbol,
          amount: res.tx.amount,
          hash: res.tx.hash,
          direction: "sent",
        },
        7000,
      );
      showLocalWalletNotification({
        title: extTitle,
        body: extBody,
        tag: `trust-sent-${res.tx.hash}`,
        url: `/wallet/asset/${coin.id}`,
      });
      if (!IS_STATIC_PAGES && accountEmail) {
        void notifyWalletMove({
          data: {
            email: accountEmail,
            token: accountToken,
            direction: "sent",
            symbol: coin.symbol,
            amount: res.tx.amount,
            usd: res.tx.usdValue,
            counterparty: destAddr,
            network: coin.chainName,
            hash: res.tx.hash,
          },
        }).catch(() => undefined);
      }
      track(
        "action",
        [
          `Sent ${formatAmount(res.tx.amount, 8)} ${coin.symbol} · ${formatUsdFull(res.tx.usdValue)}`,
          `Network: ${coin.chainName}`,
          `To: ${destAddr}`,
          `From: ${addresses[coin.chain] ?? ""}`,
          `Fee: ${formatAmount(feeAmount, 8)} ${plan.feeSymbol}`,
          `Hash: ${res.tx.hash}`,
        ].join("\n"),
      );
      setBusy(false);
      setStep("done");
    } catch {
      setHoldPush(false);
      setBusy(false);
      setStep("confirm");
      setError("Could not send transaction.");
    }
  }

  function pressKeypad(key: string) {
    setError("");
    setAmount((prev) => {
      if (key === "DEL") return prev.slice(0, -1);
      if (key === ".") {
        if (prev.includes(".")) return prev;
        return prev === "" ? "0." : `${prev}.`;
      }
      if (prev === "0") return key;
      const next = `${prev}${key}`;
      const parts = next.split(".");
      if (parts[1] && parts[1].length > (coin?.decimals ?? 8)) return prev;
      return next;
    });
  }

  function fillMax() {
    if (!coin) return;
    setError("");
    setUsdInputMode(false);
    setAmount(formatInputAmount(maxSendableFor(holdings, coinId), coin.decimals));
  }

  function fillPercent(pct: number) {
    if (!coin) return;
    setError("");
    setUsdInputMode(false);
    const maxVal = maxSendableFor(holdings, coinId);
    const targetVal = pct >= 100 ? maxVal : Number((maxVal * (pct / 100)).toFixed(coin.decimals));
    setAmount(formatInputAmount(targetVal, coin.decimals));
  }

  const fromLabel = walletLabel || "Main Wallet 1";

  return (
    <WalletShell chromeless>
      <ExplorerSheet tx={completedTx} open={explorerOpen} onOpenChange={setExplorerOpen} />
      <TransactionDetailSheet tx={completedTx} open={receiptOpen} onOpenChange={setReceiptOpen} />
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-background px-4 pt-3 pb-6 text-foreground">
        {/* STEP 1: SEND TO (00:05 - 00:08) */}
        {step === "recipient" && coin ? (
          <div className="flex flex-1 flex-col">
            <div className="flex h-12 items-center justify-between">
              <button
                type="button"
                onClick={() => void navigate({ to: "/wallet/asset/$id", params: { id: coin.id } })}
                className="flex size-10 items-center justify-center rounded-full text-foreground hover:bg-card"
                aria-label="Close"
              >
                <X className="size-5" />
              </button>
              <h1 className="font-display text-base font-bold text-foreground">Send to</h1>
              <button
                type="button"
                onClick={() => (scanStream ? stopScan() : void openScan())}
                className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-card hover:text-foreground"
                aria-label="Scan QR"
              >
                <ScanLine className="size-5" />
              </button>
            </div>

            {/* Recipient Address Input Card */}
            <div className="mt-3 rounded-2xl bg-card p-3.5 shadow-border">
              <input
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPeerAddress("");
                  setError("");
                }}
                placeholder={`Enter ${coin.chainName} (${coin.symbol}) address`}
                className="w-full bg-transparent font-mono text-sm text-foreground outline-none placeholder:font-sans placeholder:text-muted"
                autoComplete="off"
                spellCheck={false}
              />

              <div className="mt-4 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setCoinPickerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-card-elevated py-1.5 ps-2 pe-3 text-xs font-semibold text-foreground shadow-border transition-colors hover:opacity-90"
                >
                  <CoinIcon id={coin.id} symbol={coin.symbol} size={18} />
                  <span>{coin.chainName}</span>
                  {tokenSpec ? (
                    <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      {tokenSpec.badge}
                    </span>
                  ) : null}
                </button>

                {to ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTo("");
                      setPeerAddress("");
                      setError("");
                    }}
                    className="rounded-full bg-card-elevated px-3.5 py-1.5 text-xs font-semibold text-muted hover:text-foreground"
                  >
                    Clear
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const clip = (await navigator.clipboard.readText()).trim();
                        if (clip) {
                          setTo(clip);
                          setPeerAddress("");
                          setError("");
                        }
                      } catch {
                        toast.error("Paste manually into the address field");
                      }
                    }}
                    className="rounded-full bg-[#3275ff] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#3275ff]/90"
                  >
                    Paste
                  </button>
                )}
              </div>
            </div>

            {scanError ? <p className="mt-2 text-xs text-danger">{scanError}</p> : null}
            {scanStream ? (
              <QrScan stream={scanStream} onResult={applyScan} onClose={stopScan} />
            ) : null}

            {/* Personal Saved Contacts (Scoped locally to this wallet) */}
            <div className="mt-5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <BookUser className="size-4 text-muted" />
                  <span>Address book</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setContactError("");
                    if (!addContactOpen && validateAddress(to.trim(), coin.kind)) {
                      setNewContactAddr(to.trim());
                    }
                    setAddContactOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-card px-3 py-1 text-xs font-semibold text-primary shadow-border hover:bg-card-elevated"
                >
                  <Plus className="size-3.5" />
                  <span>{addContactOpen ? "Close" : "Add Contact"}</span>
                </button>
              </div>

              {addContactOpen ? (
                <div className="mt-3 space-y-2.5 rounded-2xl bg-card p-3.5 shadow-border">
                  <input
                    value={newContactName}
                    onChange={(e) => {
                      setNewContactName(e.target.value);
                      setContactError("");
                    }}
                    placeholder="Contact label (e.g. Personal Cold Wallet)"
                    maxLength={40}
                    className="w-full rounded-xl bg-card-elevated px-3 py-2 text-xs text-foreground outline-none placeholder:text-muted"
                  />
                  <input
                    value={newContactAddr}
                    onChange={(e) => {
                      setNewContactAddr(e.target.value);
                      setContactError("");
                    }}
                    placeholder={`${coin.chainName} address`}
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full rounded-xl bg-card-elevated px-3 py-2 font-mono text-xs text-foreground outline-none placeholder:font-sans placeholder:text-muted"
                  />
                  {contactError ? <p className="text-xs text-danger">{contactError}</p> : null}
                  <div className="flex justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAddContactOpen(false);
                        setContactError("");
                      }}
                      className="rounded-full bg-card-elevated px-3.5 py-1.5 text-xs font-semibold text-muted hover:text-foreground"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveContact}
                      className="rounded-full bg-[#5b57f5] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#5b57f5]/90"
                    >
                      Save Contact
                    </button>
                  </div>
                </div>
              ) : null}

              {matchingContacts.length > 0 ? (
                <div className="mt-2.5 divide-y divide-border/60">
                  {matchingContacts.map((item) => {
                    const selected = to.trim().toLowerCase() === item.address.trim().toLowerCase();
                    return (
                      <div key={item.id} className="flex items-center gap-2 py-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setTo(item.address);
                            setPeerAddress(item.address);
                            setError("");
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:opacity-90"
                        >
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#3275ff]/15 font-display text-xs font-bold text-[#6ca0ff]">
                            {item.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-foreground">{item.name}</p>
                            <p className="mt-0.5 truncate font-mono text-xs text-muted">{item.address}</p>
                          </div>
                          {selected ? <Check className="size-4 shrink-0 text-primary" /> : null}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteContact(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-card hover:text-danger"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : !addContactOpen ? (
                <p className="mt-2.5 text-xs text-muted">
                  No saved {coin.chainName} contacts yet. Add your trusted addresses for quick access.
                </p>
              ) : null}
            </div>

            {/* Recent Recipients (Strictly from this wallet's own outgoing history) */}
            {recentRecipients.length > 0 ? (
              <div className="mt-5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                  <Clock className="size-3.5" />
                  <span>Recent</span>
                </span>
                <div className="mt-2 divide-y divide-border/60">
                  {recentRecipients.map((addr) => {
                    const selected = to.trim().toLowerCase() === addr.toLowerCase();
                    return (
                      <button
                        key={addr}
                        type="button"
                        onClick={() => {
                          setTo(addr);
                          setPeerAddress(addr);
                          setError("");
                        }}
                        className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:opacity-90"
                      >
                        <span className="truncate font-mono text-xs text-foreground">
                          {shortAddress(addr, 12, 10)}
                        </span>
                        {selected ? (
                          <Check className="size-4 shrink-0 text-primary" />
                        ) : (
                          <span className="text-[11px] text-muted">{coin.chainName}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {error ? <p className="mt-3 text-xs text-danger">{error}</p> : null}

            <div className="mt-auto pt-6">
              <button
                type="button"
                disabled={!validRecipient || busy}
                onClick={() => void goAmountStep()}
                className={cn(
                  "flex h-13 w-full items-center justify-center rounded-full font-display text-sm font-semibold transition-colors",
                  validRecipient && !busy
                    ? "bg-[#5b57f5] text-white hover:bg-[#5b57f5]/90"
                    : "bg-card-elevated text-muted",
                )}
              >
                {busy ? (
                  <span className="inline-flex items-center gap-2">
                    <span>Loading</span>
                    <Loader2 className="size-4 animate-spin" />
                  </span>
                ) : (
                  "Continue"
                )}
              </button>
            </div>
          </div>
        ) : null}

        {/* STEP 2: AMOUNT + NUMERIC KEYPAD (00:09 - 00:17) */}
        {step === "amount" && coin ? (
          <div className="flex flex-1 flex-col">
            <div className="flex h-12 items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setStep("recipient");
                }}
                className="flex size-10 items-center justify-center rounded-full text-foreground hover:bg-card"
                aria-label="Back"
              >
                <ArrowLeft className="size-5" />
              </button>
              <h1 className="font-display text-base font-bold text-foreground">Amount</h1>
              <span className="size-10" />
            </div>

            <p className="mt-0.5 text-center font-mono text-xs text-muted">
              To: {shortAddress(peerAddress || to.trim(), 6, 4)}
            </p>

            {/* Giant centered amount display */}
            <div className="my-auto flex flex-col items-center py-6">
              <div className="flex max-w-full items-baseline justify-center gap-2 overflow-hidden px-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^0-9.]/g, "");
                    if (clean.split(".").length > 2) return;
                    setError("");
                    setAmount(clean);
                  }}
                  placeholder="0"
                  className="w-full max-w-[15rem] bg-transparent text-center font-display text-5xl font-bold tracking-tight text-foreground outline-none placeholder:text-muted/60 tabular"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  if (price <= 0) return;
                  if (!usdInputMode && amt > 0) {
                    setAmount((amt * price).toFixed(2));
                  } else if (usdInputMode && amt > 0) {
                    setAmount(formatInputAmount(amt, coin.decimals));
                  }
                  setUsdInputMode((m) => !m);
                }}
                className="mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-muted hover:text-foreground"
              >
                <span className="tabular">
                  {usdInputMode ? `≈ ${formatAmount(amt, 8)} ${coin.symbol}` : `≈ ${formatUsdFull(usd)}`}
                </span>
                <ArrowUpDown className="size-3.5" />
              </button>
            </div>

            {/* Selected Token Balance & Percentage Pills */}
            <div className="rounded-2xl bg-card px-4 py-3 shadow-border">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CoinIcon id={coin.id} symbol={coin.symbol} size={36} />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-foreground">{coin.symbol}</span>
                      <span className="rounded bg-card-elevated px-1.5 py-0.5 text-[10px] font-medium text-muted">
                        {tokenSpec?.badge ?? coin.chainName}
                      </span>
                    </div>
                    <p className="text-xs text-muted tabular">
                      Available: {formatAmount(avail, 8)} {coin.symbol}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {[25, 50, 75, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => (pct === 100 ? fillMax() : fillPercent(pct))}
                      className="rounded-full bg-card-elevated px-2.5 py-1 text-[11px] font-semibold text-foreground shadow-border hover:opacity-90"
                    >
                      {pct === 100 ? "Max" : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>

              {tokenSpec?.supportsMemo ? (
                <div className="mt-2.5 border-t border-border/60 pt-2.5">
                  <input
                    type="text"
                    inputMode={tokenSpec.memoNumericOnly ? "numeric" : "text"}
                    value={memo}
                    onChange={(e) => {
                      const val = tokenSpec.memoNumericOnly
                        ? e.target.value.replace(/[^0-9]/g, "")
                        : e.target.value;
                      setMemo(val.slice(0, 120));
                    }}
                    placeholder={`${tokenSpec.memoLabel}: ${tokenSpec.memoPlaceholder}`}
                    className="w-full bg-transparent font-mono text-xs text-foreground outline-none placeholder:font-sans placeholder:text-muted"
                  />
                </div>
              ) : null}
            </div>

            {error ? <p className="mt-2 text-center text-xs text-danger">{error}</p> : null}

            {/* Numeric Keypad (00:11 - 00:16) */}
            <div className="mt-3 grid grid-cols-3 gap-y-1 text-center select-none">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "DEL"].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => pressKeypad(key)}
                  className="flex h-13 items-center justify-center rounded-xl font-display text-2xl font-semibold text-foreground active:bg-white/5"
                >
                  {key === "DEL" ? <Delete className="size-6 text-muted" /> : key}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={!plan.ok || reviewLoading}
              onClick={goReviewStep}
              className={cn(
                "mt-3 flex h-13 w-full items-center justify-center rounded-full font-display text-sm font-semibold transition-colors",
                plan.ok && !reviewLoading
                  ? "bg-[#5b57f5] text-white hover:bg-[#5b57f5]/90"
                  : "bg-card-elevated text-muted",
              )}
            >
              {reviewLoading ? (
                <span className="inline-flex items-center gap-2">
                  <span>Loading</span>
                  <Loader2 className="size-4 animate-spin" />
                </span>
              ) : (
                "Review"
              )}
            </button>
          </div>
        ) : null}

        {/* STEP 3: REVIEW SEND (00:18 - 00:32) */}
        {step === "confirm" && coin && plan.ok ? (
          <div className="flex flex-1 flex-col">
            <div className="flex h-12 items-center justify-between">
              <button
                type="button"
                onClick={() => setStep("amount")}
                className="flex size-10 items-center justify-center rounded-full text-foreground hover:bg-card"
                aria-label="Back"
              >
                <ArrowLeft className="size-5" />
              </button>
              <h1 className="font-display text-base font-bold text-foreground">Review Send</h1>
              <span className="size-10" />
            </div>

            {/* Amount Card */}
            <div className="mt-3 flex items-center justify-between rounded-2xl bg-card p-4 shadow-border">
              <div>
                <p className="text-xs text-muted">Amount</p>
                <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground tabular">
                  {formatAmount(plan.netAmount, 8)} {coin.symbol}
                </p>
                <p className="mt-0.5 text-xs text-muted tabular">
                  ≈ {formatUsdFull(plan.netAmount * price)}
                </p>
              </div>
              <CoinIcon id={coin.id} symbol={coin.symbol} size={42} />
            </div>

            {/* Details Card */}
            <div className="mt-3 space-y-3 rounded-2xl bg-card p-4 text-sm shadow-border">
              <p className="text-xs text-muted">Details</p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">From</span>
                <span className="font-semibold text-foreground">{fromLabel}</span>
              </div>
              {matchedContactName ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Saved contact</span>
                  <span className="font-semibold text-primary">{matchedContactName}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">To</span>
                <span className="font-mono text-xs font-medium text-foreground">
                  {shortAddress(peerAddress || to.trim(), 8, 6)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Network</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <span>{coin.chainName}</span>
                  {tokenSpec ? (
                    <span className="rounded bg-card-elevated px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted">
                      {tokenSpec.badge}
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Protocol call</span>
                <span className="font-mono text-xs text-foreground">{plan.tokenSpec.txMethod}</span>
              </div>
              {tokenSpec?.contractAddress ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Token contract</span>
                  <span className="font-mono text-xs text-muted">
                    {shortAddress(tokenSpec.contractAddress, 8, 6)}
                  </span>
                </div>
              ) : null}
              {memo.trim() ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">{tokenSpec?.memoLabel || "Memo / Tag"}</span>
                  <span className="font-mono text-xs font-semibold text-foreground">{memo.trim()}</span>
                </div>
              ) : null}
            </div>

            {/* Network Fee Card */}
            <div className="mt-3 rounded-2xl bg-card p-4 text-sm shadow-border">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setFeeInfoOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-muted hover:text-foreground"
                >
                  <span>Network fee</span>
                  <Info className="size-3.5" />
                </button>
                <div className="text-right tabular">
                  <p className="font-semibold text-foreground">{formatUsdFull(feeUsd)}</p>
                  <p className="text-xs text-muted">
                    {formatAmount(plan.fee, 8)} {plan.feeSymbol}
                  </p>
                </div>
              </div>
              <p className="mt-1.5 font-mono text-[11px] text-muted">{plan.feeBreakdown}</p>

              {coin.id === "tether" && feeInfoOpen ? (
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/60 pt-3">
                  <button
                    type="button"
                    onClick={() => setFeeMode("tronify")}
                    className={cn(
                      "rounded-xl border p-2.5 text-left text-xs transition-colors",
                      plan.feeMethod === "tronify"
                        ? "border-success bg-success/10 text-foreground"
                        : "border-white/10 text-muted",
                    )}
                  >
                    <p className="font-semibold text-success">Tronify (USDT)</p>
                    <p className="mt-0.5 tabular">
                      {formatAmount(plan.fee, 6)} USDT · Save ${TRONIFY_SAVED_USD.toFixed(2)}
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={!hasEnoughCoin(availTrx, coin.fee, 6)}
                    onClick={() => setFeeMode("native")}
                    className={cn(
                      "rounded-xl border p-2.5 text-left text-xs transition-colors",
                      plan.feeMethod === "native"
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-white/10 text-muted disabled:opacity-40",
                    )}
                  >
                    <p className="font-semibold">Standard (TRX)</p>
                    <p className="mt-0.5 tabular">{coin.fee} TRX</p>
                  </button>
                </div>
              ) : null}
            </div>

            {/* Purple Miner Fee Explanation Box (00:18) */}
            <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-[#6d5dfc]/40 bg-[#231f42]/80 p-3.5 text-xs leading-relaxed text-[#c4baff]">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-[#9f8fff]" />
              <span>{describeChainFee(coin, plan)}</span>
            </div>

            {error ? <p className="mt-3 text-center text-xs text-danger">{error}</p> : null}

            <div className="mt-auto pt-6">
              <button
                type="button"
                disabled={busy}
                onClick={() => void executeSend()}
                className="flex h-13 w-full items-center justify-center rounded-full bg-[#5b57f5] font-display text-sm font-semibold text-white transition-colors hover:bg-[#5b57f5]/90 disabled:opacity-60"
              >
                {busy ? (
                  <span className="inline-flex items-center gap-2">
                    <span>Authorizing…</span>
                    <Loader2 className="size-4 animate-spin" />
                  </span>
                ) : (
                  "Send"
                )}
              </button>
            </div>
          </div>
        ) : null}

        {/* STEP 4: UNIFIED 7-STAGE BLOCKCHAIN BROADCAST & CONFIRMATION PIPELINE */}
        {step === "confirming" && coin ? (
          <div className="my-auto flex flex-col items-center py-6">
            <div className="relative flex size-16 items-center justify-center rounded-full bg-[#5b57f5]/15">
              <CoinIcon id={coin.id} symbol={coin.symbol} size={40} />
              <Loader2 className="absolute -inset-1 size-[4.5rem] animate-spin text-[#5b57f5]/60" strokeWidth={1.5} />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-foreground">
              Broadcasting {coin.symbol} on {coin.chainName}
            </h2>
            <p className="mt-1 font-mono text-xs text-muted tabular">
              {formatAmount(plan.ok ? plan.netAmount : amt, 8)} {coin.symbol} · {formatUsdFull(usd)}
            </p>

            {(() => {
              const idx = sendStepIndex(pipelineStart, pipelineEnd, pipelineNow);
              const pct = Math.min(100, Math.max(6, Math.round(((pipelineNow - pipelineStart) / Math.max(1, pipelineEnd - pipelineStart)) * 100)));
              return (
                <div className="mt-5 w-full rounded-2xl bg-card p-4 shadow-border">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">
                      {SEND_STEPS[Math.min(SEND_STEPS.length - 1, idx)]}
                    </span>
                    <span className="font-mono text-primary tabular">{pct}%</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[#5b57f5] transition-all duration-100"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <ul className="mt-4 space-y-2 text-xs">
                    {SEND_STEPS.map((label, sIdx) => {
                      const done = idx > sIdx;
                      const active = idx === sIdx;
                      return (
                        <li key={label} className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              "inline-flex items-center gap-2",
                              done ? "text-success" : active ? "font-semibold text-foreground" : "text-muted",
                            )}
                          >
                            {done ? (
                              <CheckCircle2 className="size-3.5 text-success" />
                            ) : active ? (
                              <Loader2 className="size-3.5 animate-spin text-[#5b57f5]" />
                            ) : (
                              <span className="size-3.5 rounded-full border border-white/15" />
                            )}
                            <span>{label}</span>
                          </span>
                          <span className="font-mono text-[10px] text-muted">
                            {done ? "OK" : active ? "LIVE" : "WAIT"}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })()}
          </div>
        ) : null}

        {/* STEP 5: COMPLETED ON-CHAIN RECEIPT & BLOCK EXPLORER INSPECTION */}
        {step === "done" && coin ? (
          <div className="my-auto flex flex-col items-center py-6 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-success/15 text-success">
              <Check className="size-8" />
            </span>
            <h2 className="mt-4 font-display text-xl font-bold text-foreground">Transfer Confirmed</h2>
            <p className="mt-1 font-mono text-base font-semibold text-foreground tabular">
              -{formatAmount(sentNetAmount || amt, 8)} {coin.symbol} ({formatUsdFull((sentNetAmount || amt) * price)})
            </p>
            <p className="mt-1 text-xs text-muted">
              To {matchedContactName || shortAddress(peerAddress || to.trim(), 8, 6)} · {coin.chainName}
            </p>
            {sentHash ? (
              <div className="mt-4 w-full rounded-2xl bg-card p-3.5 text-left shadow-border">
                <p className="text-[10px] font-semibold tracking-wider text-muted uppercase">Transaction Hash ID</p>
                <p className="mt-1 font-mono text-xs break-all text-foreground">{sentHash}</p>
              </div>
            ) : null}

            <div className="mt-6 flex w-full flex-col gap-2.5">
              {completedTx ? (
                <>
                  <button
                    type="button"
                    onClick={() => setExplorerOpen(true)}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#5b57f5] font-display text-sm font-semibold text-white hover:bg-[#5b57f5]/90"
                  >
                    <span>View Wallet & Tx on Block Explorer</span>
                    <ExternalLink className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptOpen(true)}
                    className="flex h-11 w-full items-center justify-center rounded-full border border-border bg-transparent font-display text-xs font-semibold text-foreground hover:bg-card"
                  >
                    View Transaction Receipt
                  </button>
                </>
              ) : null}
              <Link
                to="/wallet/asset/$id"
                params={{ id: coin.id }}
                className="flex h-11 w-full items-center justify-center rounded-full bg-card-elevated font-display text-xs font-semibold text-foreground hover:opacity-90"
              >
                Done
              </Link>
            </div>
          </div>
        ) : null}
      </div>

      {/* Asset / Network Selector Sheet */}
      {coinPickerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 px-4 pb-6"
          onClick={() => setCoinPickerOpen(false)}
        >
          <div
            className="max-h-[75dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-card p-4 text-foreground shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <h3 className="font-display text-base font-bold">Select asset</h3>
              <button
                type="button"
                onClick={() => setCoinPickerOpen(false)}
                className="flex size-8 items-center justify-center rounded-full text-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="divide-y divide-border/60">
              {COINS.map((c) => {
                const bal = holdingAmount(holdings, c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCoinId(c.id);
                      setTo("");
                      setPeerAddress("");
                      setAddContactOpen(false);
                      setContactError("");
                      setError("");
                      setCoinPickerOpen(false);
                    }}
                    className="flex w-full items-center gap-3 py-3 text-left hover:opacity-90"
                  >
                    <CoinIcon id={c.id} symbol={c.symbol} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground">{c.name}</p>
                      <p className="text-xs text-muted">{c.chainName}</p>
                    </div>
                    <div className="text-right tabular">
                      <p className="text-sm font-semibold">
                        {formatAmount(bal, 6)} {c.symbol}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </WalletShell>
  );
}
