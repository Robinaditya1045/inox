/// <reference types="vitest/config" />
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { fileURLToPath, URL } from "node:url"

// https://vite.dev/config/
export default defineConfig({
  // The portal is normally served from the root of its own origin (Vercel, or
  // the dev server), but the Oracle deployment mounts it under /admin/ on the
  // same host as the API so the session cookie applies without a handover.
  // Asset URLs are baked in at build time, so that prefix has to be set here.
  base: process.env.ADMIN_BASE_PATH ?? "/",

  // The whole portal is authored in Tailwind class syntax, but Tailwind was
  // never installed — src/index.css hand-defined ~107 of the ~390 classes in
  // use, so the other three quarters silently did nothing (e.g. the outline
  // button's bg-zinc-900/60 left it white-on-white and unreadable).
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 3000,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        changeOrigin: true,
        ws: true,
        configure: (proxy) => {
          proxy.on("error", (err) => {
            // Suppress ECONNRESET / ECONNREFUSED terminal spam when backend reconnects or restarts
            if (
              err.message &&
              (err.message.includes("ECONNRESET") ||
                err.message.includes("ECONNREFUSED") ||
                err.message.includes("EPIPE"))
            ) {
              return
            }
            console.warn(`[vite proxy error] ${err.message}`)
          })
          proxy.on("proxyReqWs", (_proxyReq, _req, socket) => {
            socket.on("error", (err) => {
              if (
                err.message &&
                (err.message.includes("ECONNRESET") ||
                  err.message.includes("ECONNREFUSED") ||
                  err.message.includes("EPIPE"))
              ) {
                return
              }
              console.warn(`[vite ws proxy socket error] ${err.message}`)
            })
          })
        },
      },
      "/metrics": {
        target: "http://localhost:8080",
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("error", (err) => {
            if (err.message && (err.message.includes("ECONNRESET") || err.message.includes("ECONNREFUSED"))) {
              return
            }
          })
        },
      },
      "/media": {
        target: "http://localhost:8080",
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("error", (err) => {
            if (err.message && (err.message.includes("ECONNRESET") || err.message.includes("ECONNREFUSED"))) {
              return
            }
          })
        },
      },
    },
  },
  test: {
    // Pure logic runs in Node; a file that needs the DOM opts in with a
    // `// @vitest-environment jsdom` comment.
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
