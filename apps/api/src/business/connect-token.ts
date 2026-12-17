/**
 * Connecting a Shopify store to a business account takes two signed, short-lived tokens:
 *
 * - The connect token carries the account through Shopify's OAuth redirect ("link" in the URL).
 * - The claim token comes back from the OAuth callback to the dashboard, which redeems it as the
 *   signed-in account (business.claimStore). The store is only joined if that account is the one
 *   the connect token named.
 *
 * The callback never joins anyone itself: the browser finishing OAuth isn't necessarily the one
 * that started it. Someone could send their own connect link to a store's owner, and the owner's
 * click would otherwise add the sender to the store's team.
 */
import { hkdfSync } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { env } from "../env";

/** Its own key, derived from TOKEN_ENCRYPTION_KEY, so these tokens and encrypted Shopify tokens never share one. */
const key = new Uint8Array(hkdfSync("sha256", Buffer.from(env.TOKEN_ENCRYPTION_KEY, "base64"), "", "propperbrew shopify connect tokens", 32));
const CONNECT = "shopify-connect";
const CLAIM = "shopify-claim";

export const connectToken = (userId: string) =>
  new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(userId).setAudience(CONNECT).setExpirationTime("10m").sign(key);

/** The account id, or null if the token is missing, tampered with or expired. */
export async function readConnectToken(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key, { audience: CONNECT });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

/** After OAuth: "the account `userId` asked to connect `roasterId`", for the dashboard to redeem. */
export const claimToken = (userId: string, roasterId: string) =>
  new SignJWT({ roasterId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId).setAudience(CLAIM).setExpirationTime("10m").sign(key);

/** Who asked to connect which roaster, or null if the claim is missing, tampered with or expired. */
export async function readClaimToken(token: string): Promise<{ userId: string; roasterId: string } | null> {
  try {
    const { payload } = await jwtVerify(token, key, { audience: CLAIM });
    return payload.sub && typeof payload.roasterId === "string" ? { userId: payload.sub, roasterId: payload.roasterId } : null;
  } catch {
    return null;
  }
}
