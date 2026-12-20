import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import {
  clearSessionUnlock,
  isSystemPromptBusy,
  markSessionUnlocked,
  requestDeviceAuth,
  sessionUnlocked,
} from "@/lib/device-lock";
import { useWallet } from "@/lib/store";

const isPublicExplorerRoute = (pathname?: string) => {
  if (pathname && pathname.startsWith("/wallet/tx/")) return true;
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/wallet/tx/")) return true;
  return false;
};

export function AuthGate({ children }: { children: ReactNode }) {
  const hydrated = useWallet((s) => s.hydrated);
  const authenticated = useWallet((s) => s.authenticated);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const publicExplorer = isPublicExplorerRoute(pathname);
  const [unlocked, setUnlocked] = useState(() => sessionUnlocked());
  const asked = useRef(false);

  useEffect(() => {
    if (publicExplorer) return;
    if (hydrated && !authenticated) {
      void navigate({ to: "/" });
    }
  }, [hydrated, authenticated, publicExplorer, navigate]);

  useEffect(() => {
    if (publicExplorer) return;
    if (!hydrated || !authenticated) return;
    if (sessionUnlocked()) {
      setUnlocked(true);
      return;
    }
    if (asked.current) return;
    asked.current = true;
    void requestDeviceAuth("unlock").then((ok) => {
      if (!ok) {
        asked.current = false;
        const wasAdmin = useWallet.getState().role === "admin";
        sessionStorage.setItem("trust-email-login", "1");
        useWallet.getState().logout();
        void navigate({ to: wasAdmin ? "/studio" : "/" });
        return;
      }
      markSessionUnlocked();
      setUnlocked(true);
    });
  }, [hydrated, authenticated, unlocked, publicExplorer, navigate]);

  // Mandatory 1-Second Lock whenever user leaves the wallet (tab hidden, app backgrounded, or navigating outside /wallet*)
  useEffect(() => {
    let hiddenTimer: number | null = null;

    function clearHiddenTimer() {
      if (hiddenTimer !== null) {
        window.clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    }

    function lockImmediately() {
      if (isSystemPromptBusy() || isPublicExplorerRoute()) return;
      clearSessionUnlock();
      asked.current = false;
      setUnlocked(false);
    }

    function onVisibilityChange() {
      if (isPublicExplorerRoute()) return;
      if (document.visibilityState === "hidden") {
        clearHiddenTimer();
        hiddenTimer = window.setTimeout(() => {
          if (document.visibilityState === "hidden") {
            lockImmediately();
          }
        }, 1000);
      } else {
        clearHiddenTimer();
      }
    }

    function onPageHide() {
      if (!isSystemPromptBusy() && !isPublicExplorerRoute()) {
        clearSessionUnlock();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      clearHiddenTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.setTimeout(() => {
        if (
          !isSystemPromptBusy() &&
          typeof window !== "undefined" &&
          !window.location.pathname.startsWith("/wallet")
        ) {
          clearSessionUnlock();
        }
      }, 1000);
    };
  }, []);

  if (publicExplorer) {
    return <>{children}</>;
  }

  if (!hydrated || !authenticated || !unlocked) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background">
        <LogoMark size={40} />
        <p className="text-sm text-muted">Trust Wallet</p>
      </div>
    );
  }

  return <>{children}</>;
}
