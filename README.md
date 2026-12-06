# PropperBrew

Vivino for UK specialty coffee: reviews, community brew recipes, a bag scanner, and a marketplace fed directly from roasters' Shopify stores.

```
apps/
  api/                Hono + tRPC on Node. Shopify OAuth & webhooks, Claude enrichment, jobs. Deploys to Fly (lhr).
  web/                Next.js 16 (App Router). SSR bean pages with Product JSON-LD for SEO.
  mobile/             Expo SDK 58 + Expo Router. Discover, bag scanner, bean page, shelf.
  shopify-connector/  Shopify CLI app config only (shopify.app.toml). The backend lives in apps/api.
packages/
  shared/             Zod schemas, enums, rest-window + formatting helpers (used everywhere).
  db/                 Drizzle schema + client. Migrations are generated into supabase/migrations.
supabase/             Local Postgres 17, auth, storage.
```

## Getting started

Accounts and keys still to set up (Shopify, Stripe, Supabase, app stores…) are listed in [SETUP.md](SETUP.md).

```sh
nvm use                          # Node 24 (.nvmrc); Expo SDK 58 needs Node 22.13 or later
corepack enable                  # provides pnpm (version pinned in package.json)
pnpm install
cp .env.example .env             # fill in TOKEN_ENCRYPTION_KEY (openssl rand -base64 32), Shopify + Anthropic keys
supabase start                   # local Postgres/Auth/Storage (needs Docker + the Supabase CLI)
supabase db reset                # applies supabase/migrations
pnpm dev                         # api :4000, web :3000, expo
```

To work against a real Shopify dev store, run the connector instead of the plain API dev server. The Shopify CLI starts `apps/api` behind a tunnel and points the webhooks at it:

```sh
pnpm --filter @propperbrew/shopify-connector dev:shopify
```

Schema changes: edit `packages/db/src/schema.ts`, run `pnpm db:generate`, then `supabase db reset` locally or `supabase db push` for production.

## How it works

**Canonical bean vs. Shopify listing.** `coffee_beans` is what people review and write recipes for. `shopify_products` and `shopify_variants` are the buyable links. When a roaster deletes a product, the bean is archived and its page stays live without a buy button. When a roaster reuses a product for a new lot (the extracted bean name changes), a new bean is created and the old one is archived, so its reviews never end up attached to the wrong coffee.

**Webhooks.** Every topic is HMAC-verified, written to `webhook_events` (deduped by `X-Shopify-Event-Id`) and acknowledged straight away. Processing happens afterwards, because LLM enrichment can take longer than Shopify's 5-second limit. A sweeper retries anything that failed or was interrupted, up to 5 attempts.

**Stock.** Many indie roasters roast to order with inventory tracking off, or set to "continue selling". Those variants are marked `always_available`. `inventory_levels/update` only toggles stock on tracked variants.

**Enrichment.** `apps/api/src/enrichment/claude.ts` sends the product title, variants and description to Claude (`claude-opus-5-5`, low effort, structured output validated by the shared Zod schema). It gets back origin, process, varietals, altitude and tasting notes, and decides whether the product is coffee at all. It only re-runs when the title or description hash changes. Specs a human has verified (`specs_verified`) are never overwritten. Without `ANTHROPIC_API_KEY`, beans are created from the product title only.

**Bag scanner.** The phone takes a photo, Claude vision reads the roaster and bean name, and `pg_trgm` fuzzy-matches them to beans.

**Discovery and ordering.** `roasters.discover` returns roasters with something in stock, newest first, each with up to 8 of their coffees and a "from" price. Both apps lay these out like the Stitch Roaster Discovery screen: a roaster spotlight, "The Collection" grid of roasters, the newest arrivals, then a horizontally scrolling row per roaster (styled after Curated Collections). On a coffee's page you pick a size and quantity, then check out on the roaster's Shopify store (in an in-app browser sheet on mobile).

**App navigation.** The app has the bottom tabs from the Stitch designs: Explore (discovery), Journal (your shelf and brews), Basket (only when in-app checkout is on, with a count badge) and Profile. Scanning a bag is in the header of Explore and Journal. Everything else (coffees, recipes, roasters, search, checkout, account) opens on top of the tabs. The tabs live in `apps/mobile/app/(tabs)`.

**Search.** `beans.search` matches words against the coffee's full-text index, its name, its roaster's name and its tasting notes (symbols such as `%` are matched literally). Results can be filtered by origin, process, roast level, decaf and a maximum price, and sorted by newest, top rated or lowest price. By default only coffees you can buy right now are shown; "Include sold out" adds the rest. `beans.searchOptions` lists only the origins, processes and roasts of in-stock coffees, so no filter leads to an empty page. On the website, `/search` keeps everything in the URL (`?q=jasmine&origin=Ethiopia&sort=price_low`), with parameters in a fixed order, so a search can be shared or bookmarked. It's linked from the banner and from a search box on Discover. In the app, the search field at the top of Discover opens a search screen that updates as you type.

**Recipes.** A recipe is written either by a community member (`user_id`) or by the roaster as their own recommendation (`roaster_id`); a check constraint keeps exactly one set. A coffee's brewing guide lists the roaster's recommendations first, then community recipes by upvotes. Anyone signed in can upvote (`recipes.toggleUpvote`) and add their own recipe from the app. Each step in `brew_recipes.steps` has a time, an optional cumulative water weight, title and note. Tapping a recipe opens a screen styled after the Stitch Recipe Details design: parameters, the coffee's flavour profile, numbered steps and a brew timer that follows them. The sample data includes three roaster recommendations and seven community recipes. Roasters post their recommendations from the business dashboard (see Roaster tools).

**Grind settings across grinders.** A grind setting means nothing on a different grinder, so each recipe's grind is also given in microns and on your own grinder. `packages/shared/src/grinder-data.ts` lists popular grinders, each with how its setting is written (clicks, a numbered dial, 1Zpresso's rotation.number.click, Kingrinder's rotation.clicks, the Fellow Ode's marks) and reference points on [Honest Coffee Guide](https://honestcoffeeguide.com/guides/coffee-grind-size-chart/)'s grind size scale, with a link for each. Makers' "microns per click" isn't used: on conical burrs it's how far the burr moves, which changes the grounds much less. When a recipe is saved with a grinder and setting we recognise, the API stores the grinder (`grinder_id`) and setting (`grind_value`); older recipes are recognised from their text when read. Microns are worked out when read, so correcting a grinder's figures corrects every recipe. In the roaster dashboard's recipe form you pick the grinder from the list (or type another) and the setting is checked against its range. Visitors pick their grinder on a coffee page (kept in the browser), or in the app's Settings (kept on the phone); the grinder on their profile is used until they do. Each grind then shows "About 654 µm · Medium" and "On your Baratza Encore: about 17". Unit tests for the conversions: `pnpm --filter @propperbrew/shared test:unit`.

**Reviews.** One review per person per coffee (posting again edits it): a 1–5 star rating, an optional sensory profile (acidity, sweetness, body, aftertaste and balance, each 1–5, from the Stitch Review Coffee design), tasting notes and written notes. Posting recomputes the coffee's average rating and per-dimension sensory averages (`reviews.upsert`), which the coffee page shows as bars. In the app, the shelf asks "How was it?" once a bag reaches its peak rest window and you haven't reviewed it. On the website, the coffee page has the same review form and is rebuilt as soon as a review is posted.

**Profiles.** Everyone has a public profile (`users.profile`), following the Stitch User Profile & Reviews design: their name, a line about them, their usual brew method and grinder, counts of recipes, reviews and roasters they've tried, then their reviews (tasting notes, acidity, stars and notes) and recipes. Nothing from their shelf is shown. On the website it's `/u/<username>`, linked from your name in the banner and from review and recipe authors. In the app, the Profile tab opens yours, and authors' names open theirs. You can edit your name, bio, brew method and grinder from your own profile (`me.update`).

**Roaster reviews.** People can review a roaster as a whole, following the Stitch Rate Roaster design: an overall star rating (required), optional traceability and shipping scores (1–5), a short narrative (up to 240 characters) and the signature notes they found.

- *One per person per roaster;* posting again edits it (`roasterReviews.upsert`). A roaster's own team can't review it.
- *Verified purchase* shows when the reviewer has bought from that roaster through PropperBrew's checkout.
- *Where they appear:* a "What People Say" section, with the averages, on the roaster's page (website and app); the reviewer's profile, under Roasteries; and the roaster's dashboard feedback.
- They can be reported like any other post.

**Brew journal.** The app's Journal tab and `/journal` on the website hold your shelf (bags, where each is in its rest window, how often you've brewed it) and every brew you log (`brews`).

- *What a brew records:* method, dose, water, temperature, grind, time, a 1–5 star rating and notes. It can also link to the bag it came from and the recipe it followed.
- *Where you log one:* from a bag on your shelf, from any coffee's page, or after brewing a recipe. The recipe screen's "Log this brew" passes the timer's time.
- *Starting point.* A new log starts from your last brew of that coffee (or the recipe), so you only change what you did differently. "Brew again" starts from any past brew.
- *Your numbers:* brews this week, the total, and your most-used method.
- *Finishing a bag* takes it off the shelf; its brews stay. Brews are private (`brews.*`, owner only).
- *On the website*, "Add to my shelf" on a coffee's page takes a roast date.

**Following and notifications.** People can follow a roaster (Follow button on its page, website and app). Its coffees added in the last 30 days show under "From roasters you follow" on Explore and the website's home page.

- *Notifications* go through `notify()` (`apps/api/src/lib/notify.ts`). Each one is saved in `notifications`, which is the app's bell on Explore with an unread dot, and is also pushed to the person's phone if it has registered.
- *What sends them:*
  - a followed roaster's new coffee, when the Shopify sync creates it and it's buyable (once, not on later updates)
  - a bag on your shelf entering its peak window (the hourly rest-window job, `packages/shared/src/resting.ts`)
  - an order the roaster has shipped (Shopify fulfilment webhooks)
- *Tapping a notification* opens the screen it's about.
- *Push.* The app asks for permission and registers its Expo push token (`me.update`) when signed in, and clears it on sign out. This needs a development or store build with an EAS project id; Expo Go and the web build skip it. `EXPO_PUSH_URL` points the API at Expo's push service (a fake one, `e2e/fake-push.ts`, in the tests).

**Accounts.** Coffee drinkers and roasters sign in with Supabase Auth. Coffee drinkers can also "Continue with Google" or "Continue with Apple" (website and app). Those buttons show only for providers listed in `NEXT_PUBLIC_SIGN_IN_PROVIDERS` / `EXPO_PUBLIC_SIGN_IN_PROVIDERS`, and someone new gets an account with the name the provider gives; an address that already has an account signs into that account. The website goes to the provider and comes back to `/sign-in?via=google`, which carries on, or says they cancelled. The app opens the provider in a browser sheet. The e2e tests send both buttons through a fake provider (`e2e/fake-oauth.ts`), since the auth service can only talk to the real Google and Apple through its fixed addresses. Roasters sign in with email or Shopify. Each auth user gets a `profiles` row (from the `handle_new_user` trigger) with an `account_type` of `consumer` or `business`, set from sign-up metadata. A business account can't touch a roaster until it's in `roaster_members`, which only happens through Shopify:

- *Connect your store* (website dashboard): `business.connectShopifyUrl` returns the install URL carrying a signed, 10-minute connect token (`apps/api/src/business/connect-token.ts`). After Shopify's approval, the OAuth callback links the store to that account, as owner if the roaster has none yet, otherwise as staff.
- *Continue with Shopify* (website `/business`): an OAuth round trip with an online (per-user) token, so Shopify tells us which staff member approved it. If the store has the app installed and Shopify has verified their email, the API finds or creates their account through the auth admin API, adds them to the roaster, and sends them on with a one-time sign-in link.

**Roaster tools.** The business dashboard shows a roaster's followers and, once payouts are on, what it received from orders here in the last 30 days. In it, a roaster's team can edit the roaster's public page: philosophy, story, city, year established, address, website, and a hero photo picked from their own coffee photos (the API refuses any other image). They can post recipes as their own recommendations ("Roaster's pick", shown first on that coffee's brewing guide) and remove them, and see recent reviews and community recipes on their coffees. Only members of a roaster can change it. The public page is `/<roaster>` on the website and the roaster screen in the app, following the Stitch Roaster Profile design. Discover links to it, and pages are rebuilt as soon as anything changes.

**In-app checkout (Option 2).** Roasters that have set up Stripe payouts sell through a PropperBrew basket, following the Stitch Cart, Checkout and Order Confirmation designs. Everyone else still gets "Order", which opens their own Shopify checkout.

- *Basket.* `basket_items` is kept on the server, so it's the same in the app and on the website, and it can hold coffees from several roasters. `basket.get` reprices it every time. It groups coffees by roaster, because each roaster posts its own parcel and charges its own delivery: `roasters.shipping_flat_pence` (default £3.95), free from `free_shipping_threshold_pence`. Roasters set both in the dashboard. A coffee that sells out while it's in a basket is flagged, and checkout waits until it's removed.
- *Paying.* `orders.start` writes a `checkouts` row, plus an `orders` row per roaster with its lines (prices read again on the server), and opens a Stripe Checkout Session. The shopper pays on Stripe's page by card, Apple Pay or Google Pay. On the website they come back to `/orders/<id>`. In the app, the page opens in the in-app browser, and the app's order screen checks for the payment until it's confirmed.
- *After payment.* The `checkout.session.completed` webhook (signature-checked) marks the checkout paid and takes the coffees out of the basket. Each roaster is then paid through a Stripe transfer (separate charges and transfers): coffee plus delivery, less `commission_bps` of the coffee (12% by default). Next, the order is created in the roaster's Shopify store with `orderCreate`, already paid, so they post it like any other order. A late webhook doesn't matter, because the order page asks Stripe directly. If Stripe or Shopify fails, the order stays `paid` with `last_error`, and a sweeper retries every minute, up to 5 times. Transfers use idempotency keys, so a retry never pays twice. Unpaid sessions are marked expired.
- *Roasters.* The dashboard's "Selling on PropperBrew" card starts Stripe Connect Express onboarding (owners only), sets delivery charges, and lists orders placed here with what the roaster receives.
- *Configuration.* Without `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, checkout is off everywhere. With Stripe test keys it runs in test mode (card 4242 4242 4242 4242). Shopify needs the `write_orders` scope for `orderCreate`.

**Signing up and account settings.** On both the website and the app:

- *New accounts* confirm their email before they can sign in. Signing in unconfirmed explains why and offers to resend the email. The link signs them in where they were heading on the website. From the app, it lands on the website's `/welcome` page, which tells them to sign in in the app.
- *Forgot your password?* sends a reset link without saying whether the address has an account. The link opens `/reset-password` on the website, which only accepts a new password when opened from that link. Links work once; a used or expired one says so.
- *Account settings* (`/account` on the website, Account in the app) change the email address (confirmed from the new address) and the password (the current one is required). They also hold sign out and *delete account*.
  - `me.deleteAccount` removes the auth user. Their profile, reviews, recipes, votes, shelf and basket go with it. Ratings and vote counts are updated, and orders are kept for the roasters, without the account. A roaster's only owner is refused until it's handed over.
  - The app stores require account deletion inside the app.
- *A session that runs out or is revoked* gets a "You've been signed out" notice, rather than a silent sign-out. On the website it links back to sign in, and returns to the same page afterwards.
- *Email* uses our templates in `supabase/templates` (confirm, reset password, change email, sign-in link).
- *Limits.* The auth service rate-limits sign-ins and email. The API limits costly actions per person (checkout, bag scans, reviews, recipes, Stripe and Shopify connections), with a 429 and "You're going a bit fast". The limiter is in memory, so move it to Postgres or Redis if the API runs more than one instance.
- *In production (Supabase):*
  - turn on email confirmation
  - set SMTP for real email
  - paste in the templates and subjects from `compose.yaml`
  - add the website's `/welcome`, `/reset-password` and `/account` pages to the redirect URLs
  - keep the minimum password length at 8

**Photos.** People can add a profile photo, a photo to a review, and (roasters) a logo, on the website and in the app (from the photo library).

- *Upload.* Photos go to `POST /uploads?kind=avatar|review|logo` (signed in, up to 10 MB, 30 a minute). The API re-encodes each one with sharp: turned the right way up, resized (avatars cropped to 512×512, logos fitted in 512×512, review photos within 1600px), and saved as WebP. Nothing else survives, so no EXIF and no location from a phone camera.
- *Ownership.* Every upload is recorded in `uploads`. A photo can only be put on a profile, review or roaster page by the person who uploaded it, so none of them can point at someone else's photo or anywhere on the web.
- *Storage.* In development and the tests the files sit in a folder the API serves at `/uploads/*` (`UPLOADS_DIR`; a Docker volume in the preview). In production, set `UPLOADS_DRIVER=supabase` to use a public Supabase Storage bucket (`UPLOADS_BUCKET`, default `uploads`).
- *Deleting an account* removes its photos too.

**Reports.** Reviews, recipes and profiles have a Report button on the website and in the app. You pick a reason (spam, offensive, misleading or something else) and can add a note. Reports go into the `reports` table with status `open`, one per person per post (reporting again updates it). It isn't shown on your own posts, and the API refuses reports of your own posts. There's no moderation screen yet. To see what's waiting:

```sql
select r.created_at, r.target_type, r.target_id, r.reason, r.note, p.username as reporter
from reports r join profiles p on p.id = r.reporter_id where r.status = 'open' order by r.created_at;
```

**Subscriptions.** For roasters that take payment here, a coffee can be delivered every 2 or 4 weeks. "Or subscribe" is on the website's coffee page (`/<roaster>/<coffee>/subscribe`), and "Subscribe" is on the app's coffee screen.

- *Starting one.* `subscriptions.start` opens a Stripe Checkout Session in subscription mode. The price is the coffee and the roaster's delivery charge at sign-up, fixed for the life of the subscription.
- *Each delivery.* Each paid invoice (`invoice.paid`) becomes a paid checkout with one order, fulfilled like any other: the roaster's payout, then the order in their Shopify. Each invoice is used once.
- *Managing them.* People pause (nothing is billed or sent), resume or cancel from "Your subscriptions" on the website and in the app. Stripe's `customer.subscription.*` events keep the status in step. Roasters see their subscribers in the dashboard.
- *Deleting an account* cancels its subscriptions in Stripe first.
- *Testing.* The fake Stripe bills the next period at `POST /__subscriptions/<id>/renew`.

**Search engines.** The website serves `/sitemap.xml` (every live roaster and coffee page, from `beans.sitemap`) and `/robots.txt`, which keeps people's own pages (account, basket, journal, orders…) out. Coffee pages carry schema.org Product data (price and stock, rating) and roaster pages carry Organization data. Set `NEXT_PUBLIC_SITE_URL` to the site's public address so these links are absolute.

**Security.** Shopify tokens are encrypted with AES-256-GCM. All data access goes through the API, which connects as `postgres`. RLS is enabled with no policies, so Supabase's auto-generated REST API exposes nothing. Clients authenticate with Supabase JWTs, which the API verifies via JWKS, or with the HS256 secret if one is set.

## Design

The UI follows the Stitch project "Elevated Brew" (Manrope headlines and labels, Newsreader body copy, sage primary, warm paper surfaces, no divider lines). Colour tokens live in `packages/shared/src/theme.ts`. The web app turns them into CSS custom properties (`apps/web/src/lib/theme-css.ts`), and the mobile app reads them through `apps/mobile/src/theme.ts` and the primitives in `apps/mobile/src/ui.tsx`.

## Local preview (Docker)

To look around without any keys or local tooling beyond Docker:

```sh
pnpm demo        # or: docker compose up --build
```

The sample coffees have photos (from the Stitch designs) in `apps/api/public/mock`, served by the API at `/mock/*`. This starts the website on http://localhost:3000, the app's web build on http://localhost:8081 and the API on http://localhost:4000, with sample coffees from `e2e/db/seed.sql`. If those ports are in use, set `WEB_PORT`, `MOBILE_PORT` or `API_PORT`.

Signing in works for real: compose runs Supabase's auth service (`auth`, GoTrue) behind a small gateway (`gateway`, `supabase/local/gateway.conf`) at http://127.0.0.1:54321, the address the apps use by default. New accounts can sign in straight away until email sending is set up (`SKIP_EMAIL_CONFIRMATION=false` makes them confirm their email, as in production). Nothing is really sent: Mailpit catches it all, and its inbox is at http://localhost:54324 (`MAIL_PORT`). Sample accounts, already confirmed, all with the password `password123`:

| Email | Account |
|---|---|
| `alice@example.com` | Coffee drinker with a shelf, reviews and recipes |
| `ben@example.com` | Coffee drinker |
| `roaster@north-star.test` | Business account, owner of North Star Coffee Roasters |

For trying things out, there's also `admin@admin.com` with the password `admin`: a coffee drinker with a shelf (one bag resting, one at its peak, one finished), six brews on a Baratza Encore and three orders (delivered, on its way, and one from two roasters) (`e2e/db/dev-accounts.sql`, loaded unless `DEV_ACCOUNTS=false`; the e2e tests leave it out). On a database that's already set up, `docker compose run --rm migrate` adds it.

Shopify sync and the bag scanner need real credentials, so they won't work here. In-app checkout is off too, so every "Order" button goes to the roaster's Shopify store. To try it, start the preview with Stripe test keys, `STRIPE_SECRET_KEY=sk_test_… STRIPE_WEBHOOK_SECRET=whsec_… pnpm demo`. Hackney Heights' sample Stripe account isn't real, so set up payouts for North Star from its dashboard instead. Paying works without forwarding webhooks, but creating orders in Shopify needs a real store. `docker compose down -v` discards the data, and the next start reseeds it. The `migrate` service applies `supabase/migrations` and the seed after the auth service has created its tables, and records what it applied.

## End-to-end tests

```sh
corepack pnpm exec playwright install chromium   # once, from e2e/
pnpm test:e2e
```

`e2e/setup-db.ts` starts the database, auth service and gateway from `compose.yaml` as a separate compose project (`propperbrew-e2e`, database on :54329, auth on :54339) and loads the migrations and seed. Email goes to Mailpit (:54349), and the tests read it through its API (`emailTo` in `fixtures.ts`) to follow confirmation and reset links. Playwright then boots a fake Shopify (`e2e/fake-shopify.ts`, :4199), a fake Stripe (`e2e/fake-stripe.ts`, :4198), the API (:4100), a production build of the Next site (:3100) and the Expo app on react-native-web (:8181).

The tests check content, data flow and the applied design tokens in light and dark mode. They also sign in for real: coffee drinkers and roasters on the website, and the app's sign-in form. The Shopify connect and "Continue with Shopify" flows run end to end against the fake Shopify, which signs its redirects like Shopify does. `SHOPIFY_ORIGIN_OVERRIDE` points the API at it, and the API refuses that setting in production. Checkout runs end to end against the fake Stripe the same way (`STRIPE_API_BASE`, also refused in production). Its payment page takes card 4242… and declines 4000 0000 0000 0002, it signs its webhooks as Stripe does, and the fake Shopify records the orders created in it. Native-only features (camera capture, push) aren't covered.

### On Android (native)

The browser suite renders the app through react-native-web. To check the real native app as well:

```sh
# Once: start an Android emulator (Android Studio → Device Manager) and run `expo start --android`
# in apps/mobile so Expo Go gets installed on it.
ANDROID_HOME=~/Library/Android/sdk pnpm test:android
```

`e2e/native/android.ts` seeds the same database, starts the API and a fresh Metro (`--clear`, so the device never runs a stale bundle), then cold-starts the app in Expo Go for each case through deep links. Through adb and uiautomator it reads the screen, scrolls, types and taps through discovery, search, ordering, the brewing guide, the recipe timer, the signed-out prompts and error states. A case fails if React Native shows its red error screen or logs a JavaScript error. Don't touch the emulator while it runs. `ONLY=search pnpm test:android` runs just the cases whose name contains "search", and a failing case saves a screenshot to `e2e/test-results/android-<n>.png`.

## CI and staging

GitHub Actions (`.github/workflows/ci.yml`) typechecks every package and runs the browser end-to-end suite on each push to `main`, `feature/**` and `chore/**`, and on pull requests. Traces of failed tests are kept as a downloadable artifact for a week. The native Android run needs an emulator, so it stays local.

Staging runs on Fly with Fly's own addresses, so it needs no domain:

- API: `apps/api/fly.staging.toml`, at https://propperbrew-api-staging.fly.dev
- Website: `apps/web/fly.staging.toml` and `apps/web/Dockerfile.fly` (Next's standalone server), at https://propperbrew-web-staging.fly.dev
- Database and sign-in: a separate Supabase project

To deploy, run **Actions → Deploy staging** (`.github/workflows/deploy-staging.yml`). It applies new migrations with `supabase db push`, deploys the API, waits for `/health`, then deploys the website. The website goes last because its home, roaster and coffee pages are prerendered from the API at build time. The one-off setup (apps, secrets, Supabase settings) is in [SETUP.md](SETUP.md), "Staging". Staging starts with an empty catalogue: connect the Shopify development store from the website's business sign-in to fill it.

## Changes from the original configs

- `shopify.app.toml`: `embedded = false` and `application_url` set to `/shopify/app` on the API. For the MVP, roasters only see a "connected" status page, so App Bridge and session tokens aren't needed and the plain OAuth code grant is enough. Removed the duplicate redirect URL.
- `shopify.app.dev.toml`: relative webhook URIs plus a `shopify.web.toml`, so `shopify app dev` runs the API behind its tunnel. Added the GDPR topics, which Shopify requires.
- `supabase/config.toml`: Postgres 17, a `review-photos` bucket, and Apple/Google sign-in turned off locally until credentials exist.
- `fly.toml`: `kill_timeout` raised to 30s, and the build runs from the repo root because it's a monorepo.

## Not built yet

- **Sign in with Apple and Google.** This needs an Apple Developer account and a Google OAuth client. Apple requires Sign in with Apple in the iOS app if it offers Google.
- **Checkout against real Stripe.** Every test runs against `e2e/fake-stripe.ts`. Before taking real money, run the flow once with Stripe test keys and the Stripe CLI (`stripe listen --forward-to localhost:4000/stripe/webhook`), and check the Connect settings (Express accounts, GB) in the Stripe dashboard.
- Refunds. They're done in Stripe and Shopify by hand.
- Recommendations: `pgvector` is enabled, but nothing uses embeddings yet.
