import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// 単体試験の設定。DOMParser などを使うため jsdom で動かす
export default defineConfig({
    resolve: {
        // tsconfig の `@/*` と同じ別名
        alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
    },
    test: {
        environment: "jsdom",
        include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    },
});
