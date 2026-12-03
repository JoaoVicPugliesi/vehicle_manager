import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  server: {
    fs: {
      allow: [
        ".",
        "../server/src/application/import-review.ts",
        "../server/src/domain/validation.ts",
        "../server/src/domain/errors.ts",
        "../server/node_modules/csv-parse",
      ],
    },
  },
  plugins: [react()],
  test: { environment: "jsdom", setupFiles: ["./src/tests/setup.js"] },
});
