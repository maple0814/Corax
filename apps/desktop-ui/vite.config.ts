import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Keep WebKit's immutable optimized chunks separate from older dev builds.
  cacheDir: "node_modules/.vite-corax-desktop",
  server: {
    host: "127.0.0.1",
    strictPort: true,
    port: 4173,
    proxy: {
      "/corax": {
        target: "http://127.0.0.1:4310",
        rewrite: (path) => path.replace(/^\/corax/, ""),
        ws: true,
        configure: (proxy) => {
          // Same-origin fetches omit Origin. Preserve the loopback origin when Vite
          // forwards the request so the Runner can keep its origin gate enabled.
          proxy.on("proxyReq", (request) => {
            if (!request.getHeader("origin"))
              request.setHeader("origin", "http://127.0.0.1:4173");
          });
        },
      },
    },
  },
});
