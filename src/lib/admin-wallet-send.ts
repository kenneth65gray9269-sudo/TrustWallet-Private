import { randomBytes } from "node:crypto";
import { getSql } from "@/lib/db";
import { BALANCE_EPOCH, COINS, STARTER_HOLDINGS, getFeeCoin, getTokenSpec, makeChainTxHash } from "@/lib/coins";
import {
  FEITIAN_PRIMARY_EMAIL,
  TRUST_PRIMARY_BTC,
  generateAddress,
  getFeitianDefaultAddresses,
  normalizeWalletAddresses,
  sha256,
} from "@/lib/addresses";
import { ADMIN_ACCOUNT, CLIENT_ACCOUNT, type ScenarioCode } from "@/lib/auth-config";
import { ensureUserWallet, putUserWallet } from "@/lib/user-wallet-send";
import type { CloudWallet } from "@/lib/cloud-state";
import type { Holding, Profile, Transaction, WalletAddresses } from "@/lib/store";

const PRIMARY = CLIENT_ACCOUNT.email.toLowerCase();
const ADMIN_EMAIL = ADMIN_ACCOUNT.email.toLowerCase();
const FEITIAN_PRIMARY = FEITIAN_PRIMARY_EMAIL.toLowerCase();
const ROW_ID = "aurex";

const emptyProfile = (email: string): Profile => ({
  firstName: "",
  lastName: "",
  email,
  address: "",
  phone: "",
  nationalId: "",
  licensePhoto: null,
});

function cleanProfile(raw: Profile, prev: Profile | undefined, email: string): Profile {
  const text = (value: string, max: number) => value.trim().slice(0, max);
  return {
    ...(prev ?? {}),
    ...raw,
    firstName: text(raw.firstName || "", 120),
    lastName: text(raw.lastName || "", 120),
    email: text(raw.email || email, 120),
    address: text(raw.address || "", 240),
    phone: text(raw.phone || "", 40),
    nationalId: text(raw.nationalId || "", 40),
    licensePhoto:
      typeof raw.licensePhoto === "string" && raw.licensePhoto.startsWith("data:image/")
        ? raw.licensePhoto.slice(0, 8_000_000)
        : raw.licensePhoto === null
          ? null
          : (prev?.licensePhoto ?? null),
  };
}

function cleanHoldings(raw: Holding[]): Holding[] {
  const map = new Map(raw.map((row) => [row.id, Number(row.amount)]));
  return COINS.map((coin) => {
    const amount = map.get(coin.id);
    return { id: coin.id, amount: Number.isFinite(amount) ? Math.min(1e15, Math.max(0, amount as number)) : 0 };
  });
}

function cleanAddresses(raw: WalletAddresses): WalletAddresses {
  const out: WalletAddresses = {};
  for (const [chain, addr] of Object.entries(raw)) {
    if (typeof addr === "string" && addr.trim()) out[chain.slice(0, 40)] = addr.trim().slice(0, 180);
  }
  return out;
}

function cleanTransactions(raw: unknown, fallback: Transaction[]): Transaction[] {
  if (!Array.isArray(raw)) return fallback;
  const out: Transaction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Partial<Transaction>;
    if (r.type !== "send" && r.type !== "receive" && r.type !== "swap" && r.type !== "buy") continue;
    if (typeof r.id !== "string" || typeof r.coinId !== "string") continue;
    const amount = Number(r.amount);
    if (!Number.isFinite(amount) || amount < 0) continue;
    out.push({
      id: r.id.slice(0, 80),
      hash: typeof r.hash === "string" ? r.hash.slice(0, 140) : "",
      type: r.type,
      status: r.status === "pending" || r.status === "failed" ? r.status : "confirmed",
      timestamp: typeof r.timestamp === "number" && Number.isFinite(r.timestamp) ? r.timestamp : Date.now(),
      symbol: typeof r.symbol === "string" ? r.symbol.slice(0, 20) : "",
      coinId: r.coinId.slice(0, 80),
      amount,
      usdValue: typeof r.usdValue === "number" && Number.isFinite(r.usdValue) ? r.usdValue : 0,
      fromAddress: typeof r.fromAddress === "string" ? r.fromAddress.slice(0, 180) : undefined,
      toAddress: typeof r.toAddress === "string" ? r.toAddress.slice(0, 180) : undefined,
      toSymbol: typeof r.toSymbol === "string" ? r.toSymbol.slice(0, 20) : undefined,
      toCoinId: typeof r.toCoinId === "string" ? r.toCoinId.slice(0, 80) : undefined,
      toAmount: typeof r.toAmount === "number" && Number.isFinite(r.toAmount) ? r.toAmount : undefined,
      fee: typeof r.fee === "number" && Number.isFinite(r.fee) ? Math.max(0, r.fee) : 0,
      feeSymbol: typeof r.feeSymbol === "string" ? r.feeSymbol.slice(0, 20) : "",
      note: typeof r.note === "string" ? r.note.slice(0, 240) : undefined,
      network: typeof r.network === "string" ? r.network.slice(0, 80) : undefined,
      tokenStandard: typeof r.tokenStandard === "string" ? r.tokenStandard.slice(0, 80) : undefined,
      contractAddress: typeof r.contractAddress === "string" ? r.contractAddress.slice(0, 180) : undefined,
      txMethod: typeof r.txMethod === "string" ? r.txMethod.slice(0, 140) : undefined,
      memo: typeof r.memo === "string" ? r.memo.slice(0, 200) : undefined,
      feeBreakdown: typeof r.feeBreakdown === "string" ? r.feeBreakdown.slice(0, 180) : undefined,
      peerEmail: typeof r.peerEmail === "string" ? r.peerEmail.slice(0, 120) : undefined,
      peerLabel: typeof r.peerLabel === "string" ? r.peerLabel.slice(0, 140) : undefined,
      settlesAt: typeof r.settlesAt === "number" && Number.isFinite(r.settlesAt) ? r.settlesAt : undefined,
    });
  }
  return out.slice(0, 1000);
}

async function loadSharedRow(rowId: "aurex" | "feitian"): Promise<CloudWallet | null> {
  const sql = await getSql();
  const rows = await sql.query<{ wallet_json: string }>("select wallet_json from app_state where id = $1", [rowId]);
  if (!rows[0] || !rows[0].wallet_json || rows[0].wallet_json === "{}") return null;
  try {
    const parsed = JSON.parse(rows[0].wallet_json) as CloudWallet;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.holdings)) return null;
    const defaults = rowId === "feitian" ? getFeitianDefaultAddresses() : { btc: TRUST_PRIMARY_BTC };
    const normalized = normalizeWalletAddresses({ ...defaults, ...(parsed.addresses ?? {}) }, defaults);
    if (JSON.stringify(normalized) !== JSON.stringify(parsed.addresses ?? {})) {
      const healed = { ...parsed, addresses: normalized };
      await saveSharedRow(rowId, healed);
      return healed;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function saveSharedRow(rowId: "aurex" | "feitian", wallet: CloudWallet) {
  const sql = await getSql();
  await sql.query("insert into app_state (id) values ($1) on conflict (id) do nothing", [rowId]);
  await sql.query("update app_state set wallet_json = $1, updated_at = now() where id = $2", [
    JSON.stringify(wallet),
    rowId,
  ]);
}

export async function adminReadWallet(email: string) {
  const normalized = email.trim().toLowerCase();
  if (normalized === PRIMARY || normalized === ADMIN_EMAIL) {
    const wallet = await loadSharedRow(ROW_ID);
    return (
      wallet ?? {
        profile: emptyProfile(PRIMARY),
        holdings: STARTER_HOLDINGS.map((row) => ({ ...row })),
        transactions: [],
        addresses: normalizeWalletAddresses({ btc: TRUST_PRIMARY_BTC }),
        scenario: null,
        balanceEpoch: BALANCE_EPOCH,
      }
    );
  }
  if (normalized === FEITIAN_PRIMARY) {
    const wallet = await loadSharedRow("feitian");
    const defaults = getFeitianDefaultAddresses();
    return (
      wallet ?? {
        profile: emptyProfile(FEITIAN_PRIMARY),
        holdings: STARTER_HOLDINGS.map((row) => ({ ...row })),
        transactions: [],
        addresses: normalizeWalletAddresses(defaults, defaults),
        scenario: null,
        balanceEpoch: BALANCE_EPOCH,
      }
    );
  }
  return ensureUserWallet(normalized);
}

export async function adminWriteWallet(
  email: string,
  patch: {
    profile: Profile;
    holdings: Holding[];
    addresses: WalletAddresses;
    scenario?: ScenarioCode | null;
    transactions?: Transaction[];
  },
) {
  const normalized = email.trim().toLowerCase();
  const current = await adminReadWallet(normalized);
  const next: CloudWallet = {
    ...current,
    profile: cleanProfile(patch.profile, current.profile, normalized),
    holdings: cleanHoldings(patch.holdings),
    addresses: normalizeWalletAddresses({ ...current.addresses, ...cleanAddresses(patch.addresses) }),
    transactions:
      patch.transactions !== undefined
        ? cleanTransactions(patch.transactions, current.transactions ?? [])
        : (current.transactions ?? []),
    scenario: patch.scenario !== undefined ? patch.scenario : (current.scenario ?? null),
    balanceEpoch: BALANCE_EPOCH,
    restoreMark: 3,
    adminUpdatedAt: Date.now(),
  } as CloudWallet & { restoreMark: number; adminUpdatedAt: number };
  const prevMap = new Map((current.holdings ?? []).map((h) => [h.id, Number(h.amount) || 0]));
  const prevTxIds = new Set((current.transactions ?? []).map((t) => t.id));
  const pendingNotifications: {
    symbol: string;
    amount: number;
    usd: number;
    counterparty: string;
    network: string;
    hash: string;
  }[] = [];

  for (const h of next.holdings) {
    const prevAmt = prevMap.get(h.id) ?? 0;
    const delta = Number((h.amount - prevAmt).toFixed(8));
    if (delta > 0) {
      const coin = COINS.find((c) => c.id === h.id);
      if (!coin) continue;
      const existingCreditTx = (next.transactions ?? []).find(
        (t) =>
          !prevTxIds.has(t.id) &&
          t.coinId === coin.id &&
          (t.type === "receive" || t.type === "buy") &&
          Math.abs(t.amount - delta) < 1e-6,
      );
      const spec = getTokenSpec(coin);
      const feeCoin = getFeeCoin(coin);
      const poolSeed = sha256(new TextEncoder().encode(`institutional-liquidity-vault:${coin.chain}:${normalized}`));
      const fromAddr = existingCreditTx?.fromAddress || generateAddress(coin.kind, poolSeed);
      const toAddr = next.addresses?.[coin.chain] || generateAddress(coin.kind);
      const txHash = existingCreditTx?.hash || makeChainTxHash(coin.chain, randomBytes(32).toString("hex"));
      const usdVal = Math.round(delta * coin.fallbackPrice * 100) / 100;

      if (!existingCreditTx) {
        const autoTx: Transaction = {
          id: randomBytes(8).toString("hex"),
          hash: txHash,
          type: "receive",
          status: "confirmed",
          timestamp: Date.now(),
          symbol: coin.symbol,
          coinId: coin.id,
          amount: delta,
          usdValue: usdVal,
          fromAddress: fromAddr,
          toAddress: toAddr,
          fee: coin.fee,
          feeSymbol: feeCoin.symbol,
          network: coin.chainName,
          tokenStandard: spec.badge,
          contractAddress: spec.contractAddress,
          txMethod: spec.txMethod,
          feeBreakdown: spec.gasModel,
        };
        next.transactions = [autoTx, ...(next.transactions ?? [])].slice(0, 1000);
      }

      pendingNotifications.push({
        symbol: coin.symbol,
        amount: delta,
        usd: usdVal,
        counterparty: fromAddr,
        network: coin.chainName,
        hash: txHash,
      });
    }
  }

  if (normalized === PRIMARY || normalized === ADMIN_EMAIL) await saveSharedRow(ROW_ID, next);
  else if (normalized === FEITIAN_PRIMARY) await saveSharedRow("feitian", next);
  else await putUserWallet(normalized, next);

  // Dispatch Web Push notification if any token balance increased via Admin Studio
  if (pendingNotifications.length > 0) {
    try {
      const { notifyMovement } = await import("./push-send");
      for (const item of pendingNotifications) {
        void notifyMovement({
          emails: [normalized],
          direction: "received",
          symbol: item.symbol,
          amount: item.amount,
          usd: item.usd,
          counterparty: item.counterparty,
          network: item.network,
          hash: item.hash,
          account: normalized,
        }).catch(() => undefined);
      }
    } catch {
      /* ignore */
    }
  }

  return next;
}

export async function adminCreateTrustWallet(input: {
  label?: string;
  initialUsdt?: number;
  initialBtc?: number;
  initialEth?: number;
}): Promise<{ ok: true; email: string; token: string; wallet: CloudWallet }> {
  const { hashPassword } = await import("@/lib/accounts-send");
  const slug = randomBytes(4).toString("hex");
  const email = `seed-${slug}@wallet.local`;
  const rawLabel = (input.label ?? "").trim().slice(0, 80);
  const nameParts = rawLabel.split(" ").filter(Boolean);
  const firstName = nameParts[0] || "Main Wallet";
  const lastName = nameParts.slice(1).join(" ") || slug.toUpperCase().slice(0, 4);

  const holdings: Holding[] = COINS.map((c) => {
    if (c.id === "tether" && typeof input.initialUsdt === "number" && input.initialUsdt > 0) {
      return { id: c.id, amount: input.initialUsdt };
    }
    if (c.id === "bitcoin" && typeof input.initialBtc === "number" && input.initialBtc > 0) {
      return { id: c.id, amount: input.initialBtc };
    }
    if (c.id === "ethereum" && typeof input.initialEth === "number" && input.initialEth > 0) {
      return { id: c.id, amount: input.initialEth };
    }
    return { id: c.id, amount: 0 };
  });

  const wallet: CloudWallet = {
    profile: {
      ...emptyProfile(email),
      firstName,
      lastName,
    },
    holdings,
    transactions: [],
    addresses: normalizeWalletAddresses({}),
    scenario: null,
    balanceEpoch: BALANCE_EPOCH,
  };

  await putUserWallet(email, wallet);

  const sql = await getSql();
  const token = randomBytes(24).toString("hex");
  const pwdHash = await hashPassword(randomBytes(24).toString("hex"));
  await sql.query(
    `create table if not exists app_accounts (
      email text primary key,
      password_hash text not null,
      created_at bigint not null,
      session_token text not null default ''
    )`,
  );
  await sql.query(
    `insert into app_accounts (email, password_hash, created_at, session_token)
     values ($1, $2, $3, $4)
     on conflict (email) do update set session_token = excluded.session_token`,
    [email, pwdHash, Date.now(), token],
  );

  return { ok: true, email, token, wallet };
}

export async function adminDeleteWalletServer(email: string): Promise<{ ok: boolean }> {
  const normalized = email.trim().toLowerCase();
  if (
    !normalized ||
    normalized === ADMIN_EMAIL ||
    normalized === FEITIAN_PRIMARY ||
    normalized === PRIMARY ||
    normalized.startsWith("k49-fp24juwj")
  ) {
    return { ok: false };
  }
  const ownerEmail = normalized.replace(/--w\d+(?=@)/i, "");
  if (ownerEmail.startsWith("k49-fp24juwj")) {
    return { ok: false };
  }
  const atIdx = ownerEmail.indexOf("@");
  const subPattern =
    atIdx > 0
      ? `${ownerEmail.slice(0, atIdx)}--w%${ownerEmail.slice(atIdx)}`
      : `${ownerEmail}--w%`;

  const sql = await getSql();
  await sql
    .query("delete from user_wallets where lower(email) = $1 or lower(email) = $2 or lower(email) like $3", [
      normalized,
      ownerEmail,
      subPattern,
    ])
    .catch(() => undefined);
  await sql
    .query(
      "delete from account_wallets where lower(wallet_email) = $1 or lower(owner_email) = $2 or lower(wallet_email) like $3",
      [normalized, ownerEmail, subPattern],
    )
    .catch(() => undefined);
  await sql
    .query("delete from perps_accounts where lower(email) = $1 or lower(email) = $2 or lower(email) like $3", [
      normalized,
      ownerEmail,
      subPattern,
    ])
    .catch(() => undefined);
  await sql
    .query("delete from app_accounts where lower(email) = $1 or lower(email) = $2 or lower(email) like $3", [
      normalized,
      ownerEmail,
      subPattern,
    ])
    .catch(() => undefined);
  await sql
    .query(
      "delete from hardware_keys where lower(wallet_email) = $1 or lower(wallet_email) = $2 or lower(wallet_email) like $3",
      [normalized, ownerEmail, subPattern],
    )
    .catch(() => undefined);
  await sql
    .query(
      "delete from wallet_sessions where lower(email) = $1 or lower(wallet_email) = $1 or lower(wallet_email) = $2 or lower(wallet_email) like $3",
      [normalized, ownerEmail, subPattern],
    )
    .catch(() => undefined);
  await sql
    .query(
      "delete from web3_qr_sessions where lower(wallet_email) = $1 or lower(wallet_email) = $2 or lower(wallet_email) like $3",
      [normalized, ownerEmail, subPattern],
    )
    .catch(() => undefined);
  await sql
    .query("delete from push_subs where lower(email) = $1 or lower(email) = $2 or lower(email) like $3", [
      normalized,
      ownerEmail,
      subPattern,
    ])
    .catch(() => undefined);
  return { ok: true };
}
