import { existsSync } from "node:fs";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The music, the announcer and a few effects are not in the repository (docs/audio.md). Without them nothing asks for them.
  env: { NEXT_PUBLIC_GENERATED_AUDIO: existsSync("public/audio/music/menu_lobby_loop.mp3") ? "1" : "0" },
  cacheComponents: true,
  partialPrefetching: true,
  // The dev-tools badge sat on the bottom-left support-power button in every match. Build and runtime
  // errors still surface in dev without it.
  devIndicators: false,
  // Browsers ask for /favicon.ico on pages whose <link rel="icon"> is not in the first bytes of the
  // document (the /play shell streams), which logged a 404 on every match start (playtest 6).
  // Serve the app icon there too.
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.svg" }];
  },
  // The battlefield's pictures are megabytes and change with a release at most: play from the browser's copy,
  // and look for a newer one in the background.
  async headers() {
    const kept = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }];
    return [
      { source: "/terrain/:file*", headers: kept },
      { source: "/geo/:file*", headers: kept },
      { source: "/menu/:file*", headers: kept },
    ];
  },
  turbopack: {
    // A 3D render module that does not compile would answer every page that reaches it with a 500.
    // In development its import() rejects instead, and World3D switches off that module alone and logs why.
    ignoreIssue: process.env.NODE_ENV === "development" ? [{ path: /game3d\/(terrain|structures|units|camera|sky|globe|fx)\// }] : [],
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
