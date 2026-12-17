import assert from "node:assert/strict";
import { test } from "node:test";
import { authMessage, socialSignInError, socialSignIns } from "./auth";

test("the buttons come from the setting, in its order, and only ones we know", () => {
  assert.deepEqual(socialSignIns("apple, google,github,"), [
    { id: "apple", label: "Apple", provider: "apple" },
    { id: "google", label: "Google", provider: "google" },
  ]);
  assert.deepEqual(socialSignIns("google:keycloak"), [{ id: "google", label: "Google", provider: "keycloak" }]);
  assert.deepEqual(socialSignIns(undefined), []);
  assert.deepEqual(socialSignIns(""), []);
});

test("coming back without signing in says why", () => {
  assert.equal(socialSignInError("#error=access_denied&error_description=Cancelled", "Google"), "You didn't finish signing in with Google. Try again, or use your email.");
  assert.equal(socialSignInError("#error=server_error", "Apple"), "We couldn't sign you in with Apple. Try again, or use your email.");
  assert.equal(socialSignInError("#access_token=abc", "Google"), null);
  assert.equal(socialSignInError("", "Google"), null);
});

test("no answer from the auth service says so, rather than its raw error", () => {
  assert.equal(authMessage({ name: "AuthRetryableFetchError", message: "Aborted", status: 0 }), "We couldn't reach PropperBrew. Check your connection and try again.");
  assert.equal(authMessage({ code: "invalid_credentials", message: "Invalid login credentials", status: 400 }), "That email and password don't match an account.");
});

test("roaster addresses avoid the site's own pages and other roasters", async () => {
  const { freeRoasterSlug, RESERVED_ROASTER_SLUGS } = await import("./format");
  const takenBy = (slugs: string[]) => async (slug: string) => slugs.includes(slug);
  assert.equal(await freeRoasterSlug("north-star", takenBy([])), "north-star");
  assert.equal(await freeRoasterSlug("search", takenBy([])), "search-2");
  assert.equal(await freeRoasterSlug("north-star", takenBy(["north-star", "north-star-2"])), "north-star-3");
  assert.equal(await freeRoasterSlug("", takenBy([])), "roaster");
  assert.ok(RESERVED_ROASTER_SLUGS.has("business"));
});

test("every page at the website's top level is a reserved roaster address", async () => {
  const { readdirSync } = await import("node:fs");
  const { RESERVED_ROASTER_SLUGS } = await import("./format");
  const app = new URL("../../../apps/web/src/app/", import.meta.url);
  const pages = readdirSync(app, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !/^[[(_@]/.test(d.name))
    .map((d) => d.name);
  assert.ok(pages.length > 5);
  for (const page of pages) assert.ok(RESERVED_ROASTER_SLUGS.has(page), `/${page} isn't in RESERVED_ROASTER_SLUGS`);
});
