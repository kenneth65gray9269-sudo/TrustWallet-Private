import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ADMIN_ACCOUNT } from "@/lib/auth-config";
import { t } from "@/lib/i18n";
import { useSite } from "@/lib/site-store";
import { useWallet } from "@/lib/store";
import { refreshCloud, setHoldPush } from "@/lib/cloud-sync";
import { clearSavedLogin, getPasscode, getSavedLogin, markSessionUnlocked, requestDeviceAuth, saveLogin } from "@/lib/device-lock";
import { track } from "@/lib/live";

export function LoginScreen() {
  const login = useWallet((s) => s.login);
  const copy = t();
  const brandName = useSite((s) => s.brandName);
  const navigate = useNavigate();
  const [remembered, setRemembered] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const started = useRef(false);

  useEffect(() => {
    sessionStorage.removeItem("trust-after-passcode");
    if (started.current) return;
    if (sessionStorage.getItem("trust-email-login") === "1") {
      sessionStorage.removeItem("trust-email-login");
      setEmail("");
      setPassword("");
      setRemembered(false);
      return;
    }
    const stored = getSavedLogin();
    if (!stored || stored.email.trim().toLowerCase() !== ADMIN_ACCOUNT.email.toLowerCase()) return;
    setEmail(stored.email);
    setPassword(stored.password);
    setRemembered(true);
    started.current = true;
    void requestDeviceAuth("unlock").then(async (ok) => {
      if (!ok) return;
      setBusy(true);
      setHoldPush(true);
      try {
        const res = await login(stored.email, stored.password);
        if (!res.ok) {
          setError(copy.login.error);
          return;
        }
        markSessionUnlocked();
        await refreshCloud();
        void navigate({ to: "/wallet" });
      } catch {
        setError("Could not reach the server. Try again.");
      } finally {
        setHoldPush(false);
        setBusy(false);
      }
    });
  }, [login, copy.login.error, navigate]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const normalized = email.trim().toLowerCase();
    if (normalized !== ADMIN_ACCOUNT.email.toLowerCase()) {
      setError("Email login is restricted to the platform administrator. User wallets open only via 12-word Secret Phrase.");
      return;
    }
    setBusy(true);
    setHoldPush(true);
    try {
      const res = await login(normalized, password);
      if (!res.ok) {
        track("action", "Admin login failed");
        setError(copy.login.error);
        return;
      }
      track("action", "Signed in as admin");
      saveLogin(normalized, password);
      if (!getPasscode()) {
        const ready = await requestDeviceAuth("setup");
        if (!ready) return;
      }
      markSessionUnlocked();
      await refreshCloud();
      void navigate({ to: "/wallet" });
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setHoldPush(false);
      setBusy(false);
    }
  }

  return (
    <MarketingShell>
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4 py-16">
        <p className="text-xs font-medium tracking-[0.18em] text-primary uppercase">{brandName}</p>
        <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight">Admin Sign In</h1>
        <p className="mt-2 text-sm text-muted">
          Only the administrator account can sign in with email and password. Standard user wallets use a 12-word Secret Phrase.
        </p>

        <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">{copy.login.email}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">{copy.login.password}</Label>
            <div className="relative">
              <Input
                id="password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pe-12"
                required
              />
              <button
                type="button"
                className="absolute top-0 end-0 inline-flex size-12 items-center justify-center text-muted"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" variant="solid" size="lg" disabled={busy}>
            {copy.login.submit}
          </Button>
        </form>
        {remembered ? (
          <button
            type="button"
            className="mt-3 text-sm text-muted hover:text-foreground"
            onClick={() => {
              clearSavedLogin();
              setRemembered(false);
              setEmail("");
              setPassword("");
              setError("");
            }}
          >
            Forget saved admin credentials
          </button>
        ) : null}
        <p className="mt-6 text-center text-sm text-muted">
          <Link to="/" className="hover:text-foreground">
            ← Create or restore wallet with Secret Phrase
          </Link>
        </p>
      </div>
    </MarketingShell>
  );
}
