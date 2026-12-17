# Things to set up

Accounts, keys and decisions only you can provide. Everything else runs locally without them (see
README, "Local preview"). Tick items off as they're done; when one is, send over what it says under
**Send**. Secrets go in your own `.env` or `fly secrets set`, never in chat or the repo.

## Now: blocks real testing

- [ ] **Shopify Partner account and a development store**
  - Create a Partner account at partners.shopify.com, then a development store with a few test coffee products.
  - In `apps/shopify-connector`, run `corepack pnpm exec shopify app config link --config dev`. It fills in the dev `client_id`.
  - The app's scopes are already set in `shopify.app.dev.toml` (`write_orders` is the one in-app checkout needs).
  - **Send:** the store domain (`your-store.myshopify.com`). Put `SHOPIFY_API_KEY` / `SHOPIFY_API_SECRET` in `.env`.

- [ ] **Stripe account (test mode first)**
  - Sign up at stripe.com, then turn on **Connect** (Express accounts, UK).
  - Install the Stripe CLI, then run `stripe listen --forward-to localhost:4000/stripe/webhook`. It prints the webhook secret to use locally.
  - Put the test keys in `.env`: `STRIPE_SECRET_KEY=sk_test_…`, `STRIPE_WEBHOOK_SECRET=whsec_…`.
  - **Send:** a message once that's done, and I'll run the whole checkout against real Stripe test mode.
  - For subscriptions, the webhook (and `stripe listen`) also needs `invoice.paid`, `customer.subscription.updated` and `customer.subscription.deleted`.

- [ ] **Anthropic API key** for product enrichment and the bag scanner. Put `ANTHROPIC_API_KEY` in `.env`.

## Staging

Everything is ready in the repo: `apps/api/fly.staging.toml`, `apps/web/fly.staging.toml`, `apps/shopify-connector/shopify.app.staging.toml`, and a manual GitHub Action (README, "CI and staging"). It uses Fly's own addresses, so it needs **no domain**. Steps, in order:

- [ ] **Fly.io account.** Install `flyctl` and run `fly auth login`. Then create both apps (no deploy yet):
  - `fly apps create propperbrew-api-staging`
  - `fly apps create propperbrew-web-staging`
  - If either name is taken, pick another and tell me; the name appears in the configs and the workflow.

- [ ] **A separate Supabase project for staging** (London region).
  - Authentication settings:
    - Site URL `https://propperbrew-web-staging.fly.dev`
    - add `https://propperbrew-web-staging.fly.dev/**` to the redirect URLs (sign-in links, "Continue with Shopify" and confirmation emails come back to several pages)
    - minimum password length 8
    - email confirmation on
  - Storage: create a **public** bucket called `uploads`.
  - Supabase's built-in email sender is fine for staging (a few emails an hour).
  - Put the project URL and anon key (Project settings → API) into `apps/web/fly.staging.toml` under `[build.args]`. Both are public values, so committing them is fine. Or **send** them and I'll do it.

- [ ] **Shopify staging app.** In the Partner dashboard, create an app "PropperBrew (Staging)".
  - In `apps/shopify-connector`, run `corepack pnpm exec shopify app config link --config staging`, then `shopify app deploy --config staging`.
  - Install it on your development store from the website's business sign-in once staging is up.

- [ ] **API secrets.** Run from anywhere with `fly secrets set --app propperbrew-api-staging NAME=value …`:
  - `DATABASE_URL`: Supabase → Connect → **Session pooler** string (the direct one is IPv6-only)
  - `TOKEN_ENCRYPTION_KEY`: `openssl rand -base64 32`, a different one from production
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
  - `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`: from the staging app
  - Optional: `ANTHROPIC_API_KEY`
  - Optional, for in-app checkout: `STRIPE_SECRET_KEY` (test, `sk_test_…`) and `STRIPE_WEBHOOK_SECRET`. The secret comes from a Stripe test-mode webhook endpoint at `https://propperbrew-api-staging.fly.dev/stripe/webhook` with:
    - `checkout.session.completed`, `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`
    - `account.updated` from connected accounts

- [ ] **GitHub secrets** (repo → Settings → Secrets and variables → Actions):
  - `FLY_API_TOKEN`: from `fly tokens create deploy --org personal`
  - `STAGING_DATABASE_URL`: the same session pooler string

- [ ] **Deploy:** Actions → **Deploy staging** → Run workflow. **Send** a message once it's green, and I'll go through the site and app against it.

## Before launch

- [ ] **Domain name**
  - The configs still have placeholders: `api.yourcoffeeapp.co.uk` in `apps/api/fly.toml` and `apps/shopify-connector/shopify.app.toml`.
  - Needed: the website (e.g. `propperbrew.co.uk`), the API (e.g. `api.…`), and an address for sending email.
  - **Send:** the domain.

- [ ] **Supabase production project** (database and sign-in), at supabase.com, London region.
  - **Send:** the project URL and anon key.
  - Set as secrets: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (the API uses it to delete accounts and for "Continue with Shopify").
  - In Authentication settings:
    - turn on email confirmation
    - set the minimum password length to 8
    - set the Site URL to the website
    - add `https://<website>/**` to the redirect URLs (sign-in links, "Continue with Shopify" and confirmation emails come back to several pages)
  - Paste the email templates from `supabase/templates` and the subjects from `compose.yaml` into the email template settings.
  - In Storage, create a **public** bucket called `uploads`, then set `UPLOADS_DRIVER=supabase` on the API. Profile photos, review photos and logos go there.

- [ ] **Email sending (SMTP)** for confirmation and reset emails, with a provider such as Postmark or Resend.
  - Add their DNS records (SPF, DKIM) to the domain.
  - Enter the SMTP details in Supabase, with the sender `hello@<your domain>`.
  - Until then, new accounts don't confirm their email locally (`SKIP_EMAIL_CONFIRMATION`, default `true`). Once this is done, set it to `false` in `.env` so local matches production. In a Supabase project, the same switch is **Confirm email** (Authentication → Sign In / Providers → Email). Keep it on in production.

- [ ] **Hosting**
  - A Fly.io account for the API (`apps/api/fly.toml` is ready).
  - Somewhere to host the website, e.g. Vercel, Fly or Render.
  - `TOKEN_ENCRYPTION_KEY`: generate with `openssl rand -base64 32` and keep it safe. Losing it means every roaster has to reconnect Shopify.
  - Production Stripe and Shopify webhook endpoints:
    - Stripe: `https://<api>/stripe/webhook`, with checkout events plus `account.updated` from connected accounts
    - Shopify: set in the app config

- [ ] **Stripe, live**
  - Finish Stripe's business verification.
  - Set the platform name and branding shown on the payment page.
  - Confirm the 12% commission (`roasters.commission_bps`).
  - Switch to the live keys.

- [ ] **Shopify app, production**
  - Create the production app in the Partner dashboard.
  - Link `shopify.app.toml` with the real domain.
  - Decide on public (App Store listing) or unlisted/custom distribution.

- [ ] **Legal pages and contact details**
  - Terms of service, privacy policy (UK GDPR) and a refunds policy. Stripe and both app stores ask for them.
  - A support email address. The delete-account message currently says "Contact PropperBrew" without one.

## App stores

- [ ] **Apple Developer account** (£79/year). Needed for TestFlight, the App Store, push notifications and Sign in with Apple. The bundle id is set as `uk.co.propperbrew.app`.
- [ ] **Google Play developer account** (one-off fee). The package is set as `uk.co.propperbrew.app`.
- [ ] **Expo (EAS) account** to build and submit the apps, and to hold the push notification keys.
  - Run `eas init` in `apps/mobile`. It adds the project id the app needs to register for push notifications.
  - Make a development build (`eas build --profile development`). Push doesn't work in Expo Go on Android, and iOS needs the Apple account for its push key.

## Sign in with Google and Apple

The buttons are built and tested (README, "Accounts"). They only appear once a provider is listed in `NEXT_PUBLIC_SIGN_IN_PROVIDERS` (website) and `EXPO_PUBLIC_SIGN_IN_PROVIDERS` (app), so nobody sees a button that can't work. Do this once per Supabase project (staging, then production). `<project>` below is the Supabase project's address, e.g. `abcd1234.supabase.co`.

- [ ] **Google**
  - In Google Cloud console → APIs & Services:
    - **OAuth consent screen:** app name PropperBrew, your support email, scopes `email` and `profile`.
    - **Credentials → Create OAuth client ID → Web application.**
      - Authorised JavaScript origin: the website, e.g. `https://propperbrew-web-staging.fly.dev`.
      - Authorised redirect URI: `https://<project>/auth/v1/callback`.
  - In Supabase → Authentication → Sign In / Providers → **Google**: turn it on and paste the client ID and secret.
  - To try it locally first, make a second web client with the redirect URI `http://127.0.0.1:54321/auth/v1/callback`. Put it in `.env` as `GOOGLE_AUTH_ENABLED=true`, `GOOGLE_AUTH_CLIENT_ID`, `GOOGLE_AUTH_SECRET` and `SIGN_IN_PROVIDERS=google`.
  - **Send:** a message once it's on, and I'll add `google` to the provider lists and try it.

- [ ] **Apple** (needs the Apple Developer account above). The App Store requires it once the app offers Google sign-in.
  - In Certificates, Identifiers & Profiles:
    - Turn on **Sign in with Apple** for the App ID `uk.co.propperbrew.app`.
    - Create a **Services ID** (e.g. `uk.co.propperbrew.web`). Under Sign in with Apple, add the domain `<project>` and the return URL `https://<project>/auth/v1/callback`.
    - Create a **Key** with Sign in with Apple, and download the `.p8` file.
  - In Supabase → Authentication → Sign In / Providers → **Apple**:
    - turn it on
    - enter the Services ID and the app's bundle id as client IDs
    - generate the secret from the key, Team ID and Key ID
    - The secret expires after 6 months, so diarise renewing it.
  - **Send:** a message once it's on, and I'll add `apple` to the provider lists.

- [ ] **Return addresses** (Supabase → Authentication → URL Configuration → Redirect URLs). Besides `https://<website>/**` (above), add:
  - `propperbrew://sign-in` (the app)
  - `exp://**` while testing in Expo Go

## Decisions

- [ ] **Who reads reports, and how often.** Reported reviews, recipes and profiles are saved but nobody is told yet (README, "Reports"). The app stores expect reports to be acted on. Options are a daily email digest to the support address, or a small admin page later.
  - **Send:** who should get them.

- [ ] **Merge `feature/roaster-platform` into `main`.** Open the pull request from https://github.com/Rosswoolfenden/PropperBrew/compare/main...feature/roaster-platform (the description is ready; there's no GitHub CLI here to open it for you). CI runs on it automatically.
