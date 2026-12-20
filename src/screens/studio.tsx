import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, Check, Copy, ExternalLink, Loader2, Plus, RefreshCw, RotateCcw, Save, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CoinIcon } from "@/components/coin-icon";
import { LogoWord } from "@/components/logo";
import { PageBack } from "@/components/page-back";
import { COINS, STARTER_HOLDINGS, getCoin, makeChainTxHash } from "@/lib/coins";
import { readImageFile } from "@/lib/image-file";
import { SITE_TEXT_FIELDS, useSite, type SiteContent } from "@/lib/site-store";
import { ADMIN_ACCOUNT, CLIENT_ACCOUNT } from "@/lib/auth-config";
import { WALLET_CODES, generateAddress } from "@/lib/addresses";
import { createAdminTrustWallet, loadAdminWallet, saveAdminWallet } from "@/lib/admin-wallet";
import { markSessionUnlocked } from "@/lib/device-lock";
import {
  ensureWalletAddresses,
  holdingAmount,
  useWallet,
  type Holding,
  type Profile,
  type Transaction,
  type TxStatus,
  type TxType,
} from "@/lib/store";
import { formatAmount, formatDuration, formatUsdFull, randomHex, shortAddress } from "@/lib/format";
import { adminProof } from "@/lib/admin-proof";
import { sendAdminNotice, sendAdminUserNotice, notifyWalletMove } from "@/lib/push";
import { LiveBoard } from "@/components/live-board";
import { saveCloudNow, useCloud } from "@/lib/cloud-sync";
import { listAccounts, removeAccount } from "@/lib/accounts";

type Tab = "live" | "accounts" | "balances" | "profile" | "brand" | "pages" | "images" | "notify";

interface AccountSummaryRow {
  email: string;
  createdAt: number;
  label?: string;
  kind?: "main_primary" | "feitian_primary" | "hardware_vault" | "user_wallet";
  btcAddress?: string;
  ethAddress?: string;
  trc20Address?: string;
  txCount?: number;
  totalUsd?: number;
}

function Field({
  label,
  value,
  onChange,
  onBlur,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  multiline?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between gap-2">
        <Label>{label}</Label>
        {value ? (
          <button
            type="button"
            className="text-xs text-muted hover:text-foreground"
            onClick={() => {
              onChange("");
              if (onBlur) queueMicrotask(onBlur);
            }}
          >
            Clear
          </button>
        ) : null}
      </span>
      {multiline ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          rows={3}
          className="w-full rounded-md bg-input px-3 py-2 text-sm text-foreground shadow-border outline-none focus-visible:shadow-[0_0_0_1px_var(--color-primary)]"
        />
      ) : (
        <Input value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
      )}
    </div>
  );
}

function ImagePick({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      onChange(await readImageFile(file));
      toast.success("Image saved");
    } catch {
      toast.error("Could not read that image");
    }
  }
  return (
    <div>
      <Label>{label}</Label>
      {value ? (
        <img src={value} alt="" className="mt-2 max-h-40 w-full rounded-lg bg-card object-contain" />
      ) : (
        <p className="mt-2 text-xs text-muted">No image yet — default artwork is used.</p>
      )}
      <div className="mt-2 flex gap-2">
        <label className="inline-flex h-10 cursor-pointer items-center rounded-md bg-card px-3 text-sm shadow-border">
          Upload
          <input type="file" accept="image/*" className="hidden" onChange={(e) => void onFile(e)} />
        </label>
        {value ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function TextGroup({
  group,
  fields,
  site,
  set,
}: {
  group: string;
  fields: typeof SITE_TEXT_FIELDS;
  site: SiteContent;
  set: <K extends keyof SiteContent>(key: K, value: SiteContent[K]) => void;
}) {
  const rows = fields.filter((f) => f.group === group);
  if (!rows.length) return null;
  return (
    <section className="grid gap-3">
      <h2 className="font-display text-lg font-semibold">{group}</h2>
      {rows.map((f) => (
        <Field
          key={f.key}
          label={f.label}
          value={String(site[f.key] ?? "")}
          multiline={f.multiline}
          onChange={(v) => set(f.key, v as SiteContent[typeof f.key])}
        />
      ))}
    </section>
  );
}

export function StudioScreen() {
  const primary = CLIENT_ACCOUNT.email.toLowerCase();
  const [tab, setTab] = useState<Tab>("accounts");
  const [query, setQuery] = useState("");
  const site = useSite();
  const patch = useSite((s) => s.patch);
  const reset = useSite((s) => s.reset);
  const cloudPhase = useCloud((s) => s.phase);
  const lastSaved = useCloud((s) => s.lastSaved);

  const [accounts, setAccounts] = useState<AccountSummaryRow[]>([]);
  const [selectedEmail, setSelectedEmail] = useState<string>(primary);
  const [editorInitialSection, setEditorInitialSection] = useState<WalletSection>("balances");
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [creatingWallet, setCreatingWallet] = useState(false);
  const [newWalletLabel, setNewWalletLabel] = useState("");

  async function refreshAccounts() {
    setLoadingAccounts(true);
    try {
      const res = await listAccounts({ data: { proof: adminProof() } });
      if (res.ok) {
        setAccounts(res.accounts);
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingAccounts(false);
    }
  }

  useEffect(() => {
    void refreshAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allWallets: AccountSummaryRow[] = useMemo(() => {
    const hasPrimary = accounts.some((a) => a.email.toLowerCase() === primary);
    if (hasPrimary) return accounts;
    return [
      {
        email: primary,
        createdAt: 0,
        label: "Main Wallet 1 (Primary Trust Wallet)",
        kind: "main_primary",
        btcAddress: "",
        ethAddress: "",
        trc20Address: "",
        txCount: 0,
        totalUsd: 0,
      },
      ...accounts,
    ];
  }, [primary, accounts]);

  function set<K extends keyof SiteContent>(key: K, value: SiteContent[K]) {
    patch({ [key]: value });
    saveCloudNow();
  }

  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) return [];
    return SITE_TEXT_FIELDS.filter((f) => {
      const val = String(site[f.key] ?? "").toLowerCase();
      return f.label.toLowerCase().includes(q) || f.group.toLowerCase().includes(q) || val.includes(q);
    });
  }, [q, site]);

  const tabs: { id: Tab; label: string }[] = [
    { id: "accounts", label: `All Wallets (${allWallets.length})` },
    { id: "balances", label: "20 Token Balances" },
    { id: "profile", label: "User Profile & KYC" },
    { id: "brand", label: "Brand" },
    { id: "pages", label: "Page text" },
    { id: "images", label: "Images" },
    { id: "notify", label: "Push Alerts" },
    { id: "live", label: "Live Sessions" },
  ];

  const brandGroups = ["Brand"];
  const pageGroups = ["Login + inner pages", "Security cards + footer"];

  const wideLayout = !q && (tab === "live" || tab === "accounts" || tab === "balances");

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="sticky top-[var(--safe-top)] z-20 flex h-14 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <PageBack to="/wallet" />
          <LogoWord />
        </div>
        <div className="flex items-center gap-3 text-sm">
          <Link to="/wallet" className="text-muted hover:text-foreground">
            Wallet
          </Link>
          <Link to="/" className="text-muted hover:text-foreground">
            Site
          </Link>
        </div>
      </header>

      <div className={wideLayout ? "mx-auto max-w-6xl px-4 py-6" : "mx-auto max-w-3xl px-4 py-8"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold">Control Studio</h1>
            <p className="mt-1 text-sm text-muted">
              {tab === "live" && !q
                ? "Every open session, page, and action on the platform."
                : cloudPhase === "local"
                  ? "Offline cache active — reconnect to sync with PostgreSQL."
                  : lastSaved
                    ? "Live instant sync active — edits save immediately to PostgreSQL and push to user wallets in ~1.5s."
                    : "Every token, profile, address, transaction, and platform edit saves immediately across all devices."}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshAccounts()}
            disabled={loadingAccounts}
            className="gap-1.5"
          >
            <RefreshCw className={`size-3.5 ${loadingAccounts ? "animate-spin" : ""}`} />
            <span>Refresh Wallets ({allWallets.length})</span>
          </Button>
        </div>

        {tab === "live" && !q ? null : (
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search all platform text fields…"
            className="mt-5"
          />
        )}

        {q ? (
          <div className="mt-6 grid gap-4">
            {matches.length === 0 ? (
              <p className="text-sm text-muted">No matching fields.</p>
            ) : (
              matches.map((f) => (
                <Field
                  key={f.key}
                  label={`${f.group} · ${f.label}`}
                  value={String(site[f.key] ?? "")}
                  multiline={f.multiline}
                  onChange={(v) => set(f.key, v as SiteContent[typeof f.key])}
                />
              ))
            )}
          </div>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap gap-2">
              {tabs.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  onClick={() => setTab(x.id)}
                  className={
                    tab === x.id
                      ? "h-10 rounded-full bg-foreground px-4 text-sm font-medium text-background"
                      : "h-10 rounded-full px-4 text-sm text-muted shadow-border hover:text-foreground"
                  }
                >
                  {x.label}
                </button>
              ))}
            </div>

            {/* Shared Target User Selector for Accounts / Balances / Profile */}
            {tab === "accounts" || tab === "balances" || tab === "profile" ? (
              <div className="mt-6 rounded-2xl bg-card p-4 shadow-border">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold tracking-wider text-primary uppercase">
                      Active Target User Wallet
                    </p>
                    <p className="text-xs text-muted">
                      Select any user wallet below to inspect and modify all 20 tokens, profile, 17 chain addresses, and transactions in real time.
                    </p>
                  </div>
                  <select
                    value={selectedEmail}
                    onChange={(e) => setSelectedEmail(e.target.value)}
                    className="h-10 min-w-[16rem] rounded-lg bg-input px-3 text-xs font-medium text-foreground shadow-border"
                  >
                    {allWallets.map((w, idx) => (
                      <option key={w.email} value={w.email}>
                        {w.label || `Wallet ${idx + 1}`} — {w.email}
                      </option>
                    ))}
                  </select>
                </div>

                {tab === "accounts" ? (
                  <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-background/70 p-3 shadow-border">
                    <Input
                      value={newWalletLabel}
                      onChange={(e) => setNewWalletLabel(e.target.value)}
                      placeholder="New Trust Wallet user name / label (e.g. Main Wallet 4)"
                      className="h-9 flex-1 text-xs"
                    />
                    <Button
                      type="button"
                      variant="solid"
                      size="sm"
                      disabled={creatingWallet}
                      onClick={async () => {
                        setCreatingWallet(true);
                        try {
                          const res = await createAdminTrustWallet({
                            data: {
                              proof: adminProof(),
                              label: newWalletLabel.trim() || undefined,
                            },
                          });
                          setNewWalletLabel("");
                          await refreshAccounts();
                          setSelectedEmail(res.email);
                          setEditorInitialSection("balances");
                          toast.success(`Created new Trust Wallet user: ${res.email}`);
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Could not create wallet");
                        } finally {
                          setCreatingWallet(false);
                        }
                      }}
                      className="gap-1.5"
                    >
                      {creatingWallet ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                      <span>Create New Trust Wallet User</span>
                    </Button>
                  </div>
                ) : null}

                {tab === "accounts" ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {allWallets.map((row, idx) => {
                      const active = row.email === selectedEmail;
                      const isProtected =
                        row.email === primary || row.email === ADMIN_ACCOUNT.email.toLowerCase();
                      return (
                        <div
                          key={row.email}
                          onClick={() => {
                            setSelectedEmail(row.email);
                            setEditorInitialSection("balances");
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              setSelectedEmail(row.email);
                              setEditorInitialSection("balances");
                            }
                          }}
                          className={`flex flex-col justify-between rounded-2xl p-3.5 text-start transition-all ${
                            active
                              ? "bg-primary/12 ring-2 ring-primary"
                              : "bg-background/60 shadow-border hover:bg-background"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-semibold text-foreground">
                                {row.label || `Main Wallet ${idx + 1}`}
                              </span>
                              <span className="shrink-0 rounded-full bg-card px-2 py-0.5 font-mono text-[10px] font-semibold text-primary shadow-border">
                                {row.email === primary ? "Primary Trust Wallet" : "Trust Seed Wallet"}
                              </span>
                            </div>

                            <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px]">
                              <span className="truncate text-muted">{row.email}</span>
                              <span className="shrink-0 font-bold text-[#28c780]">
                                {formatUsdFull(row.totalUsd ?? 0)}
                              </span>
                            </div>

                            <div className="mt-2 space-y-0.5 font-mono text-[10px] text-muted">
                              <p className="truncate">
                                BTC: {row.btcAddress ? shortAddress(row.btcAddress, 6, 5) : "—"}
                              </p>
                              <p className="truncate">
                                ETH: {row.ethAddress ? shortAddress(row.ethAddress, 6, 5) : "—"}
                              </p>
                              <p className="truncate">
                                TRC20: {row.trc20Address ? shortAddress(row.trc20Address, 6, 5) : "—"}
                              </p>
                            </div>
                          </div>

                          <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-border pt-2.5">
                            <span className="font-mono text-[10px] text-muted">
                              {typeof row.txCount === "number" ? `${row.txCount} txs` : "0 txs"}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-lg bg-primary/15 px-2 py-1 font-mono text-[10px] font-semibold text-primary hover:bg-primary/25"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedEmail(row.email);
                                  setEditorInitialSection("notify_user");
                                }}
                              >
                                <Bell className="size-3" />
                                <span>Notify User</span>
                              </button>
                              {!isProtected ? (
                                <button
                                  type="button"
                                  className="rounded-lg bg-danger/15 px-2 py-1 font-mono text-[10px] font-semibold text-danger hover:bg-danger/25"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void removeAccount({
                                      data: { proof: adminProof(), email: row.email },
                                    }).then(() => {
                                      if (selectedEmail === row.email) setSelectedEmail(primary);
                                      void refreshAccounts();
                                      toast.success("Trust Wallet user account removed");
                                    });
                                  }}
                                >
                                  Remove
                                </button>
                              ) : (
                                <span className="text-[10px] font-medium text-primary">Protected</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === "accounts" ? (
              <AccountEditor
                key={`${selectedEmail}-${editorInitialSection}`}
                email={selectedEmail}
                initialSection={editorInitialSection}
                showSectionTabs
                onSaved={() => void refreshAccounts()}
              />
            ) : null}

            {tab === "balances" ? (
              <AccountEditor
                key={`bal-${selectedEmail}`}
                email={selectedEmail}
                initialSection="balances"
                showSectionTabs={false}
                onSaved={() => void refreshAccounts()}
              />
            ) : null}

            {tab === "profile" ? (
              <AccountEditor
                key={`prof-${selectedEmail}`}
                email={selectedEmail}
                initialSection="profile"
                showSectionTabs={false}
                onSaved={() => void refreshAccounts()}
              />
            ) : null}

            {tab === "live" ? <LiveBoard /> : null}

            {tab === "brand" ? (
              <div className="mt-8 grid gap-6">
                {brandGroups.map((g) => (
                  <TextGroup key={g} group={g} fields={SITE_TEXT_FIELDS} site={site} set={set} />
                ))}
                <ImagePick label="Logo" value={site.logo} onChange={(v) => set("logo", v)} />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    reset();
                    saveCloudNow();
                    toast.success("Brand & page text reset to defaults");
                  }}
                >
                  Reset brand & page text to defaults
                </Button>
              </div>
            ) : null}

            {tab === "pages" ? (
              <div className="mt-8 grid gap-6">
                {pageGroups.map((g) => (
                  <TextGroup key={g} group={g} fields={SITE_TEXT_FIELDS} site={site} set={set} />
                ))}
              </div>
            ) : null}

            {tab === "images" ? (
              <div className="mt-8 grid gap-8">
                <ImagePick label="Logo" value={site.logo} onChange={(v) => set("logo", v)} />
                <ImagePick
                  label="Security page photo"
                  value={site.securityImage}
                  onChange={(v) => set("securityImage", v)}
                />
              </div>
            ) : null}

            {tab === "notify" ? <NotifyComposer wallets={allWallets} /> : null}
          </>
        )}
      </div>
    </div>
  );
}

type WalletSection = "balances" | "profile" | "addresses" | "transactions" | "notify_user";

function AccountEditor({
  email,
  initialSection,
  showSectionTabs,
  onSaved,
}: {
  email: string;
  initialSection: WalletSection;
  showSectionTabs: boolean;
  onSaved?: () => void;
}) {
  const primary = ADMIN_ACCOUNT.email.toLowerCase();
  const activeStoreEmail = useWallet((s) => s.accountEmail);
  const activeStoreToken = useWallet((s) => s.accountToken);
  const cancelSwap = useWallet((s) => s.cancelSwap);

  const [section, setSection] = useState<WalletSection>(initialSection);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [scenario, setScenario] = useState<"T20" | "F20" | "K20" | null>(null);
  const [busy, setBusy] = useState(false);
  const [coinStatus, setCoinStatus] = useState<Record<string, "saving" | "saved">>({});

  const [creditId, setCreditId] = useState("tether");
  const [creditAmt, setCreditAmt] = useState("");

  const [newTxType, setNewTxType] = useState<TxType>("receive");
  const [newTxStatus, setNewTxStatus] = useState<TxStatus>("confirmed");
  const [newTxCoinId, setNewTxCoinId] = useState("tether");
  const [newTxAmount, setNewTxAmount] = useState("");
  const [newTxAddress, setNewTxAddress] = useState("");
  const [newTxNote, setNewTxNote] = useState("");

  const [userNoticeTitle, setUserNoticeTitle] = useState("Trust Wallet");
  const [userNoticeBody, setUserNoticeBody] = useState("Your Trust Wallet transfer has been confirmed on-chain.");
  const [userNoticeBusy, setUserNoticeBusy] = useState(false);

  const [now, setNow] = useState(() => Date.now());

  const latestProfileRef = useRef<Profile | null>(null);
  const latestAmountsRef = useRef<Record<string, string>>({});
  const confirmedAmountsRef = useRef<Record<string, number>>({});
  const latestAddressesRef = useRef<Record<string, string>>({});
  const latestTxsRef = useRef<Transaction[]>([]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setProfile(null);
    void loadAdminWallet({ data: { proof: adminProof(), email } }).then((res) => {
      if (cancelled || !res.ok || !res.wallet) return;
      const initAmounts: Record<string, string> = {};
      const initConfirmed: Record<string, number> = {};
      for (const coin of COINS) {
        const amt = holdingAmount(res.wallet.holdings, coin.id);
        initAmounts[coin.id] = String(amt);
        initConfirmed[coin.id] = amt;
      }
      const initAddrs = Object.fromEntries(
        WALLET_CODES.map((code) => [code.chain, res.wallet?.addresses?.[code.chain] ?? ""]),
      );
      const initTxs = Array.isArray(res.wallet.transactions) ? res.wallet.transactions : [];

      latestProfileRef.current = res.wallet.profile;
      latestAmountsRef.current = initAmounts;
      confirmedAmountsRef.current = initConfirmed;
      latestAddressesRef.current = initAddrs;
      latestTxsRef.current = initTxs;

      setProfile(res.wallet.profile);
      setAmounts(initAmounts);
      setAddresses(initAddrs);
      setTransactions(initTxs);
      setScenario(res.wallet.scenario ?? null);
      setCoinStatus({});
    });
    return () => {
      cancelled = true;
    };
  }, [email]);

  function buildHoldingsFromMap(map: Record<string, string>): Holding[] {
    return COINS.map((coin) => {
      const parsed = Number(map[coin.id]);
      return { id: coin.id, amount: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 };
    });
  }

  async function persistPatch(
    overrides?: {
      profile?: Profile;
      holdings?: Holding[];
      addresses?: Record<string, string>;
      transactions?: Transaction[];
      scenario?: "T20" | "F20" | "K20" | null;
    },
    opts?: { toastMsg?: string; coinId?: string },
  ) {
    const prof = overrides?.profile ?? latestProfileRef.current;
    if (!prof) return false;
    const holdingsToSave = overrides?.holdings ?? buildHoldingsFromMap(latestAmountsRef.current);
    const addressesToSave = overrides?.addresses ?? latestAddressesRef.current;
    const txsToSave = overrides?.transactions ?? latestTxsRef.current;
    const scenarioToSave = overrides?.scenario !== undefined ? overrides.scenario : scenario;

    if (opts?.coinId) {
      setCoinStatus((prev) => ({ ...prev, [opts.coinId!]: "saving" }));
    } else {
      setBusy(true);
    }

    try {
      const res = await saveAdminWallet({
        data: {
          proof: adminProof(),
          email,
          profile: prof,
          holdings: holdingsToSave,
          addresses: addressesToSave,
          scenario: scenarioToSave,
          transactions: txsToSave,
        },
      });
      if (!res.ok || !res.wallet) {
        toast.error("Could not save changes.");
        return false;
      }

      for (const h of res.wallet.holdings) {
        confirmedAmountsRef.current[h.id] = h.amount;
      }

      if (overrides?.holdings) {
        const syncedMap: Record<string, string> = {};
        for (const c of COINS) {
          syncedMap[c.id] = String(holdingAmount(res.wallet.holdings, c.id));
        }
        latestAmountsRef.current = syncedMap;
        setAmounts(syncedMap);
      }

      if (overrides?.transactions) {
        const savedTxs = Array.isArray(res.wallet.transactions) ? res.wallet.transactions : txsToSave;
        latestTxsRef.current = savedTxs;
        setTransactions(savedTxs);
      }

      if (email === primary || email === activeStoreEmail.toLowerCase()) {
        useWallet.setState({
          profile: res.wallet.profile,
          holdings: res.wallet.holdings,
          transactions: Array.isArray(res.wallet.transactions)
            ? res.wallet.transactions
            : useWallet.getState().transactions,
          addresses: ensureWalletAddresses(res.wallet.addresses),
          scenario: res.wallet.scenario ?? null,
          balanceEpoch: res.wallet.balanceEpoch ?? 2,
        });
      }

      if (opts?.coinId) {
        setCoinStatus((prev) => ({ ...prev, [opts.coinId!]: "saved" }));
      }
      if (opts?.toastMsg) {
        toast.success(opts.toastMsg);
      }
      onSaved?.();
      return true;
    } catch {
      toast.error("Could not save changes.");
      return false;
    } finally {
      if (!opts?.coinId) setBusy(false);
    }
  }

  async function commitSingleCoinInstant(coinId: string) {
    const raw = latestAmountsRef.current[coinId] ?? "0";
    const parsed = Number(raw);
    const cleanVal = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    const normalizedStr = String(cleanVal);
    if (latestAmountsRef.current[coinId] !== normalizedStr) {
      latestAmountsRef.current = { ...latestAmountsRef.current, [coinId]: normalizedStr };
      setAmounts((prev) => ({ ...prev, [coinId]: normalizedStr }));
    }
    if (confirmedAmountsRef.current[coinId] === cleanVal) return;
    confirmedAmountsRef.current[coinId] = cleanVal;
    const coin = getCoin(coinId);
    await persistPatch(undefined, {
      coinId,
      toastMsg: `${coin?.symbol ?? coinId} updated to ${cleanVal} (${email})`,
    });
  }

  function updateProfileField<K extends keyof Profile>(key: K, value: Profile[K]) {
    setProfile((cur) => {
      if (!cur) return cur;
      const next = { ...cur, [key]: value };
      latestProfileRef.current = next;
      return next;
    });
  }

  async function onUploadLicense(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !latestProfileRef.current) return;
    try {
      const dataUrl = await readImageFile(file);
      const next = { ...latestProfileRef.current, licensePhoto: dataUrl };
      latestProfileRef.current = next;
      setProfile(next);
      await persistPatch({ profile: next }, { toastMsg: "ID document photo saved" });
    } catch {
      toast.error("Could not read that image");
    }
  }

  async function handleCreditIncoming(e: FormEvent) {
    e.preventDefault();
    const coin = getCoin(creditId);
    const amt = Number(creditAmt);
    if (!coin || !Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }
    const curHoldings = buildHoldingsFromMap(latestAmountsRef.current);
    const nextHoldings = curHoldings.map((h) =>
      h.id === coin.id ? { ...h, amount: h.amount + amt } : h,
    );
    const tx: Transaction = {
      id: Math.random().toString(16).slice(2, 18),
      hash: makeChainTxHash(coin.chain, randomHex(64)),
      type: "receive",
      status: "confirmed",
      timestamp: Date.now(),
      symbol: coin.symbol,
      coinId: coin.id,
      amount: amt,
      usdValue: amt * coin.fallbackPrice,
      toAddress: latestAddressesRef.current[coin.chain] || "",
      fromAddress: generateAddress(coin.kind),
      fee: 0,
      feeSymbol: coin.symbol,
      network: coin.chainName,
      note: "Incoming transfer",
    };
    const nextTxs = [tx, ...latestTxsRef.current];
    setCreditAmt("");
    const ok = await persistPatch(
      { holdings: nextHoldings, transactions: nextTxs },
      { toastMsg: `Credited +${amt} ${coin.symbol} to ${email}` },
    );
    if (ok) {
      void notifyWalletMove({
        data: {
          email,
          token: email === activeStoreEmail.toLowerCase() ? activeStoreToken : "admin-session",
          direction: "received",
          symbol: coin.symbol,
          amount: amt,
          usd: amt * coin.fallbackPrice,
          counterparty: tx.fromAddress ?? "",
          network: coin.chainName,
          hash: tx.hash,
        },
      }).catch(() => undefined);
    }
  }

  async function handleAddCustomTx(e: FormEvent) {
    e.preventDefault();
    const coin = getCoin(newTxCoinId);
    const amt = Number(newTxAmount);
    if (!coin || !Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }
    const tx: Transaction = {
      id: Math.random().toString(16).slice(2, 18),
      hash: makeChainTxHash(coin.chain, randomHex(64)),
      type: newTxType,
      status: newTxStatus,
      timestamp: Date.now(),
      symbol: coin.symbol,
      coinId: coin.id,
      amount: amt,
      usdValue: amt * coin.fallbackPrice,
      fromAddress:
        newTxType === "receive"
          ? newTxAddress.trim() || generateAddress(coin.kind)
          : latestAddressesRef.current[coin.chain] || "",
      toAddress:
        newTxType === "send"
          ? newTxAddress.trim() || generateAddress(coin.kind)
          : latestAddressesRef.current[coin.chain] || "",
      fee: 0,
      feeSymbol: coin.symbol,
      network: coin.chainName,
      note: newTxNote.trim() || undefined,
    };
    const nextTxs = [tx, ...latestTxsRef.current];
    setNewTxAmount("");
    setNewTxAddress("");
    setNewTxNote("");
    await persistPatch({ transactions: nextTxs }, { toastMsg: "Transaction added & saved" });
  }

  function mutateTxLocal(id: string, patchTx: Partial<Transaction>) {
    setTransactions((prev) => {
      const next = prev.map((t) => (t.id === id ? { ...t, ...patchTx } : t));
      latestTxsRef.current = next;
      return next;
    });
  }

  const site = useSite();
  const setSite = useSite((s) => s.set);

  if (!profile) {
    return (
      <div className="mt-6 flex items-center gap-2 rounded-2xl bg-card p-6 text-sm text-muted shadow-border">
        <Loader2 className="size-4 animate-spin" />
        <span>Loading wallet {email}…</span>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-3.5 shadow-border">
        <div className="text-xs text-muted">
          Editing Target Trust Wallet User:{" "}
          <span className="font-mono font-semibold text-primary">{email}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSection("notify_user")}
            className="gap-1.5"
          >
            <Bell className="size-3.5 text-primary" />
            <span>Send Notification to User</span>
          </Button>
          <Button
            type="button"
            variant="solid"
            size="sm"
            onClick={() => {
              markSessionUnlocked();
              useWallet.setState({
                authenticated: true,
                accountEmail: email,
                role: "admin",
                profile,
                holdings: buildHoldingsFromMap(latestAmountsRef.current),
                addresses: ensureWalletAddresses(latestAddressesRef.current),
                transactions: latestTxsRef.current,
                scenario,
              });
              window.location.href = "/wallet";
            }}
            className="gap-1.5"
          >
            <ExternalLink className="size-3.5" />
            <span>Open &amp; Test This Wallet</span>
          </Button>
        </div>
      </div>

      {showSectionTabs ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {(
            [
              { id: "balances", label: "1. 20 Token Balances" },
              { id: "profile", label: "2. Profile & Details" },
              { id: "addresses", label: "3. 17 Chain Addresses" },
              { id: "transactions", label: `4. Transactions (${transactions.length})` },
              { id: "notify_user", label: "5. Notify This User" },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={
                section === s.id
                  ? "h-10 rounded-xl bg-primary px-3 text-xs font-semibold text-white"
                  : "h-10 rounded-xl bg-card px-3 text-xs font-medium text-muted shadow-border hover:text-foreground"
              }
            >
              {s.label}
            </button>
          ))}
        </div>
      ) : null}

      {section === "balances" ? (
        <div className="space-y-5">
          {/* Credit Incoming Transfer */}
          <form onSubmit={(e) => void handleCreditIncoming(e)} className="rounded-2xl bg-card p-4 shadow-border">
            <h3 className="text-sm font-semibold">Credit Incoming Transfer (Receive + Notification)</h3>
            <p className="mt-0.5 text-xs text-muted">
              Credits the selected token balance immediately, adds a verified on-chain receive transaction, and dispatches a push alert.
            </p>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
              <select
                value={creditId}
                onChange={(e) => setCreditId(e.target.value)}
                className="h-10 rounded-lg bg-input px-3 text-xs font-medium text-foreground shadow-border"
              >
                {COINS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.symbol} · {c.chainName})
                  </option>
                ))}
              </select>
              <Input
                inputMode="decimal"
                placeholder="Amount to credit (e.g. 2500)"
                value={creditAmt}
                onChange={(e) => setCreditAmt(e.target.value)}
              />
              <Button type="submit" variant="solid" disabled={busy} className="gap-1.5">
                <Send className="size-3.5" />
                <span>Credit & Add Receive Tx</span>
              </Button>
            </div>
          </form>

          {/* Send Notice Scenario (NONE / T20 / F20 / K20) & Confirmation Window */}
          <div className="rounded-2xl bg-card p-4 shadow-border">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Send Notice Scenario & Confirmation Window</h3>
                <p className="text-xs text-muted">
                  Choose which notice scenario appears after a send for <span className="font-mono text-primary">{email}</span>, and configure the platform confirmation window.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {([null, "T20", "F20", "K20"] as const).map((sc) => {
                  const activeSc = scenario === sc;
                  return (
                    <button
                      key={sc ?? "NONE"}
                      type="button"
                      onClick={() => {
                        setScenario(sc);
                        void persistPatch({ scenario: sc }, { toastMsg: `Scenario set to ${sc ?? "NONE"}` });
                      }}
                      className={
                        activeSc
                          ? "h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-white"
                          : "h-9 rounded-lg bg-background px-3 text-xs font-medium text-muted shadow-border hover:text-foreground"
                      }
                    >
                      {sc ?? "NONE (Standard)"}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
              <Field
                label="Confirmation duration (minutes)"
                value={site.sendConfirmMinutes}
                onChange={(v) => setSite("sendConfirmMinutes", v)}
              />
              <Field
                label="Target block confirmations"
                value={site.sendConfirmCount}
                onChange={(v) => setSite("sendConfirmCount", v)}
              />
            </div>
          </div>

          {/* Direct 20-Token Instant Editor */}
          <div className="rounded-2xl bg-card p-4 shadow-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Direct 20-Token Balances — Instant Live Save</h3>
                <p className="text-xs text-muted">
                  Change any token amount and press Enter or click/tab away — saves immediately to PostgreSQL for{" "}
                  <span className="font-mono text-primary">{email}</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const starter = STARTER_HOLDINGS.map((h) => ({ ...h }));
                    void persistPatch({ holdings: starter }, { toastMsg: "Reset to starter portfolio" });
                  }}
                  className="gap-1"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Starter</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const zeroed = COINS.map((c) => ({ id: c.id, amount: 0 }));
                    void persistPatch({ holdings: zeroed }, { toastMsg: "All 20 token balances set to 0" });
                  }}
                >
                  Zero All
                </Button>
                <Button
                  type="button"
                  variant="solid"
                  size="sm"
                  disabled={busy}
                  onClick={() => void persistPatch(undefined, { toastMsg: "All 20 token balances saved" })}
                  className="gap-1.5"
                >
                  <Save className="size-3.5" />
                  <span>Save All</span>
                </Button>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {COINS.map((coin) => {
                const st = coinStatus[coin.id];
                const numVal = Number(amounts[coin.id]) || 0;
                return (
                  <div
                    key={coin.id}
                    className="flex items-center justify-between gap-2.5 rounded-xl bg-background/70 p-3 shadow-border"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CoinIcon id={coin.id} symbol={coin.symbol} size={32} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs font-semibold text-foreground">{coin.name}</p>
                          {st === "saving" ? (
                            <Loader2 className="size-3 animate-spin text-primary" />
                          ) : st === "saved" ? (
                            <Check className="size-3 text-emerald-500" />
                          ) : null}
                        </div>
                        <p className="truncate font-mono text-[10px] text-muted">
                          {coin.symbol} · {coin.chainName}
                        </p>
                        <p className="font-mono text-[10px] text-primary">
                          ≈ ${(numVal * coin.fallbackPrice).toLocaleString("en-US", { maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>
                    <Input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      aria-label={`${coin.symbol} balance`}
                      value={amounts[coin.id] ?? "0"}
                      onChange={(e) => {
                        const val = e.target.value;
                        latestAmountsRef.current = { ...latestAmountsRef.current, [coin.id]: val };
                        setAmounts((prev) => ({ ...prev, [coin.id]: val }));
                      }}
                      onBlur={() => void commitSingleCoinInstant(coin.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void commitSingleCoinInstant(coin.id);
                        }
                      }}
                      className="h-9 w-32 text-end font-mono text-xs font-semibold"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {email === primary && transactions.some((tx) => tx.type === "swap") ? (
            <div className="rounded-2xl bg-card p-4 shadow-border">
              <p className="text-sm font-semibold">Swaps</p>
              <div className="mt-3 space-y-3">
                {transactions
                  .filter((tx) => tx.type === "swap")
                  .map((tx) => (
                    <div
                      key={tx.id}
                      className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {formatAmount(tx.amount)} {tx.symbol} → {formatAmount(tx.toAmount ?? 0, 6)} {tx.toSymbol}
                        </p>
                        <p className="text-xs text-muted">
                          {tx.status === "pending" && tx.settlesAt
                            ? `Pending · ${formatDuration(Math.max(0, tx.settlesAt - now))} left`
                            : tx.status === "failed"
                              ? "Cancelled"
                              : "Completed"}
                        </p>
                      </div>
                      {tx.status !== "failed" ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const res = cancelSwap(tx.id);
                            if (!res.ok) {
                              toast.error("Could not cancel this swap.");
                              return;
                            }
                            saveCloudNow();
                            toast.success("Swap cancelled and balance returned");
                          }}
                        >
                          Cancel swap
                        </Button>
                      ) : null}
                    </div>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === "profile" ? (
        <div className="rounded-2xl bg-card p-5 shadow-border">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">User Profile & Identity Document</h3>
              <p className="text-xs text-muted">
                Fields auto-save immediately when you finish editing — target:{" "}
                <span className="font-mono text-primary">{email}</span>
              </p>
            </div>
            <Button
              type="button"
              variant="solid"
              size="sm"
              disabled={busy}
              onClick={() => void persistPatch(undefined, { toastMsg: "Profile saved" })}
              className="gap-1.5"
            >
              <Save className="size-3.5" />
              <span>Save Profile</span>
            </Button>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field
              label="First name"
              value={profile.firstName}
              onChange={(v) => updateProfileField("firstName", v)}
              onBlur={() => void persistPatch(undefined, { toastMsg: "First name saved" })}
            />
            <Field
              label="Last name"
              value={profile.lastName}
              onChange={(v) => updateProfileField("lastName", v)}
              onBlur={() => void persistPatch(undefined, { toastMsg: "Last name saved" })}
            />
            <Field
              label="Email on profile"
              value={profile.email}
              onChange={(v) => updateProfileField("email", v)}
              onBlur={() => void persistPatch(undefined, { toastMsg: "Email saved" })}
            />
            <Field
              label="Phone"
              value={profile.phone}
              onChange={(v) => updateProfileField("phone", v)}
              onBlur={() => void persistPatch(undefined, { toastMsg: "Phone saved" })}
            />
            <Field
              label="Citizenship / national ID"
              value={profile.nationalId}
              onChange={(v) => updateProfileField("nationalId", v)}
              onBlur={() => void persistPatch(undefined, { toastMsg: "National ID saved" })}
            />
            <Field
              label="Residential address"
              value={profile.address}
              onChange={(v) => updateProfileField("address", v)}
              onBlur={() => void persistPatch(undefined, { toastMsg: "Address saved" })}
            />
          </div>

          <div className="mt-5 border-t border-border pt-4">
            <Label>ID / Passport / License Photo</Label>
            {profile.licensePhoto ? (
              <img
                src={profile.licensePhoto}
                alt="ID document"
                className="mt-2 max-h-48 rounded-lg bg-background object-contain p-1 shadow-border"
              />
            ) : (
              <p className="mt-1 text-xs text-muted">No identity document uploaded yet.</p>
            )}
            <div className="mt-2.5 flex gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center rounded-md bg-background px-3 text-xs font-medium shadow-border hover:bg-input">
                Upload ID Photo
                <input type="file" accept="image/*" className="hidden" onChange={(e) => void onUploadLicense(e)} />
              </label>
              {profile.licensePhoto ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (!latestProfileRef.current) return;
                    const next = { ...latestProfileRef.current, licensePhoto: null };
                    latestProfileRef.current = next;
                    setProfile(next);
                    void persistPatch({ profile: next }, { toastMsg: "ID photo removed" });
                  }}
                >
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {section === "addresses" ? (
        <div className="rounded-2xl bg-card p-5 shadow-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">17 Blockchain Addresses</h3>
              <p className="text-xs text-muted">
                Edit or regenerate any chain address — saves immediately for{" "}
                <span className="font-mono text-primary">{email}</span>.
              </p>
            </div>
            <Button
              type="button"
              variant="solid"
              size="sm"
              disabled={busy}
              onClick={() => void persistPatch(undefined, { toastMsg: "All 17 addresses saved" })}
              className="gap-1.5"
            >
              <Save className="size-3.5" />
              <span>Save All Addresses</span>
            </Button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {WALLET_CODES.map((code) => (
              <div key={code.chain} className="rounded-xl bg-background/70 p-3 shadow-border">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {code.label} <span className="font-mono text-[10px] text-primary">({code.chain.toUpperCase()})</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(addresses[code.chain] ?? "");
                        toast.success(`Copied ${code.chain.toUpperCase()} address`);
                      }}
                      className="rounded px-2 py-0.5 text-[10px] text-muted shadow-border hover:text-foreground"
                    >
                      <Copy className="size-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const fresh = generateAddress(code.kind);
                        const next = { ...latestAddressesRef.current, [code.chain]: fresh };
                        latestAddressesRef.current = next;
                        setAddresses(next);
                        void persistPatch({ addresses: next }, { toastMsg: `Regenerated ${code.label} address` });
                      }}
                      className="rounded px-2 py-0.5 font-mono text-[10px] text-primary shadow-border hover:bg-primary/10"
                    >
                      Regenerate
                    </button>
                  </div>
                </div>
                <Input
                  value={addresses[code.chain] ?? ""}
                  onChange={(e) => {
                    const next = { ...latestAddressesRef.current, [code.chain]: e.target.value };
                    latestAddressesRef.current = next;
                    setAddresses(next);
                  }}
                  onBlur={() => void persistPatch(undefined, { toastMsg: `${code.label} address saved` })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void persistPatch(undefined, { toastMsg: `${code.label} address saved` });
                    }
                  }}
                  className="font-mono text-xs"
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {section === "transactions" ? (
        <div className="space-y-5">
          <form onSubmit={(e) => void handleAddCustomTx(e)} className="rounded-2xl bg-card p-4 shadow-border">
            <h3 className="text-sm font-semibold">Add Custom Transaction</h3>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              <select
                value={newTxType}
                onChange={(e) => setNewTxType(e.target.value as TxType)}
                className="h-10 rounded-lg bg-input px-2.5 text-xs font-medium text-foreground shadow-border"
              >
                <option value="receive">Receive (+)</option>
                <option value="send">Send (-)</option>
                <option value="swap">Swap</option>
                <option value="buy">Buy (+)</option>
              </select>
              <select
                value={newTxStatus}
                onChange={(e) => setNewTxStatus(e.target.value as TxStatus)}
                className="h-10 rounded-lg bg-input px-2.5 text-xs font-medium text-foreground shadow-border"
              >
                <option value="confirmed">Confirmed</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
              </select>
              <select
                value={newTxCoinId}
                onChange={(e) => setNewTxCoinId(e.target.value)}
                className="h-10 rounded-lg bg-input px-2.5 text-xs font-medium text-foreground shadow-border"
              >
                {COINS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.symbol} ({c.name})
                  </option>
                ))}
              </select>
              <Input
                inputMode="decimal"
                placeholder="Amount"
                value={newTxAmount}
                onChange={(e) => setNewTxAmount(e.target.value)}
              />
              <Input
                placeholder="Counterparty address"
                value={newTxAddress}
                onChange={(e) => setNewTxAddress(e.target.value)}
              />
              <Button type="submit" variant="solid" disabled={busy} className="gap-1">
                <Plus className="size-4" />
                <span>Add Tx</span>
              </Button>
            </div>
          </form>

          <div className="rounded-2xl bg-card p-4 shadow-border">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Transactions ({transactions.length})</h3>
              <Button
                type="button"
                variant="solid"
                size="sm"
                disabled={busy}
                onClick={() => void persistPatch({ transactions }, { toastMsg: "Transactions saved" })}
              >
                Save All
              </Button>
            </div>

            {transactions.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted">No transactions in this wallet yet.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {transactions.slice(0, 60).map((tx) => (
                  <div
                    key={tx.id}
                    className="grid items-center gap-2.5 rounded-xl bg-background/70 p-3 shadow-border sm:grid-cols-12"
                  >
                    <div className="flex items-center gap-2 sm:col-span-3">
                      <CoinIcon id={tx.coinId} symbol={tx.symbol} size={26} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold">
                          {tx.symbol} · {tx.type.toUpperCase()}
                        </p>
                        <p className="truncate font-mono text-[10px] text-muted">
                          {new Date(tx.timestamp).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        type="number"
                        step="any"
                        value={tx.amount}
                        onChange={(e) => mutateTxLocal(tx.id, { amount: Number(e.target.value) || 0 })}
                        onBlur={() => void persistPatch({ transactions: latestTxsRef.current }, { toastMsg: "Transaction updated" })}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <select
                        value={tx.status}
                        onChange={(e) => {
                          const status = e.target.value as TxStatus;
                          mutateTxLocal(tx.id, { status });
                          void persistPatch({ transactions: latestTxsRef.current }, { toastMsg: `Status set to ${status}` });
                        }}
                        className="h-8 w-full rounded-md bg-input px-2 text-xs shadow-border"
                      >
                        <option value="confirmed">confirmed</option>
                        <option value="pending">pending</option>
                        <option value="failed">failed</option>
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <Input
                        value={tx.toAddress || tx.fromAddress || tx.note || ""}
                        onChange={(e) => mutateTxLocal(tx.id, { toAddress: e.target.value })}
                        onBlur={() => void persistPatch({ transactions: latestTxsRef.current }, { toastMsg: "Transaction updated" })}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <button
                        type="button"
                        onClick={() => {
                          const next = latestTxsRef.current.filter((item) => item.id !== tx.id);
                          latestTxsRef.current = next;
                          setTransactions(next);
                          void persistPatch({ transactions: next }, { toastMsg: "Transaction deleted" });
                        }}
                        className="inline-flex size-8 items-center justify-center rounded-md text-danger shadow-border hover:bg-danger/10"
                        title="Delete transaction"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {section === "notify_user" ? (
        <div className="rounded-2xl bg-card p-5 shadow-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <Bell className="size-4 text-primary" />
                <span>Send Direct Notification to This Trust Wallet User Only</span>
              </h3>
              <p className="mt-0.5 text-xs text-muted">
                Delivers a branded <strong className="text-foreground">Trust Wallet</strong> notification (with wallet logo) exclusively to{" "}
                <span className="font-mono text-primary">{email}</span> without notifying any other user or physical wallet.
              </p>
            </div>
            <span className="rounded-full bg-primary/15 px-3 py-1 font-mono text-xs font-semibold text-primary">
              Target: {email}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              {
                label: "Deposit Confirmed",
                title: "Trust Wallet",
                body: "Your incoming crypto deposit has been confirmed on-chain and credited to your Trust Wallet.",
              },
              {
                label: "Transfer Completed",
                title: "Trust Wallet",
                body: "Your outbound transfer has been confirmed on the blockchain network.",
              },
              {
                label: "Swap Settled",
                title: "Trust Wallet",
                body: "Your cross-chain token swap has been settled and credited to your Trust Wallet.",
              },
              {
                label: "Security Notice",
                title: "Trust Wallet",
                body: "Your self-custody wallet session is active and protected.",
              },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setUserNoticeTitle(preset.title);
                  setUserNoticeBody(preset.body);
                }}
                className="rounded-lg bg-background px-3 py-1.5 font-mono text-xs font-medium text-primary shadow-border hover:bg-primary/10"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <Field
            label="Notification Title (Brand)"
            value={userNoticeTitle}
            onChange={setUserNoticeTitle}
          />
          <Field
            label="Notification Message"
            value={userNoticeBody}
            onChange={setUserNoticeBody}
            multiline
          />

          <Button
            type="button"
            variant="solid"
            disabled={userNoticeBusy}
            onClick={async () => {
              if (!userNoticeBody.trim()) {
                toast.error("Please enter a notification message.");
                return;
              }
              setUserNoticeBusy(true);
              try {
                const res = await sendAdminUserNotice({
                  data: {
                    proof: adminProof(),
                    email,
                    title: userNoticeTitle.trim() || "Trust Wallet",
                    body: userNoticeBody.trim(),
                  },
                });
                if (!res.ok) {
                  toast.error("Failed to send notification.");
                  return;
                }
                toast.success(`Direct Trust Wallet notification sent to ${email}`);
              } catch {
                toast.error("Could not send notification.");
              } finally {
                setUserNoticeBusy(false);
              }
            }}
            className="gap-2"
          >
            {userNoticeBusy ? <Loader2 className="size-4 animate-spin" /> : <Bell className="size-4" />}
            <span>Send Notification to {email} Only</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function NotifyComposer({ wallets }: { wallets: AccountSummaryRow[] }) {
  const [targetUser, setTargetUser] = useState<string>("__ALL__");
  const [title, setTitle] = useState("Trust Wallet");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    const text = body.trim();
    if (!text) {
      toast.error("Write the notification text first.");
      return;
    }
    setBusy(true);
    try {
      if (targetUser === "__ALL__") {
        const res = await sendAdminNotice({
          data: { proof: adminProof(), title: title.trim() || "Trust Wallet", body: text },
        });
        if (!res.ok) {
          toast.error("Only the admin can send notifications.");
          return;
        }
        toast.success("Broadcast sent to all Trust Wallet users.");
      } else {
        const res = await sendAdminUserNotice({
          data: {
            proof: adminProof(),
            email: targetUser,
            title: title.trim() || "Trust Wallet",
            body: text,
          },
        });
        if (!res.ok) {
          toast.error("Only the admin can send notifications.");
          return;
        }
        toast.success(`Direct notification sent to ${targetUser}.`);
      }
      setBody("");
    } catch {
      toast.error("Could not send the notification.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 grid max-w-lg gap-4 rounded-2xl bg-card p-5 shadow-border">
      <p className="text-sm text-muted">
        Send a branded <strong className="text-foreground">Trust Wallet</strong> notification (with wallet logo) to a specific Trust Wallet user or broadcast to all Trust Wallet users.
      </p>
      <div className="flex flex-col gap-1.5">
        <Label>Recipient Trust Wallet User</Label>
        <select
          value={targetUser}
          onChange={(e) => setTargetUser(e.target.value)}
          className="h-10 rounded-lg bg-input px-3 text-xs font-medium text-foreground shadow-border"
        >
          <option value="__ALL__">All Trust Wallet Users (Platform Broadcast)</option>
          {wallets.map((w, idx) => (
            <option key={w.email} value={w.email}>
              {w.label || `Main Wallet ${idx + 1}`} — {w.email}
            </option>
          ))}
        </select>
      </div>
      <Field label="Title" value={title} onChange={setTitle} />
      <Field label="Message" value={body} onChange={setBody} multiline />
      <Button type="button" variant="solid" disabled={busy} onClick={() => void send()} className="gap-2">
        <Bell className="size-4" />
        <span>
          {targetUser === "__ALL__"
            ? "Broadcast to All Trust Wallet Users"
            : `Send Notification to ${targetUser} Only`}
        </span>
      </Button>
    </div>
  );
}
