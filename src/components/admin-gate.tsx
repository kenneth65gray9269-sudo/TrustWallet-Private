import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Lock } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hasAdminProof } from "@/lib/admin-proof";
import { ADMIN_ACCOUNT } from "@/lib/auth-config";
import { refreshCloud, setHoldPush } from "@/lib/cloud-sync";
import { clearSavedLogin, getSavedLogin, markSessionUnlocked, saveLogin } from "@/lib/device-lock";
import { track } from "@/lib/live";
import { useWallet } from "@/lib/store";

export function AdminGate({ children }: { children: ReactNode }) {
  const hydrated = useWallet((s) => s.hydrated);
  const authenticated = useWallet((s) => s.authenticated);
  const role = useWallet((s) => s.role);
  const login = useWallet((s) => s.login);
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remembered, setRemembered] = useState(false);

  const isAdmin = authenticated && role === "admin" && hasAdminProof();

  useEffect(() => {
    if (!hydrated) return;
    // Regular logged-in users must never see any admin screen or admin login form
    if (authenticated && !isAdmin) {
      void navigate({ to: "/wallet" });
      return;
    }
    if (!authenticated) {
      const stored = getSavedLogin();
      if (stored && stored.email.trim().toLowerCase() === ADMIN_ACCOUNT.email.toLowerCase()) {
        setEmail(stored.email);
        setPassword(stored.password);
        setRemembered(true);
      }
    }
  }, [hydrated, authenticated, isAdmin, navigate]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const normalized = email.trim().toLowerCase();
    if (normalized !== ADMIN_ACCOUNT.email.toLowerCase()) {
      setError("Invalid credentials.");
      return;
    }
    setBusy(true);
    setHoldPush(true);
    try {
      const res = await login(normalized, password);
      if (!res.ok) {
        track("action", "Studio auth failed");
        setError("Invalid credentials.");
        return;
      }
      track("action", "Signed in to studio");
      saveLogin(normalized, password);
      markSessionUnlocked();
      await refreshCloud().catch(() => undefined);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setHoldPush(false);
      setBusy(false);
    }
  }

  if (!hydrated || (authenticated && !isAdmin)) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background">
        <LogoMark size={40} />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-12 text-foreground">
        <div className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-border">
          <div className="flex items-center gap-3">
            <LogoMark size={34} />
            <div>
              <h1 className="font-display text-lg font-semibold">Studio Authorization</h1>
              <p className="text-xs text-muted">Enter authorized credentials to continue.</p>
            </div>
          </div>

          <form onSubmit={(e) => void onSubmit(e)} className="mt-6 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="studio-email">Email</Label>
              <Input
                id="studio-email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="studio-password">Password</Label>
              <div className="relative">
                <Input
                  id="studio-password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pe-11"
                  required
                />
                <button
                  type="button"
                  className="absolute top-0 end-0 inline-flex size-11 items-center justify-center text-muted hover:text-foreground"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            {error ? <p className="text-xs text-danger">{error}</p> : null}

            <Button type="submit" variant="solid" size="lg" disabled={busy} className="gap-2">
              <Lock className="size-4" />
              <span>{busy ? "Verifying…" : "Continue"}</span>
            </Button>
          </form>

          {remembered ? (
            <button
              type="button"
              className="mt-3 w-full text-center text-xs text-muted hover:text-foreground"
              onClick={() => {
                clearSavedLogin();
                setRemembered(false);
                setEmail("");
                setPassword("");
                setError("");
              }}
            >
              Clear saved credentials
            </button>
          ) : null}

          <p className="mt-5 text-center text-xs text-muted">
            <Link to="/" className="hover:text-foreground">
              ← Return to wallet
            </Link>
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
