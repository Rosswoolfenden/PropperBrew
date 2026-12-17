import { defineConfig, devices } from "@playwright/test";
import { apiEnv, apiUrl, appEnv, ports, webEnv } from "./fixtures";

const phone = { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } };

export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // Shelf tests write to the shared database.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: {
    trace: "retain-on-failure",
    // The fake sign-in server (fake-oauth.ts) is host.docker.internal to the auth service; it's this machine.
    launchOptions: { args: ["--host-resolver-rules=MAP host.docker.internal 127.0.0.1"] },
  },
  projects: [
    { name: "web", testMatch: /(web|accounts|reviews|roasters|search|profiles|checkout|auth|reports|uploads|journal|roaster-reviews|follows|subscriptions|site|shopify-sync)\.spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${ports.web}` } },
    { name: "mobile", testMatch: "mobile.spec.ts", use: { ...phone, baseURL: `http://localhost:${ports.mobile}` } },
  ],
  webServer: [
    {
      name: "fake-shopify",
      command: "corepack pnpm exec tsx fake-shopify.ts",
      url: `http://localhost:${ports.fakeShopify}/health`,
    },
    {
      name: "fake-stripe",
      command: "corepack pnpm exec tsx fake-stripe.ts",
      url: `http://localhost:${ports.fakeStripe}/health`,
    },
    {
      name: "fake-oauth",
      command: "corepack pnpm exec tsx fake-oauth.ts",
      url: `http://localhost:${ports.fakeOAuth}/health`,
    },
    {
      name: "fake-push",
      command: "corepack pnpm exec tsx fake-push.ts",
      url: `http://localhost:${ports.fakePush}/health`,
    },
    {
      name: "api",
      cwd: "../apps/api",
      command: "corepack pnpm exec tsx src/index.ts",
      url: `${apiUrl}/health`,
      env: apiEnv,
    },
    {
      name: "web",
      cwd: "../apps/web",
      // A production build: closer to what ships, and it doesn't clash with a local `next dev`.
      // Servers start in order, so the API is up for the build's prerender.
      command: `corepack pnpm exec next build && corepack pnpm exec next start --port ${ports.web}`,
      url: `http://localhost:${ports.web}`,
      env: webEnv,
      timeout: 240_000,
    },
    {
      name: "mobile",
      cwd: "../apps/mobile",
      command: `corepack pnpm exec expo start --web --port ${ports.mobile}`,
      url: `http://localhost:${ports.mobile}`,
      env: { ...appEnv, CI: "1" },
      timeout: 180_000,
    },
  ],
});
