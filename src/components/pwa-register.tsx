import { useEffect } from "react";
import { ensurePushSubscribed, requestNotificationPermissionAndSubscribe } from "@/components/alert-scheduler";

export interface TrustBeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __trustInstallPrompt?: TrustBeforeInstallPromptEvent | null;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    window.__trustInstallPrompt = e as TrustBeforeInstallPromptEvent;
    window.dispatchEvent(new CustomEvent("trust-pwa-ready"));
  });
  window.addEventListener("appinstalled", () => {
    window.__trustInstallPrompt = null;
    window.dispatchEvent(new CustomEvent("trust-pwa-ready"));
  });
}

export function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onControllerChange = () => {
      if (sessionStorage.getItem("aurex-sw-v21-reloaded") === "1") return;
      sessionStorage.setItem("aurex-sw-v21-reloaded", "1");
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    const url = `${import.meta.env.BASE_URL}sw.js?v=21`;
    void navigator.serviceWorker
      .register(url)
      .then((reg) => {
        void reg.update();
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          void ensurePushSubscribed();
        }
      })
      .catch(() => undefined);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof Notification === "undefined") return;
    if (Notification.permission === "granted") {
      void ensurePushSubscribed();
      return;
    }
    if (Notification.permission !== "default") return;

    void Notification.requestPermission()
      .then((perm) => {
        if (perm === "granted") void ensurePushSubscribed();
      })
      .catch(() => undefined);

    const events = ["pointerdown", "touchstart", "click", "keydown"] as const;
    const detach = () => {
      for (const ev of events) window.removeEventListener(ev, onFirstInteract, true);
    };
    const onFirstInteract = () => {
      detach();
      void requestNotificationPermissionAndSubscribe();
    };
    for (const ev of events) {
      window.addEventListener(ev, onFirstInteract, { capture: true, passive: true });
    }
    return detach;
  }, []);

  return null;
}
