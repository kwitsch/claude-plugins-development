import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      { find: "@shared", replacement: fileURLToPath(new URL("./development/shared/src", import.meta.url)) },
    ],
  },
});
