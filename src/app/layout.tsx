import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import AudioBinder from "./audio/AudioBinder";
import ToastHost from "./toasts/ToastHost";
import InviteWatcher from "./shell/InviteWatcher";
import MotionBinder from "./shell/MotionBinder";
import { PROFILE_KEY } from "@/lib/profile";
import { geistMono, geistSans } from "./fonts";

const DESCRIPTION = "Real-time strategy in the browser: pick a nation, build a base, outmaneuver your rivals.";

// Absolute base for link-preview URLs: NEXT_PUBLIC_SITE_URL, else the Vercel production domain, else
// the deployment's own URL (previews), else local dev. Setting metadataBase turns off Next's own
// Vercel fallback, so it is repeated here.
const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000");

export const metadata: Metadata = {
  // Absolute URLs for the link previews (invite links pasted into chat apps unfurl with an image).
  metadataBase: new URL(SITE_URL),
  title: { default: "Frontline Command", template: "%s · Frontline Command" },
  description: DESCRIPTION,
  openGraph: { siteName: "Frontline Command", type: "website", title: "Frontline Command", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#04070b",
  colorScheme: "dark",
};

// Settings > Reduced motion before first paint (MotionBinder keeps it in sync after hydration), so a
// page opened straight from an invite link never shows one animated frame against the setting.
const MOTION_BOOT_SCRIPT = `try{var m=(JSON.parse(localStorage.getItem(${JSON.stringify(PROFILE_KEY)})||"{}").prefs||{}).reducedMotion;if(m==="on"||m==="off")document.documentElement.dataset.motion=m==="on"?"reduce":"full"}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // MOTION_BOOT_SCRIPT may set data-motion before hydration.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <AudioBinder />
        <MotionBinder />
        {/* App-wide toasts and the invite watcher (docs/player-flows.md 7.7); Suspense: they read the URL. */}
        <Suspense fallback={null}>
          <ToastHost />
          <InviteWatcher />
        </Suspense>
      </body>
    </html>
  );
}
