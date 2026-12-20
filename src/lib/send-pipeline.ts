import { create } from "zustand";

/** Wall-clock length of the unified 7-step send progress sweep across both wallets. */
export const SEND_PIPELINE_MS = 3_500;

export interface BroadcastBannerItem {
  coinId?: string;
  symbol?: string;
  amount?: number;
  hash?: string;
  direction?: "sent" | "received" | "notice";
  title?: string;
  body?: string;
  durationMs?: number;
  until: number;
}

interface BroadcastBannerStore {
  active: BroadcastBannerItem | null;
  queue: BroadcastBannerItem[];
  trigger: (item: Omit<BroadcastBannerItem, "until">, durationMs?: number) => void;
  dismiss: () => void;
}

let bannerTimer: number | null = null;

function clearBannerTimer() {
  if (bannerTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }
}

export const useBroadcastBanner = create<BroadcastBannerStore>((set, get) => {
  const scheduleAdvance = (until: number, durationMs: number) => {
    clearBannerTimer();
    if (typeof window === "undefined") return;
    bannerTimer = window.setTimeout(() => {
      bannerTimer = null;
      const cur = get();
      if (!cur.active || cur.active.until !== until) return;
      cur.dismiss();
    }, durationMs);
  };

  return {
    active: null,
    queue: [],
    trigger: (item, durationMs = 7500) => {
      const sanitized: Omit<BroadcastBannerItem, "until"> = {
        ...item,
        title: item.title ? sanitizeClientNotice(item.title) : item.title,
        body: item.body ? sanitizeClientNotice(item.body) : item.body,
        durationMs,
      };
      const cur = get();
      if (cur.active) {
        set((s) => ({
          queue: [...s.queue, { ...sanitized, until: Date.now() + durationMs }].slice(0, 12),
        }));
        return;
      }
      const until = Date.now() + durationMs;
      set({ active: { ...sanitized, until } });
      scheduleAdvance(until, durationMs);
    },
    dismiss: () => {
      clearBannerTimer();
      const cur = get();
      if (cur.queue.length === 0) {
        set({ active: null });
        return;
      }
      const [nextItem, ...rest] = cur.queue;
      const nextDuration = nextItem.durationMs ?? 7500;
      const until = Date.now() + nextDuration;
      set({ active: { ...nextItem, until }, queue: rest });
      scheduleAdvance(until, nextDuration);
    },
  };
});

export const SEND_STEPS = [
  "Checking the destination",
  "Calculating the network fee",
  "Reserving the amount and fee",
  "Signing the transfer",
  "Broadcasting to the network",
  "Confirming on the network",
  "Delivering to the recipient",
] as const;

const notified = new Set<string>();

export function claimNotice(hash: string) {
  if (!hash || notified.has(hash)) return false;
  notified.add(hash);
  return true;
}

export function sendStepIndex(started: number, ends: number, now: number): number {
  if (!started || !ends || ends <= started) return 0;
  if (now >= ends) return SEND_STEPS.length;
  const ratio = (now - started) / (ends - started);
  return Math.min(SEND_STEPS.length - 1, Math.floor(ratio * SEND_STEPS.length));
}

export function sanitizeClientNotice(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/\S*)?\b/g, "")
    .replace(
      /\b(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)*(?:ledgerfeitian\.com|trustwallet\.com|sslip\.io|nip\.io|localhost)(?::\d+)?(?:\/\S*)?\b/gi,
      "",
    )
    .replace(/\b\S+@(?:feitian\.ledger|wallet\.trust|wallet\.local|hardware\.local)\b/gi, "")
    .replace(/[^\S\r\n]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^[\s·•-]+|[\s·•-]+$/g, "")
    .trim();
}

export function showLocalWalletNotification(opts: {
  title: string;
  body: string;
  tag: string;
  url?: string;
}) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  const rawTitle = sanitizeClientNotice(opts.title);
  const cleanTitle =
    !rawTitle || rawTitle.toLowerCase() === "trust wallet"
      ? "Trust Wallet"
      : rawTitle.toLowerCase().startsWith("trust wallet")
        ? rawTitle
        : `Trust Wallet · ${rawTitle}`;
  const cleanBody = sanitizeClientNotice(opts.body);
  const payload = {
    body: cleanBody,
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    tag: opts.tag,
    renotify: true,
    data: { url: opts.url || "/wallet/activity" },
  };
  try {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg) return reg.showNotification(cleanTitle, payload);
          new Notification(cleanTitle, {
            body: cleanBody,
            icon: "/icon-192.png",
            badge: "/badge-96.png",
            tag: opts.tag,
          });
          return undefined;
        })
        .catch(() => undefined);
      return;
    }
    new Notification(cleanTitle, {
      body: cleanBody,
      icon: "/icon-192.png",
      badge: "/badge-96.png",
      tag: opts.tag,
    });
  } catch {
    /* ignore */
  }
}
