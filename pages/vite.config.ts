import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const here = new URL(".", import.meta.url).pathname

export default defineConfig({
  root: here,
  plugins: [react()],
  // The avatars, the font and the logo come from the landing page. There is no dev server: the service only
  // answers its own address, so the built pages are looked at through it, or through test/stand-in.ts.
  // Nothing goes inside the code as data: addresses, because the service's security rules don't allow them.
  build: { outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: [`${here}index.html`, `${here}stage.html`] } },
})
