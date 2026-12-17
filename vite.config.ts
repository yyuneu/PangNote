import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";

import { uiGlyphs } from "./scripts/uiGlyphs.mjs";

// Tauri는 고정 포트의 개발 서버를 사용한다.
export default defineConfig({
  plugins: [svelte(), uiGlyphs()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    // Windows의 WebView2(Chromium)만 대상으로 한다.
    target: "chrome105",
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.ts"],
  },
});
