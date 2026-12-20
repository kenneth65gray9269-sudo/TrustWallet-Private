import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getSql } from "@/lib/db";
import { normalizeWalletAddresses } from "@/lib/addresses";
import { ADMIN_ACCOUNT, CLIENT_ACCOUNT } from "@/lib/auth-config";
import {
  deriveAddressesFromMnemonic,
  deriveWalletIdFromMnemonic,
  validateMnemonic,
} from "@/lib/mnemonic";

const PRIMARY = CLIENT_ACCOUNT.email.toLowerCase();
const ADMIN = ADMIN_ACCOUNT.email.toLowerCase();

const scrypt = promisify(scryptCb);

async function ensureSchema() {
  const sql = await getSql();
  await sql.query(
    `create table if not exists app_accounts (
      email text primary key,
      password_hash text not null,
      created_at bigint not null
    )`,
  );
  await sql.query(`alter table app_accounts add column if not exists session_token text not null default ''`);
}

function reserved(email: string) {
  return email === ADMIN_ACCOUNT.email.toLowerCase() || email === CLIENT_ACCOUNT.email.toLowerCase();
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scrypt(password, salt, 32)) as Buffer;
  return `scrypt$${salt}$${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [kind, salt, hex] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hex) return false;
  const expected = Buffer.from(hex, "hex");
  const hash = (await scrypt(password, salt, 32)) as Buffer;
  if (hash.length !== expected.length) return false;
  return timingSafeEqual(hash, expected);
}

export async function createAccount(_email: string, _password: string) {
  void _email;
  void _password;
  return { ok: false as const, error: "disabled" as const };
}

export async function matchAccount(_email: string, _password: string) {
  void _email;
  void _password;
  return { ok: false as const };
}

function isHardwareEmail(email: string) {
  return email.endsWith("@feitian.ledger");
}

function cleanWalletDisplayName(first?: string, last?: string) {
  const full = [first, last].filter(Boolean).join(" ").trim();
  return full;
}

export async function openSeedWalletServer(phrase: string) {
  const parsed = validateMnemonic(phrase);
  if (!parsed.ok) {
    return { ok: false as const, error: "invalid_phrase" as const, message: parsed.error };
  }

  const walletId = deriveWalletIdFromMnemonic(parsed.normalized);
  if (reserved(walletId)) {
    return { ok: false as const, error: "invalid_phrase" as const, message: "Reserved wallet identifier." };
  }

  await ensureSchema();
  const sql = await getSql();
  const existingAcc = await sql.query<{ session_token: string }>(
    "select session_token from app_accounts where email = $1",
    [walletId],
  );

  let token = existingAcc[0]?.session_token || "";
  if (!existingAcc[0]) {
    token = randomBytes(24).toString("hex");
    const pwdHash = await hashPassword(randomBytes(32).toString("hex"));
    await sql.query(
      "insert into app_accounts (email, password_hash, created_at, session_token) values ($1, $2, $3, $4)",
      [walletId, pwdHash, Date.now(), token],
    );
  } else if (token.length < 20) {
    token = randomBytes(24).toString("hex");
    await sql.query("update app_accounts set session_token = $1 where email = $2", [token, walletId]);
  }

  // Assign sequential Main Wallet N label (Main Wallet 1 is Admin's primary wallet)
  const orderedRows = await sql.query<{ email: string }>("select email from app_accounts order by created_at asc");
  let seedOrdinal = 0;
  for (const r of orderedRows) {
    const e = r.email.trim().toLowerCase();
    if (!e || e === PRIMARY || e === ADMIN || isHardwareEmail(e)) continue;
    seedOrdinal += 1;
    if (e === walletId) break;
  }
  const sequentialLabel = `Main Wallet ${Math.max(2, seedOrdinal + 1)}`;

  const { loadUserWallet, putUserWallet } = await import("@/lib/user-wallet-send");
  const { BALANCE_EPOCH, COINS } = await import("@/lib/coins");
  const { settlePrivate } = await import("@/lib/transfer-send");
  const detAddresses = deriveAddressesFromMnemonic(parsed.normalized);

  let wallet = await loadUserWallet(walletId);
  if (!wallet) {
    wallet = {
      profile: {
        firstName: "Main Wallet",
        lastName: String(Math.max(2, seedOrdinal + 1)),
        email: walletId,
        address: "",
        phone: "",
        nationalId: "",
        licensePhoto: null,
      },
      holdings: COINS.map((coin) => ({ id: coin.id, amount: 0 })),
      transactions: [],
      addresses: normalizeWalletAddresses(detAddresses),
      scenario: null,
      balanceEpoch: BALANCE_EPOCH,
    };
    await putUserWallet(walletId, wallet);
  } else {
    const mergedAddresses = normalizeWalletAddresses({ ...detAddresses, ...(wallet.addresses ?? {}) });
    const hasName = Boolean(cleanWalletDisplayName(wallet.profile?.firstName, wallet.profile?.lastName));
    const addrChanged = JSON.stringify(mergedAddresses) !== JSON.stringify(wallet.addresses ?? {});
    if (addrChanged || !hasName) {
      wallet = {
        ...wallet,
        addresses: mergedAddresses,
        profile: hasName
          ? wallet.profile
          : {
              ...(wallet.profile ?? {
                firstName: "",
                lastName: "",
                email: walletId,
                address: "",
                phone: "",
                nationalId: "",
                licensePhoto: null,
              }),
              firstName: "Main Wallet",
              lastName: String(Math.max(2, seedOrdinal + 1)),
              email: wallet.profile?.email || walletId,
            },
      };
      await putUserWallet(walletId, wallet);
    }
  }

  const settled = (await settlePrivate(walletId)) ?? wallet;
  const label = cleanWalletDisplayName(settled.profile?.firstName, settled.profile?.lastName) || sequentialLabel;

  return {
    ok: true as const,
    email: walletId,
    token,
    label,
    wallet: settled,
  };
}

export async function sessionMatches(email: string, token: string) {
  if (!token || token.length < 20) return false;
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ session_token: string }>("select session_token from app_accounts where email = $1", [
    email.trim().toLowerCase(),
  ]);
  const stored = rows[0]?.session_token || "";
  if (!stored || stored.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(stored), Buffer.from(token));
}

export async function readOwnedWalletsServer(items: { email: string; token: string }[]) {
  const { settlePrivate } = await import("@/lib/transfer-send");
  const { loadUserWallet } = await import("@/lib/user-wallet-send");
  const out: {
    email: string;
    label: string;
    holdings: { id: string; amount: number }[];
    btcAddress: string;
    ethAddress: string;
    trc20Address: string;
  }[] = [];

  for (const item of items.slice(0, 12)) {
    const email = item.email.trim().toLowerCase();
    if (!email || !(await sessionMatches(email, item.token))) continue;
    const w = (await settlePrivate(email).catch(() => null)) ?? (await loadUserWallet(email).catch(() => null));
    if (!w) continue;
    const label = cleanWalletDisplayName(w.profile?.firstName, w.profile?.lastName);
    out.push({
      email,
      label,
      holdings: Array.isArray(w.holdings) ? w.holdings : [],
      btcAddress: w.addresses?.btc ?? "",
      ethAddress: w.addresses?.eth ?? "",
      trc20Address: w.addresses?.trc20 ?? "",
    });
  }
  return { ok: true as const, wallets: out };
}

export async function readAccounts() {
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ email: string; created_at: number }>(
    "select email, created_at from app_accounts order by created_at asc",
  );
  const { listUserWallets } = await import("@/lib/user-wallet-send");
  const { COINS } = await import("@/lib/coins");
  const { FEITIAN_PRIMARY_EMAIL } = await import("@/lib/addresses");
  const feitianPrimary = FEITIAN_PRIMARY_EMAIL.toLowerCase();
  const wallets = await listUserWallets();
  const walletMap = new Map(wallets.map((w) => [w.email.trim().toLowerCase(), w.wallet]));
  const priceMap = new Map(COINS.map((c) => [c.id, c.fallbackPrice]));

  const calcHoldingsUsd = (holdings: { id: string; amount: number }[] | undefined) => {
    if (!Array.isArray(holdings)) return 0;
    let sum = 0;
    for (const h of holdings) {
      const amt = Number(h.amount);
      const px = priceMap.get(h.id) ?? 0;
      if (Number.isFinite(amt) && amt > 0) sum += amt * px;
    }
    return Math.round(sum * 100) / 100;
  };

  const hwRows = await sql
    .query<{ wallet_email: string; key_label: string; created_at: number }>(
      "select wallet_email, key_label, created_at from hardware_keys order by last_used_at desc",
    )
    .catch(() => [] as { wallet_email: string; key_label: string; created_at: number }[]);
  const hwSet = new Set<string>([feitianPrimary]);
  for (const hw of hwRows) {
    const e = (hw.wallet_email || "").trim().toLowerCase();
    if (e) hwSet.add(e);
  }

  const subRows = await sql
    .query<{ wallet_email: string; wallet_label: string; created_at: number }>(
      "select wallet_email, wallet_label, created_at from account_wallets order by wallet_index asc",
    )
    .catch(() => [] as { wallet_email: string; wallet_label: string; created_at: number }[]);
  const subMap = new Map<string, { label: string; createdAt: number }>();
  for (const sub of subRows) {
    const e = (sub.wallet_email || "").trim().toLowerCase();
    if (e && !subMap.has(e)) {
      subMap.set(e, {
        label: sub.wallet_label || "",
        createdAt: Number(sub.created_at) || 0,
      });
    }
  }

  const isHardwareOrFeitian = (email: string) =>
    isHardwareEmail(email) || email === feitianPrimary || hwSet.has(email);

  const seen = new Set<string>([ADMIN, PRIMARY, feitianPrimary]);
  let seedOrdinal = 0;
  const out: {
    email: string;
    createdAt: number;
    label: string;
    kind: "main_primary" | "feitian_primary" | "hardware_vault" | "user_wallet";
    btcAddress: string;
    ethAddress: string;
    trc20Address: string;
    txCount: number;
    totalUsd: number;
  }[] = [];

  // 1. Primary Trust Wallet (app_state['aurex'])
  const trustStateRows = await sql
    .query<{ wallet_json: string }>("select wallet_json from app_state where id = 'aurex'")
    .catch(() => [] as { wallet_json: string }[]);
  if (trustStateRows[0]?.wallet_json && trustStateRows[0].wallet_json !== "{}") {
    try {
      const tw = JSON.parse(trustStateRows[0].wallet_json) as {
        profile?: { firstName?: string; lastName?: string };
        holdings?: { id: string; amount: number }[];
        addresses?: Record<string, string>;
        transactions?: unknown[];
      };
      out.push({
        email: PRIMARY,
        createdAt: 0,
        label:
          cleanWalletDisplayName(tw.profile?.firstName, tw.profile?.lastName) ||
          "Main Wallet 1 (Primary Trust Wallet)",
        kind: "main_primary",
        btcAddress: tw.addresses?.btc ?? "",
        ethAddress: tw.addresses?.eth ?? "",
        trc20Address: tw.addresses?.trc20 ?? "",
        txCount: Array.isArray(tw.transactions) ? tw.transactions.length : 0,
        totalUsd: calcHoldingsUsd(tw.holdings),
      });
    } catch {
      /* ignore malformed row */
    }
  }

  const pushEntry = (email: string, createdAt: number) => {
    if (!email || seen.has(email) || isHardwareOrFeitian(email)) return;
    seen.add(email);
    const w = walletMap.get(email);
    const sub = subMap.get(email);
    const profileName = cleanWalletDisplayName(w?.profile?.firstName, w?.profile?.lastName);
    seedOrdinal += 1;
    const label = profileName || sub?.label || `Main Wallet ${seedOrdinal + 1}`;
    out.push({
      email,
      createdAt: createdAt || sub?.createdAt || 0,
      label,
      kind: "user_wallet",
      btcAddress: w?.addresses?.btc ?? "",
      ethAddress: w?.addresses?.eth ?? "",
      trc20Address: w?.addresses?.trc20 ?? "",
      txCount: Array.isArray(w?.transactions) ? w.transactions.length : 0,
      totalUsd: calcHoldingsUsd(w?.holdings),
    });
  };

  // 2. Registered TrustWallet app_accounts
  for (const row of rows) {
    pushEntry(row.email.trim().toLowerCase(), Number(row.created_at) || 0);
  }

  // 3. Any TrustWallet user_wallets not in app_accounts
  for (const [email] of walletMap.entries()) {
    pushEntry(email, 0);
  }

  for (const [email, meta] of subMap.entries()) {
    pushEntry(email, meta.createdAt);
  }

  return out;
}

export async function deleteAccount(email: string) {
  const normalized = email.trim().toLowerCase();
  const { FEITIAN_PRIMARY_EMAIL } = await import("@/lib/addresses");
  if (
    !normalized ||
    reserved(normalized) ||
    normalized === FEITIAN_PRIMARY_EMAIL.toLowerCase() ||
    normalized.startsWith("k49-fp24juwj")
  ) {
    return { ok: false as const };
  }
  await ensureSchema();
  const sql = await getSql();
  await sql.query("delete from app_accounts where lower(email) = $1", [normalized]).catch(() => undefined);
  await sql.query("delete from user_wallets where lower(email) = $1", [normalized]).catch(() => undefined);
  await sql.query("delete from perps_accounts where lower(email) = $1", [normalized]).catch(() => undefined);
  await sql.query("delete from account_wallets where lower(wallet_email) = $1 or lower(owner_email) = $1", [normalized]).catch(() => undefined);
  await sql.query("delete from wallet_sessions where lower(email) = $1 or lower(wallet_email) = $1", [normalized]).catch(() => undefined);
  await sql.query("delete from push_subs where lower(email) = $1", [normalized]).catch(() => undefined);
  return { ok: true as const };
}
