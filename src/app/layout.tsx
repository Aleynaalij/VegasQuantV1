import StagingAccessShell from "@/components/discovery/staging-access-shell";
import { discoveryStagingEnabled } from "@/lib/discovery/access";
import "./ruby.css";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./base.css";
import "./shell.css";
import "./home.css";
import "./game-picks.css";
import "./picks.css";
import "./research.css";
import "./admin.css";
import "./zone.css";
import "./records.css";
import "./games.css";
import "./community.css";
import "./account.css";
import "./age-verification.css";
import "./nba.css";
import "./dark-surfaces.css";
import "./premium.css";
import "./lounge.css";
import "./social.css";
import "./notifications.css";
import UpdateInbox from "@/components/update-inbox";
import { RELEASE_ANNOUNCEMENT_ID } from "@/lib/release-announcement";
import NotificationProvider from "@/components/notification-provider";
import "./parlay-builder.css";
import "./performance.css";
import "./ui-polish.css";
import "./zone-feed.css";
import "./sport.css";
import "./glass.css";
import "./burgundy-preview.css";
import { burgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import BurgundyOwnerBoundary from "@/components/burgundy-owner-boundary";
import { burgundyOwnerConfigured } from "@/lib/burgundy-owner-policy";
import { productionOwnerEnvironment } from "@/lib/production-owner-server";
import NotificationBootstrap from "@/components/notification-bootstrap";
import ProfileSetupGate from "@/components/profile-setup-gate";
import PhoneContactPrompt from "@/components/phone-contact-prompt";
import Welcome from "@/components/welcome";
import ThemePrompt from "@/components/theme-settings";
import DailyLuck from "@/components/daily-luck";
import AppRefreshNotice from "@/components/app-refresh-notice";
import BrandOpening from "@/components/brand-opening";
import AgeAccessBoundary from "@/components/age-access-boundary";

// Self-hosted from the repo (latin subset, SIL OFL; licenses in ./fonts) and preloaded, so builds
// never fetch Google Fonts.
const body = localFont({
  src: [{ path: "./fonts/dm-sans-latin.woff2", weight: "400 700" }],
  display: "swap",
  variable: "--font-body",
  fallback: ["Arial", "sans-serif"],
});
const display = localFont({
  src: [{ path: "./fonts/manrope-latin.woff2", weight: "400 800" }],
  display: "swap",
  variable: "--font-display",
  fallback: ["Arial", "sans-serif"],
});
// Sportsbook-board numerals and headings for the lounge theme.
const board = localFont({
  src: [
    { path: "./fonts/barlow-condensed-600-latin.woff2", weight: "600" },
    { path: "./fonts/barlow-condensed-700-latin.woff2", weight: "700" },
    { path: "./fonts/barlow-condensed-800-latin.woff2", weight: "800" },
  ],
  display: "swap",
  variable: "--font-board",
  fallback: ["Arial Narrow", "sans-serif"],
});
export const metadata: Metadata = {
  applicationName: "Vegas Quant",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Vegas Quant",
  },
  icons: { apple: "/icons/vq-lounge-apple.png" },
  title: "Vegas Quant | Sports Intelligence",
  description:
    "NFL research, live scores and transparent picks. Find the play. Understand the case. Keep the record.",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#07080b",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ownerOnly = burgundyOwnerConfigured(productionOwnerEnvironment());
  return (
    <html
      lang="en"
      className={`${body.variable} ${display.variable} ${board.variable}`}
      data-theme="dark"
      data-vq-burgundy={burgundyPreviewEnabled() ? "review" : undefined}
      style={{ colorScheme: "dark" }}
      suppressHydrationWarning
    >
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{localStorage.removeItem('vq-theme-v1');localStorage.removeItem('vq-theme-v2')}catch(e){}",
          }}
        />
        <BrandOpening />
        <ThemePrompt />
        <StagingAccessShell
          enabled={discoveryStagingEnabled(process.env)}
          deniedContent={children}
        >
          <NotificationProvider>
            <AgeAccessBoundary
              extras={
                <>
                  <AppRefreshNotice />
                  <Welcome />
                  <ProfileSetupGate />
                  <UpdateInbox autoOpenId={RELEASE_ANNOUNCEMENT_ID} />
                  <NotificationBootstrap />
                  <PhoneContactPrompt />
                  <DailyLuck />
                </>
              }
            >
              {ownerOnly ? (
                <BurgundyOwnerBoundary>{children}</BurgundyOwnerBoundary>
              ) : (
                children
              )}
            </AgeAccessBoundary>
          </NotificationProvider>
        </StagingAccessShell>
      </body>
    </html>
  );
}
