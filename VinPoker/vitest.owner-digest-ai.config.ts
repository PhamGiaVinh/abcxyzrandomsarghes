import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["supabase/functions/owner-daily-digest-ai/**/*.test.ts"],
    exclude: ["node_modules", "dist"],
  },
});
