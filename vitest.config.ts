import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "plugins/*/**/*.test.ts"],
    env: { GLOUBI_DB: ":memory:" },
  },
});
