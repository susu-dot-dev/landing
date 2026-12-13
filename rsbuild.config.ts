import { defineConfig } from "@rsbuild/core";
import { pluginReact } from "@rsbuild/plugin-react";
import { pluginTailwindcss } from "@rsbuild/plugin-tailwindcss";
import { mockApiMiddleware } from "./dev/mockApi.ts";

// Static, client-only SPA: `rsbuild build` writes dist/, which is uploaded to
// S3/R2 and served as-is. There is no server runtime.
// The UI is served from https://susu.dev, but authsu lives on https://auth.susu.dev, so a
// production build must call that origin (credentialed CORS) instead of a relative /api.
// Dev keeps relative paths so the proxy below applies. PUBLIC_API_BASE_URL overrides either.
const apiBaseUrl =
  process.env.PUBLIC_API_BASE_URL ??
  (process.env.NODE_ENV === "production" ? "https://auth.susu.dev" : "");

// Where a signed-in user is sent: the app. Production goes to https://app.susu.dev; dev and
// tests go to the local app on :9894. PUBLIC_APP_URL overrides either.
const appUrl =
  process.env.PUBLIC_APP_URL ??
  (process.env.NODE_ENV === "production" ? "https://app.susu.dev" : "http://localhost:9894");

const mockApiEnabled = process.env.MOCK_API === "1";

export default defineConfig({
  plugins: [pluginReact(), pluginTailwindcss()],
  source: {
    entry: { index: "./src/index.tsx" },
    define: {
      __API_BASE_URL__: JSON.stringify(apiBaseUrl),
      __APP_URL__: JSON.stringify(appUrl),
    },
  },
  resolve: {
    alias: { "@": "./src" },
  },
  html: {
    template: "./src/index.html",
    // Keep <title> and all <meta> tags authored in src/index.html so Rsbuild's
    // defaults (charset, viewport, title) never duplicate or clobber them.
    title: "susu.dev",
    meta: () => ({}),
  },
  output: {
    // Hashed filenames under static/ are safe to cache forever; index.html is not.
    filenameHash: true,
    cleanDistPath: true,
  },
  server: {
    // authsu allows credentialed calls from exactly one origin, its UI_ORIGIN, and `make dev`
    // sets that to http://localhost:3000. A passkey is bound to that origin too, so the dev
    // server must stay on 3000 (fail rather than drift to 3001 and hit a CORS error).
    // Production must serve this app from https://susu.dev, the origin the passkeys were
    // registered on; it calls authsu directly at https://auth.susu.dev (see apiBaseUrl).
    port: 3000,
    strictPort: true,
    // Copy public/ assets (og-image.svg, robots.txt) cleanly into dist/.
    publicDir: { name: "public", copyOnBuild: true },
    // Client-side routing: unknown paths serve index.html (dev and preview).
    historyApiFallback: true,
    // Same-origin API in dev: run authsu with `make dev` (:8787), or set MOCK_API=1.
    ...(mockApiEnabled
      ? {}
      : {
          proxy: {
            "/api": { target: "http://localhost:8787", changeOrigin: true },
            "/oauth/userinfo": { target: "http://localhost:8787", changeOrigin: true },
            "/picture": { target: "http://localhost:8787", changeOrigin: true },
          },
        }),
  },
  ...(mockApiEnabled
    ? {
        dev: {
          setupMiddlewares: [
            (middlewares) => {
              middlewares.unshift(mockApiMiddleware);
            },
          ],
        },
      }
    : {}),
});
