import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const here = new URL(".", import.meta.url).pathname

export default defineConfig({
  root: here,
  plugins: [react()],
  // The avatars, the font and the logo come from the landing page.
  server: { port: 4181, strictPort: true, fs: { allow: [`${here}..`] }, proxy: { "/line": { target: "ws://127.0.0.1:4180", ws: true }, "/file": "http://127.0.0.1:4180" } },
  // Nothing goes inside the code as data: addresses, because the service's security rules don't allow them.
  build: { outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: [`${here}index.html`, `${here}stage.html`] } },
})
