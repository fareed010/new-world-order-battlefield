import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import AudioBinder from "./audio/AudioBinder";
import ToastHost from "./toasts/ToastHost";
import InviteWatcher from "./shell/InviteWatcher";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const DESCRIPTION = "Real-time strategy in the browser: pick a nation, build a base, outmaneuver your rivals.";

export const metadata: Metadata = {
  // Absolute URLs for the link previews (invite links pasted into chat apps unfurl with an image).
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "Frontline Command", template: "%s · Frontline Command" },
  description: DESCRIPTION,
  openGraph: { siteName: "Frontline Command", type: "website", title: "Frontline Command", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#04070b",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <AudioBinder />
        {/* App-wide toasts and the invite watcher (docs/player-flows.md 7.7); Suspense: they read the URL. */}
        <Suspense fallback={null}>
          <ToastHost />
          <InviteWatcher />
        </Suspense>
      </body>
    </html>
  );
}
