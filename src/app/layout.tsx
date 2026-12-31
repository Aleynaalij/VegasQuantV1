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
import "./desk-polish.css";
import "@/components/team-badge.css";
import "./a11y.css";
import "./desktop.css";
import "./desk-title-touch.css";
import "./fold-open.css";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import NotificationBootstrap from "@/components/notification-bootstrap";
import ProfileSetupGate from "@/components/profile-setup-gate";
import PhoneContactPrompt from "@/components/phone-contact-prompt";
import Welcome from "@/components/welcome";
import ThemePrompt from "@/components/theme-settings";
import AppRefreshNotice from "@/components/app-refresh-notice";
import BrandOpening from "@/components/brand-opening";
import AgeAccessBoundary from "@/components/age-access-boundary";

// Self-hosted from the repo (latin subset, SIL OFL; licenses in ./fonts) with body and display preloaded, so builds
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
  preload: false,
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
    "Multi-sport research, live scores and transparent picks. Find the play. Understand the case. Keep the record.",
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
  return (
    <html
      lang="en"
      className={`${body.variable} ${display.variable} ${board.variable}`}
      data-theme="dark"
      data-vq-burgundy={burgundyPresentationEnabled() ? "review" : undefined}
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
                </>
              }
            >
              {children}
            </AgeAccessBoundary>
          </NotificationProvider>
        </StagingAccessShell>
      </body>
    </html>
  );
}
