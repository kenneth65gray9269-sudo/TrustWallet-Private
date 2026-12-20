import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { getPushPublicKey, pollUserNotifications, runDueAlerts, savePushSubscription } from "@/lib/push";
import { claimNotice, showLocalWalletNotification, useBroadcastBanner } from "@/lib/send-pipeline";
import { useWallet } from "@/lib/store";

function vapidKeyToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized);
  const buf = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function resolveActiveWalletSubEmail(
  rawEmail: string,
  authenticated: boolean,
  pathname: string,
): string {
  if (!authenticated) return "";
  if (!pathname.startsWith("/wallet") || pathname.startsWith("/wallet/tx/")) return "";
  const clean = (rawEmail || "").trim().toLowerCase();
  if (!clean || clean === "amir.behi2333@gmail.com") return "";
  return clean;
}

async function ensurePushSubscribed(email: string) {
  if (!email) return;
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await getPushPublicKey();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKeyToBytes(publicKey),
      });
    }
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return;
    await savePushSubscription({
      data: {
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        email,
      },
    });
  } catch {
    /* ignore */
  }
}

/** Ensure background Web Push subscription is registered and poll per-user notifications strictly for the active wallet. */
export function AlertScheduler() {
  const authenticated = useWallet((s) => s.authenticated);
  const email = useWallet((s) => s.accountEmail);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeEmail = resolveActiveWalletSubEmail(email, authenticated, pathname);

  useEffect(() => {
    if (!activeEmail) return;
    void ensurePushSubscribed(activeEmail);
    if (typeof window === "undefined" || typeof Notification === "undefined") return;
    if (Notification.permission !== "default") return;
    const onFirstTap = () => {
      window.removeEventListener("pointerdown", onFirstTap);
      void Notification.requestPermission()
        .then((perm) => {
          if (perm !== "granted") return;
          const st = useWallet.getState();
          const curEmail = resolveActiveWalletSubEmail(
            st.accountEmail,
            st.authenticated,
            window.location.pathname,
          );
          if (curEmail) void ensurePushSubscribed(curEmail);
        })
        .catch(() => undefined);
    };
    window.addEventListener("pointerdown", onFirstTap, { once: true, passive: true });
    return () => window.removeEventListener("pointerdown", onFirstTap);
  }, [activeEmail]);

  useEffect(() => {
    if (!activeEmail) return;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      const st = useWallet.getState();
      const curEmail = resolveActiveWalletSubEmail(
        st.accountEmail,
        st.authenticated,
        typeof window !== "undefined" ? window.location.pathname : pathname,
      );
      if (!curEmail) return;
      try {
        const res = await pollUserNotifications({ data: { email: curEmail } });
        if (cancelled) return;
        for (const item of res.items ?? []) {
          const noticeTag = item.tag || item.id;
          if (!claimNotice(noticeTag)) continue;
          useBroadcastBanner.getState().trigger(
            {
              direction: "notice",
              title: item.title,
              body: item.body,
              hash: item.id,
            },
            8000,
          );
          showLocalWalletNotification({
            title: item.title,
            body: item.body,
            tag: noticeTag,
            url: "/wallet/activity",
          });
        }
      } catch {
        /* ignore */
      }
    };
    void poll();
    const pollTimer = window.setInterval(() => void poll(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
    };
  }, [activeEmail, pathname]);

  useEffect(() => {
    if (!activeEmail) return;
    const tick = () => {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      const st = useWallet.getState();
      const curEmail = resolveActiveWalletSubEmail(
        st.accountEmail,
        st.authenticated,
        typeof window !== "undefined" ? window.location.pathname : pathname,
      );
      if (!curEmail) return;
      void ensurePushSubscribed(curEmail);
      void runDueAlerts({ data: { force: false } }).catch(() => undefined);
    };
    tick();
    const id = window.setInterval(tick, 15 * 60 * 1000);
    const onShow = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", tick);
    };
  }, [activeEmail, pathname]);

  return null;
}
