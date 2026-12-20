import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import {
  clearSessionUnlock,
  getSystemPromptRemainingMs,
  isSystemPromptBusy,
  markSessionUnlocked,
  requestDeviceAuth,
  sessionUnlocked,
  useDeviceAuth,
} from "@/lib/device-lock";
import { useWallet } from "@/lib/store";

const isPublicExplorerRoute = (pathname?: string) => {
  if (pathname && pathname.startsWith("/wallet/tx/")) return true;
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/wallet/tx/")) return true;
  return false;
};

let unmountLockTimer: number | null = null;

function cancelUnmountLockTimer() {
  if (unmountLockTimer !== null) {
    window.clearTimeout(unmountLockTimer);
    unmountLockTimer = null;
  }
}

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

    function triggerUnlockIfVisible() {
      if (isPublicExplorerRoute()) return;
      if (document.visibilityState !== "visible") return;
      if (sessionUnlocked()) {
        setUnlocked(true);
        return;
      }
      if (asked.current) return;
      asked.current = true;
      void requestDeviceAuth("unlock").then((ok) => {
        if (!ok) {
          asked.current = false;
          // If cancelled due to backgrounding / lock / route leave, do NOT log out the user!
          if (document.visibilityState !== "visible" || isPublicExplorerRoute()) {
            return;
          }
          if (typeof window !== "undefined" && !window.location.pathname.startsWith("/wallet")) {
            return;
          }
          const wasAdmin = useWallet.getState().role === "admin";
          sessionStorage.setItem("trust-email-login", "1");
          useWallet.getState().logout();
          void navigate({ to: wasAdmin ? "/studio" : "/" });
          return;
        }
        asked.current = false;
        markSessionUnlocked();
        setUnlocked(true);
      });
    }

    if (sessionUnlocked()) {
      setUnlocked(true);
    } else if (document.visibilityState === "visible") {
      triggerUnlockIfVisible();
    }

    const onVisShow = () => {
      if (document.visibilityState === "visible") {
        triggerUnlockIfVisible();
      }
    };
    document.addEventListener("visibilitychange", onVisShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisShow);
    };
  }, [hydrated, authenticated, unlocked, publicExplorer, navigate]);

  // Mandatory 1-Second Lock whenever user leaves the wallet (tab hidden, app backgrounded, or navigating outside /wallet*)
  useEffect(() => {
    cancelUnmountLockTimer();
    let hiddenTimer: number | null = null;

    function clearHiddenTimer() {
      if (hiddenTimer !== null) {
        window.clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    }

    function lockSessionNow() {
      clearSessionUnlock();
      if (useDeviceAuth.getState().pending?.purpose === "unlock") {
        useDeviceAuth.getState().finish(false);
      }
      asked.current = false;
      setUnlocked(false);
    }

    function scheduleHiddenLock(delayMs: number) {
      clearHiddenTimer();
      hiddenTimer = window.setTimeout(() => {
        hiddenTimer = null;
        if (document.visibilityState !== "hidden") return;
        if (isSystemPromptBusy()) {
          const retryMs = Math.max(500, getSystemPromptRemainingMs() + 150);
          scheduleHiddenLock(retryMs);
          return;
        }
        lockSessionNow();
      }, delayMs);
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        scheduleHiddenLock(1000);
      } else {
        clearHiddenTimer();
        if (!sessionUnlocked()) {
          asked.current = false;
          setUnlocked(false);
        }
      }
    }

    function onPageHide() {
      clearHiddenTimer();
      if (!isSystemPromptBusy()) {
        lockSessionNow();
      }
    }

    function onSessionLocked() {
      asked.current = false;
      setUnlocked(false);
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("wallet-session-locked", onSessionLocked);

    return () => {
      clearHiddenTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("wallet-session-locked", onSessionLocked);
      if (useDeviceAuth.getState().pending?.purpose === "unlock") {
        useDeviceAuth.getState().finish(false);
      }
      cancelUnmountLockTimer();
      unmountLockTimer = window.setTimeout(() => {
        unmountLockTimer = null;
        if (
          !isSystemPromptBusy() &&
          typeof window !== "undefined" &&
          !window.location.pathname.startsWith("/wallet")
        ) {
          clearSessionUnlock();
          if (useDeviceAuth.getState().pending) {
            useDeviceAuth.getState().finish(false);
          }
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
