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
import { SITE_NAME } from "@/lib/pageMetadata";
import { DESCRIPTION, PREVIEW } from "@/lib/preview";
import { SITE_URL } from "@/lib/siteUrl";
import { geistMono, geistSans } from "./fonts";
import { menuFont } from "./menu/font";

const TITLE = "New World Order Battlefield: free 3D war strategy game in your browser";
/** For search engines: what this is, in their own words (schema.org). */
const ABOUT = {
  "@context": "https://schema.org",
  "@type": "VideoGame",
  name: SITE_NAME,
  url: SITE_URL,
  description: DESCRIPTION,
  image: new URL(PREVIEW.url, SITE_URL).href,
  genre: ["Real-time strategy", "War game"],
  gamePlatform: "Web browser",
  applicationCategory: "Game",
  operatingSystem: "Any",
  playMode: ["SinglePlayer", "MultiPlayer", "CoOp"],
  isAccessibleForFree: true,
  license: "https://opensource.org/license/mit",
  offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
};

export const metadata: Metadata = {
  // Absolute URLs for the link previews (invite links pasted into chat apps unfurl with an image).
  metadataBase: new URL(SITE_URL),
  title: { default: TITLE, template: `%s · ${SITE_NAME}` },
  // Of every page its own address, without what follows the "?".
  alternates: { canonical: "./" },
  description: DESCRIPTION,
  openGraph: { siteName: SITE_NAME, type: "website", url: "./", title: TITLE, description: DESCRIPTION, images: [PREVIEW] },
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
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ABOUT) }} />
      </head>
      <body className="min-h-full flex flex-col">
        <noscript>
          <p className="fixed inset-x-0 top-0 z-50 bg-[#f2b03d] p-3 text-center text-[16px] font-semibold text-black">This game needs JavaScript. Switch it on in your browser and reload the page.</p>
        </noscript>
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
