/**
 * A stand-in for Google and Apple in the e2e tests. The auth service can't be pointed anywhere but
 * the real Google and Apple, so the tests send both buttons through its Keycloak provider (see
 * NEXT_PUBLIC_SIGN_IN_PROVIDERS in fixtures.ts), which this pretends to be: a sign-in page where
 * you type who you are, then the code exchange and user info the auth service asks for.
 *
 * The browser and the auth service (in Docker) both reach it as host.docker.internal: Chrome is
 * told that's this machine (playwright.config.ts), Docker already knows (e2e/compose.oauth.yaml).
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { ports } from "./fixtures";

type Person = { email: string; name: string };
const codes = new Map<string, Person>();
const tokens = new Map<string, Person>();

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const redirect = (res: ServerResponse, to: string) => {
  res.writeHead(302, { location: to });
  res.end();
};
const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => resolve(data));
  });
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const back = (redirectUri: string, params: Record<string, string>) => {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const q = Object.fromEntries(url.searchParams);
  if (url.pathname === "/health") return json(res, 200, { ok: true });

  // The provider's sign-in page.
  if (url.pathname === "/protocol/openid-connect/auth") {
    if (!q.redirect_uri || !q.state || q.response_type !== "code") return json(res, 400, { error: "invalid_request" });
    const hidden = `<input type="hidden" name="redirect_uri" value="${escape(q.redirect_uri)}"><input type="hidden" name="state" value="${escape(q.state)}">`;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(`<!doctype html><title>Fake sign-in</title><h1>Fake sign-in</h1>
      <form action="/approve" method="get">${hidden}
        <label>Email <input name="email" type="email"></label>
        <label>Name <input name="name"></label>
        <button>Continue</button>
      </form>
      <form action="/cancel" method="get">${hidden}<button>Cancel</button></form>`);
  }
  if (url.pathname === "/approve") {
    const code = randomBytes(12).toString("hex");
    codes.set(code, { email: q.email ?? "", name: q.name ?? "" });
    return redirect(res, back(q.redirect_uri!, { code, state: q.state! }));
  }
  if (url.pathname === "/cancel") {
    return redirect(res, back(q.redirect_uri!, { error: "access_denied", error_description: "The person cancelled", state: q.state! }));
  }

  // The auth service, server to server: swap the code for a token, then ask who it is.
  if (url.pathname === "/protocol/openid-connect/token" && req.method === "POST") {
    const form = new URLSearchParams(await readBody(req));
    const person = codes.get(form.get("code") ?? "");
    if (!person) return json(res, 400, { error: "invalid_grant" });
    codes.delete(form.get("code")!);
    const token = randomBytes(16).toString("hex");
    tokens.set(token, person);
    return json(res, 200, { access_token: token, token_type: "Bearer", expires_in: 3600 });
  }
  if (url.pathname === "/protocol/openid-connect/userinfo") {
    const person = tokens.get((req.headers.authorization ?? "").replace(/^Bearer /, ""));
    if (!person) return json(res, 401, { error: "invalid_token" });
    return json(res, 200, { sub: `fake-${person.email}`, email: person.email, email_verified: true, name: person.name });
  }

  json(res, 404, { error: `fake sign-in has no ${req.method} ${url.pathname}` });
}).listen(ports.fakeOAuth, () => console.info(`Fake sign-in on :${ports.fakeOAuth}`));
