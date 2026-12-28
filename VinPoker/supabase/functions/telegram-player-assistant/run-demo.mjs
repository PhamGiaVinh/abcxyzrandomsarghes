import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Run from this directory after deno cache --frozen demo.ts.
// grammY's debug dependency enumerates process.env. Pass no bot or API keys.
const env = {};
for (
  const key of ["DENO_DIR", "SystemRoot", "HOME", "USERPROFILE", "TEMP", "TMP"]
) {
  if (process.env[key]) env[key] = process.env[key];
}
const result = spawnSync(process.argv[2] || "deno", [
  "run",
  "--cached-only",
  "--frozen",
  "--allow-env",
  "demo.ts",
], {
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env,
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
