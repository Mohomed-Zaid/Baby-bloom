import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { xprinterWindowsBridgePlugin } from './scripts/xprinter-vite-plugin.mjs'

export default defineConfig({
  plugins: [react(), tailwindcss(), xprinterWindowsBridgePlugin()],
  server: { port: 5173 },
})
