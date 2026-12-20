import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { Toaster } from "sonner";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { PersistHydrate } from "@/components/persist-hydrate";
import { PwaRegister } from "@/components/pwa-register";
import { LiveWatch } from "@/components/live-watch";
import { BrandHead } from "@/components/brand-head";
import { DeviceLockHost } from "@/components/device-lock";
import appCss from "../styles.css?url";

const APP_NAME = "Trust Wallet";
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: APP_NAME },
      { name: "description", content: "Trust Wallet — one wallet, every chain, your keys." },
      { name: "theme-color", content: "#0e0f14" },
      { name: "format-detection", content: "telephone=no" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: APP_NAME },
      { name: "mobile-web-app-capable", content: "yes" },
    ],
    links: [
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "apple-touch-icon-precomposed", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "apple-touch-startup-image", href: "/apple-splash.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Manrope:wght@400;500;600;700&family=Sora:wght@500;600;700&display=swap",
      },
    ],
  }),
  component: RootDocument,
});

function RootDocument() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <QueryClientProvider client={queryClient}>
            <PersistHydrate />
            <BrandHead />
            <PwaRegister />
            <LiveWatch />
            <DeviceLockHost />
            <Outlet />
            <Toaster
              theme="dark"
              position="top-center"
              offset={{ top: "calc(var(--safe-top) + 12px)" }}
              toastOptions={{
                style: {
                  background: "#181b22",
                  color: "#f4f6f8",
                  border: "1px solid rgb(244 246 248 / 0.1)",
                },
              }}
            />
          </QueryClientProvider>
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}
