import assert from "node:assert/strict";
import { test } from "node:test";
import { socialSignInError, socialSignIns } from "./auth";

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
