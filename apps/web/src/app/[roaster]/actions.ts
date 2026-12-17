"use server";

import { revalidatePath } from "next/cache";
import { isRoasterMember, isSignedIn } from "@/lib/revalidate-auth";

const SLUG = /^[a-z0-9-]{1,80}$/;

/**
 * After a roaster edits their profile or recommendations, or someone reviews the roaster: rebuild
 * their page, a coffee page, and discovery. Needs a signed-in caller (their access token).
 */
export async function refreshRoasterPages(accessToken: string, roasterSlug: string, beanSlug?: string) {
  if (!SLUG.test(roasterSlug) || (beanSlug !== undefined && !SLUG.test(beanSlug))) return;
  if (!(await isSignedIn(accessToken))) return;
  revalidatePath(`/${roasterSlug}`);
  if (beanSlug) revalidatePath(`/${roasterSlug}/${beanSlug}`);
  revalidatePath("/");
}

/**
 * After a roaster turns on payouts or changes delivery: every coffee page shows how to buy, so
 * rebuild them all. The costly one, so only for that roaster's own team.
 */
export async function refreshAllCoffeePages(accessToken: string, roasterSlug: string) {
  if (!SLUG.test(roasterSlug)) return;
  if (!(await isRoasterMember(accessToken, roasterSlug))) return;
  revalidatePath(`/${roasterSlug}`);
  revalidatePath("/[roaster]/[bean]", "page");
}
