import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const dashboardDir = fileURLToPath(new URL(".", import.meta.url));

// The dashboard imports Convex generated types from ../backend when functions are added.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: null,
      manifest: false,
      includeAssets: ["favicon.ico", "favicon-32.png", "favicon.svg", "icon-192.png", "icon-512.png"],
      workbox: {
        cacheId: "shop-pwa-password-hash",
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/(?:query|mutation|login|logout|me|status|upload|files)(?:\/|$)/],
        globPatterns: ["**/*.{js,css,html,ico,png,svg,json,webmanifest}"],
      },
    }),
  ],
  resolve: {
    alias: {
      crypto: path.resolve(dashboardDir, "src/lib/emptyCrypto.ts"),
    },
  },
  optimizeDeps: {
    include: ["bcryptjs"],
  },
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(dashboardDir, "..")],
    },
  },
});
