import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { plateOcrAssets } from "./scripts/plate-ocr-assets";
export default defineConfig({
  plugins: [react(), plateOcrAssets()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:3001", "/admin-api": "http://127.0.0.1:3002" },
  },
});
