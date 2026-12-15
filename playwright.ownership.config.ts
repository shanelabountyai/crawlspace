import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// PRD-09 with CRAWLSPACE_OWNERSHIP_ENABLED=1. Uses the default build (the flag is read at run time, not baked in):
//   npm run build && npm run e2e:ownership
// The default suite (`npm run e2e`) and the base-path suite run with the flag unset, as production does, and
// e2e/ownership-off.spec.ts checks the form offers no questionnaire there.
export default defineConfig({
  ...base,
  testIgnore: undefined,
  testMatch: "ownership.spec.ts",
  use: { baseURL: "http://127.0.0.1:7901", trace: "retain-on-failure", acceptDownloads: true, ...devices["Desktop Chrome"] },
  webServer: {
    command: "npx tsx scripts/e2e-server.ts",
    url: "http://127.0.0.1:7901/",
    timeout: 120_000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    env: { CRAWLSPACE_OWNERSHIP_ENABLED: "1", E2E_OWNERSHIP: "1" },
  },
});
