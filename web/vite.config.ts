// Web 版 GUI のビルドと開発サーバ。配信の場所はサーバの /app/。
// 開発サーバ(5173)は /api をゲームサーバへ中継する(CORS は要らない)。中継先は ECOLOGRID_API(既定 http://server:8000)。
import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "/app/",
  server: {
    host: true,
    port: 5173,
    proxy: { "/api": process.env.ECOLOGRID_API ?? "http://server:8000" },
  },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
  test: { include: ["test/**/*.test.ts"], environment: "node" },
});
