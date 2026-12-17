"use server";

import { revalidatePath } from "next/cache";
import { isSignedIn } from "@/lib/revalidate-auth";

const SLUG = /^[a-z0-9-]{1,80}$/;

/** After a review or recipe is posted: rebuild this coffee's page and discovery. Needs a signed-in caller. */
export async function refreshCoffeePage(accessToken: string, roasterSlug: string, beanSlug: string) {
  if (!SLUG.test(roasterSlug) || !SLUG.test(beanSlug)) return;
  if (!(await isSignedIn(accessToken))) return;
  revalidatePath(`/${roasterSlug}/${beanSlug}`);
  revalidatePath("/");
}
