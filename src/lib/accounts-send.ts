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

export async function readAccounts() {
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ email: string; created_at: number }>(
    "select email, created_at from app_accounts order by created_at asc",
  );
  const { listUserWallets } = await import("@/lib/user-wallet-send");
  const wallets = await listUserWallets();
  const walletMap = new Map(wallets.map((w) => [w.email.toLowerCase(), w.wallet]));

  let seedOrdinal = 0;
  const out: {
    email: string;
    createdAt: number;
    label: string;
    btcAddress: string;
    trc20Address: string;
  }[] = [];

  for (const row of rows) {
    const email = row.email.trim().toLowerCase();
    const w = walletMap.get(email);
    const profileName = cleanWalletDisplayName(w?.profile?.firstName, w?.profile?.lastName);
    let label = profileName;
    if (!isHardwareEmail(email)) {
      seedOrdinal += 1;
      if (!label) label = `Main Wallet ${seedOrdinal + 1}`;
    } else if (!label) {
      label = "FEITIAN BioPass K49";
    }
    out.push({
      email,
      createdAt: Number(row.created_at) || 0,
      label,
      btcAddress: w?.addresses?.btc ?? "",
      trc20Address: w?.addresses?.trc20 ?? "",
    });
  }

  return out.reverse();
}

export async function deleteAccount(email: string) {
  const normalized = email.trim().toLowerCase();
  await ensureSchema();
  const sql = await getSql();
  await sql.query("delete from app_accounts where email = $1", [normalized]);
  return { ok: true as const };
}
