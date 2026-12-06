/** The shortest password we accept (the auth service is set to the same). */
export const MIN_PASSWORD = 8;

/** Plain words for the auth service's errors. */
export function authMessage(error: { code?: string; message: string; name?: string; status?: number }) {
  // Never got an answer: offline, the server's down, or it took too long.
  if (error.name === "AuthRetryableFetchError" || error.status === 0) {
    return "We couldn't reach PropperBrew. Check your connection and try again.";
  }
  switch (error.code) {
    case "invalid_credentials":
      return "That email and password don't match an account.";
    case "user_already_exists":
    case "email_exists":
      return "There's already an account with that email. Sign in instead.";
    case "email_not_confirmed":
      return "Confirm your email first: we sent you a link when you signed up.";
    case "weak_password":
      return `Use at least ${MIN_PASSWORD} characters for your password.`;
    case "same_password":
      return "That's your current password. Choose a new one.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many attempts. Wait a minute, then try again.";
    case "email_address_invalid":
    case "validation_failed":
      return "Enter a valid email address.";
    default:
      return error.message;
  }
}

/** Sign in with another account: the buttons we know how to show. */
export const SOCIAL_SIGN_IN = { google: "Google", apple: "Apple" } as const;
export type SocialSignIn = keyof typeof SOCIAL_SIGN_IN;
export const isSocialSignIn = (id: unknown): id is SocialSignIn => typeof id === "string" && id in SOCIAL_SIGN_IN;

/**
 * Which "Continue with…" buttons to show, from a setting like "google,apple": only providers that
 * have been set up in the auth service, so there's never a button that can't work. `google:keycloak`
 * sends the Google button through another provider the auth service knows (the tests use a fake one).
 */
export function socialSignIns(setting: string | undefined | null): { id: SocialSignIn; label: string; provider: string }[] {
  return (setting ?? "")
    .split(",")
    .map((entry) => entry.trim().split(":"))
    .flatMap(([id, provider]) => (isSocialSignIn(id) ? [{ id, label: SOCIAL_SIGN_IN[id], provider: provider || id }] : []));
}

/** What to say when they come back from a provider without signing in (the reason is in the URL fragment). */
export function socialSignInError(hash: string, label: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const error = params.get("error");
  if (!error) return null;
  return error === "access_denied"
    ? `You didn't finish signing in with ${label}. Try again, or use your email.`
    : `We couldn't sign you in with ${label}. Try again, or use your email.`;
}
