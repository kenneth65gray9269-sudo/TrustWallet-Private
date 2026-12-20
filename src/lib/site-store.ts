import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { hasAdminProof } from "@/lib/admin-proof";

export interface SiteContent {
  brandName: string;
  tagline: string;
  logo: string | null;
  security1t: string;
  security1d: string;
  security2t: string;
  security2d: string;
  security3t: string;
  security3d: string;
  footerLegal: string;
  loginTitle: string;
  loginSub: string;
  featuresTitle: string;
  featuresSub: string;
  securityPageTitle: string;
  securityPageSub: string;
  walletName: string;
  tabHome: string;
  tabMarkets: string;
  tabSwap: string;
  tabActivity: string;
  tabProfile: string;
  actionSend: string;
  actionReceive: string;
  actionBuy: string;
  securityImage: string | null;
  navMarkets: string;
  navFeatures: string;
  navSecurity: string;
  navLogin: string;
  navOpenWallet: string;
  sendConfirmMinutes: string;
  sendConfirmCount: string;
}

export function renameAurexToTrust<T>(value: T): T {
  if (typeof value === "string") return value.replaceAll("Aurex", "Trust") as T;
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const key of Object.keys(out)) {
    const item = out[key];
    if (typeof item === "string" && item.includes("Aurex")) out[key] = item.replaceAll("Aurex", "Trust");
  }
  if (out.brandName === "Trust" || out.brandName === "Aurex") out.brandName = "Trust Wallet";
  return out as T;
}

export const SITE_DEFAULTS: SiteContent = {
  brandName: "Trust Wallet",
  tagline: "One wallet. Every chain. Your keys.",
  logo: null,
  security1t: "Encrypted by default",
  security1d: "Seed and keys are stored locally, encrypted at rest on this device.",
  security2t: "Zero personal tracking",
  security2d: "No IP harvesting, no balance surveillance, no account servers.",
  security3t: "Clear transaction review",
  security3d: "Every send, swap and receive is itemized before it is signed.",
  footerLegal: "Trust is a self-custody wallet. You control your keys.",
  loginTitle: "Welcome back",
  loginSub: "Sign in to unlock your wallet.",
  featuresTitle: "Everything a real wallet does",
  featuresSub: "Send, receive, swap, buy, and track live markets from one home screen.",
  securityPageTitle: "Stay private and secure",
  securityPageSub: "Self-custody by design. Keys never leave this device.",
  walletName: "Main Wallet",
  tabHome: "Home",
  tabMarkets: "Markets",
  tabSwap: "Swap",
  tabActivity: "Activity",
  tabProfile: "Profile",
  actionSend: "Send",
  actionReceive: "Receive",
  actionBuy: "Buy",
  securityImage: null,
  navMarkets: "Markets",
  navFeatures: "Features",
  navSecurity: "Security",
  navLogin: "Log in",
  navOpenWallet: "Open wallet",
  sendConfirmMinutes: "2",
  sendConfirmCount: "12",
};

export const SITE_TEXT_FIELDS: { key: keyof SiteContent; label: string; group: string; multiline?: boolean }[] = [
  { key: "brandName", label: "Site name", group: "Brand" },
  { key: "tagline", label: "Tagline", group: "Brand", multiline: true },
  { key: "walletName", label: "Wallet name (inside the app)", group: "Brand" },
  { key: "navMarkets", label: "Nav — Markets", group: "Brand" },
  { key: "navFeatures", label: "Nav — Features", group: "Brand" },
  { key: "navSecurity", label: "Nav — Security", group: "Brand" },
  { key: "navLogin", label: "Button — Log in", group: "Brand" },
  { key: "navOpenWallet", label: "Button — Open wallet", group: "Brand" },
  { key: "tabHome", label: "Wallet tab — Home", group: "Brand" },
  { key: "tabMarkets", label: "Wallet tab — Markets", group: "Brand" },
  { key: "tabSwap", label: "Wallet tab — Swap", group: "Brand" },
  { key: "tabActivity", label: "Wallet tab — Activity", group: "Brand" },
  { key: "tabProfile", label: "Wallet tab — Profile", group: "Brand" },
  { key: "actionSend", label: "Action — Send", group: "Brand" },
  { key: "actionReceive", label: "Action — Receive", group: "Brand" },
  { key: "actionBuy", label: "Action — Buy", group: "Brand" },
  { key: "loginTitle", label: "Login title", group: "Login + inner pages" },
  { key: "loginSub", label: "Login subtitle", group: "Login + inner pages", multiline: true },
  { key: "featuresTitle", label: "Features title", group: "Login + inner pages" },
  { key: "featuresSub", label: "Features subtitle", group: "Login + inner pages", multiline: true },
  { key: "securityPageTitle", label: "Security page title", group: "Login + inner pages" },
  { key: "securityPageSub", label: "Security page subtitle", group: "Login + inner pages", multiline: true },
  { key: "security1t", label: "Card 1 title", group: "Security cards + footer" },
  { key: "security1d", label: "Card 1 text", group: "Security cards + footer", multiline: true },
  { key: "security2t", label: "Card 2 title", group: "Security cards + footer" },
  { key: "security2d", label: "Card 2 text", group: "Security cards + footer", multiline: true },
  { key: "security3t", label: "Card 3 title", group: "Security cards + footer" },
  { key: "security3d", label: "Card 3 text", group: "Security cards + footer", multiline: true },
  { key: "footerLegal", label: "Footer line", group: "Security cards + footer", multiline: true },
];

interface SiteState extends SiteContent {
  hydrated: boolean;
  patch: (partial: Partial<SiteContent>) => void;
  reset: () => void;
}

export const useSite = create<SiteState>()(
  persist(
    (set) => ({
      ...SITE_DEFAULTS,
      hydrated: false,
      patch: (partial) => {
        if (!hasAdminProof()) return;
        set(partial);
      },
      reset: () => {
        if (!hasAdminProof()) return;
        set({ ...SITE_DEFAULTS });
      },
    }),
    {
      name: "aurex-site-en",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      merge: (persisted, current) => ({
        ...current,
        ...((persisted as object) ?? {}),
      }),
      partialize: (s) => {
        const { hydrated, patch, reset, ...rest } = s;
        void hydrated;
        void patch;
        void reset;
        return rest;
      },
      onRehydrateStorage: () => () => {
        const cur = useSite.getState();
        useSite.setState(renameAurexToTrust({ ...SITE_DEFAULTS, ...cur }));
      },
    },
  ),
);
