import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const EXCLUDED = ["**/node_modules/**", "**/dist/**"];

export default defineConfig({
  resolve: { alias: { "@": resolve(".") } },
  test: {
    globals: false,
    projects: [
      { extends: true, test: { name: "node", environment: "node", include: ["**/*.test.ts"], exclude: EXCLUDED } },
      {
        extends: true,
        resolve: { alias: { "@get-bb/plugin-sdk/app": resolve("./test/plugin-sdk-app.tsx") } },
        test: { name: "dom", environment: "jsdom", include: ["**/*.test.tsx"], exclude: EXCLUDED },
      },
    ],
  },
});
