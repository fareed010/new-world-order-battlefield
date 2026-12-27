import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import AudioBinder from "./audio/AudioBinder";
import ToastHost from "./toasts/ToastHost";
import InviteWatcher from "./shell/InviteWatcher";
import MotionBinder from "./shell/MotionBinder";
import UsageStats from "./shell/UsageStats";
import { MENU_BOOT_SCRIPT } from "./menu/boot";
import { PROFILE_KEY } from "@/lib/profile";
import { SITE_URL } from "@/lib/siteUrl";
import { geistMono, geistSans } from "./fonts";
import { menuFont } from "./menu/font";

const DESCRIPTION = "Real-time strategy in the browser: pick a nation, build a base, outmaneuver your rivals.";

export const metadata: Metadata = {
  // Absolute URLs for the link previews (invite links pasted into chat apps unfurl with an image).
  metadataBase: new URL(SITE_URL),
  title: { default: "New World Order Battlefield", template: "%s · New World Order Battlefield" },
  description: DESCRIPTION,
  openGraph: { siteName: "New World Order Battlefield", type: "website", title: "New World Order Battlefield", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#07090c",
  colorScheme: "dark",
};

// Settings > Reduced motion before first paint (MotionBinder keeps it in sync after hydration), so a
// page opened straight from an invite link never shows one animated frame against the setting.
const MOTION_BOOT_SCRIPT = `try{var m=(JSON.parse(localStorage.getItem(${JSON.stringify(PROFILE_KEY)})||"{}").prefs||{}).reducedMotion;if(m==="on"||m==="off")document.documentElement.dataset.motion=m==="on"?"reduce":"full"}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${menuFont.variable} h-full antialiased`}
      // The boot scripts may set data-motion, data-menu-seen and the menu's picture before hydration.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: `${MOTION_BOOT_SCRIPT};${MENU_BOOT_SCRIPT}` }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <AudioBinder />
        <MotionBinder />
        {/* App-wide toasts and the invite watcher (docs/player-flows.md 7.7); Suspense: they read the URL. */}
        <Suspense fallback={null}>
          <ToastHost />
          <InviteWatcher />
          <UsageStats />
        </Suspense>
      </body>
    </html>
  );
}
