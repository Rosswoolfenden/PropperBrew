import { apiAs } from "./trpc";

/**
 * Who may ask for pages to be rebuilt. Server actions are public endpoints, so without this anyone
 * could make the site regenerate its pages over and over.
 */
export async function isSignedIn(accessToken: unknown): Promise<boolean> {
  if (typeof accessToken !== "string" || !accessToken) return false;
  try {
    await apiAs(accessToken).me.get.query();
    return true;
  } catch {
    return false;
  }
}

/** Signed in, and on the team of the roaster with this slug. */
export async function isRoasterMember(accessToken: unknown, roasterSlug: string): Promise<boolean> {
  if (typeof accessToken !== "string" || !accessToken) return false;
  try {
    const { roasters } = await apiAs(accessToken).business.me.query();
    return roasters.some((r) => r.slug === roasterSlug);
  } catch {
    return false;
  }
}
