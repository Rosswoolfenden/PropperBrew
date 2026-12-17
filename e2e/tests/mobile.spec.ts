/**
 * The Expo app, rendered through react-native-web at phone size. Covers layout, styling and
 * data flow; native-only behaviour (camera capture, push) is out of reach here.
 */
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { accessToken, accounts, apiUrl, clearOrders, clearReviews, createUser, deleteTestUsers, emailTo, ports, rgb, seed, sql, webUrl } from "../fixtures";

const beanPath = `/bean/${seed.roaster.slug}/${seed.inStock.slug}`;
/** The in-screen headline; the native-stack header renders the same title as a level-1 heading. */
const screenHeading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true }).and(page.locator(":not([aria-level])"));
const style = (locator: Locator, prop: string) => locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

/** Seeds supabase-js's persisted session (AsyncStorage is localStorage on web) so the app is signed in as Alice. */
async function signIn(page: Page) {
  const { token, exp } = accessToken(seed.alice);
  const session = {
    access_token: token,
    refresh_token: "e2e-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    user: { id: seed.alice.id, aud: "authenticated", role: "authenticated", email: seed.alice.email },
  };
  // Storage key is derived from the Supabase URL's first hostname label (127.0.0.1 → "127").
  await page.addInitScript((value) => window.localStorage.setItem("sb-127-auth-token", value), JSON.stringify(session));
}

async function shelfSize(request: APIRequestContext) {
  const res = await request.get(`${apiUrl}/trpc/shelf.list`, {
    headers: { authorization: `Bearer ${accessToken(seed.alice).token}` },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()).result.data.json as unknown[]).length;
}

test.describe("discover", () => {
  test("shows a row of coffees per roaster, newest roaster first", async ({ page }) => {
    await page.goto("/");
    const headline = screenHeading(page, "The Collection");
    await expect(headline).toBeVisible();

    const rows = page.getByRole("region", { name: /coffees$/ });
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAccessibleName(`${seed.secondRoaster.name} coffees`);
    await expect(rows.nth(1)).toHaveAccessibleName(`${seed.roaster.name} coffees`);
    await expect(page.getByText(seed.goneQuiet.name)).toHaveCount(0);
    await expect(page.getByText(seed.soldOut.name)).toHaveCount(0);

    const hackney = rows.nth(0);
    await expect(hackney.getByText("2 coffees")).toBeVisible();
    await expect(hackney.getByRole("link")).toHaveCount(2);
    const kochere = hackney.getByRole("link").filter({ hasText: "Kochere Natural" });
    await expect(kochere).toContainText("£14.00");
    await expect(kochere).toContainText("Ethiopia • Natural");
    await expect(rows.nth(1).getByRole("link").filter({ hasText: seed.inStock.name })).toContainText("from £12.50");

    expect(await style(headline, "font-family")).toMatch(/Manrope_800ExtraBold/);
    expect(await style(headline, "color")).toBe(rgb.primary);
  });

  test("lists the collection and newest coffees, in the design's order", async ({ page }) => {
    await page.goto("/");
    const sections = page.getByRole("heading").and(page.locator(":not([aria-level])"));
    await expect(sections).toHaveText([
      "The Collection",
      "New arrivals",
      seed.secondRoaster.name,
      seed.roaster.name,
    ]);
    const arrivals = page.getByRole("region", { name: "New arrivals" }).getByRole("link");
    await expect(arrivals).toHaveCount(3);
    await expect(arrivals.nth(0)).toContainText("Kochere Natural");
    await expect(arrivals.nth(0)).toContainText(`${seed.secondRoaster.name} · Notes of blueberry & jasmine`);
    await expect(arrivals.nth(1)).toContainText(seed.inStock.name);
    await expect(arrivals.nth(2)).toContainText("Cerrado Pulped Natural");
  });

  test("tabs: Explore, Journal, Basket and Profile, with scan in the header", async ({ page }) => {
    await page.goto("/");
    const tabs = page.getByRole("tablist");
    await expect(tabs.getByRole("tab")).toHaveText([/Explore/, /Journal/, /Basket/, /Profile/]);
    await expect(tabs.getByRole("tab", { name: "Explore" })).toHaveAttribute("aria-selected", "true");
    expect(await style(tabs.getByRole("tab", { name: "Explore" }).getByText("Explore"), "color")).toBe(rgb.primary);
    await expect(page.getByRole("heading", { name: "PropperBrew" })).toBeVisible();

    await tabs.getByRole("tab", { name: "Journal" }).click();
    await expect(page).toHaveURL("/journal");
    await expect(page.getByRole("heading", { name: "Journal" })).toBeVisible();
    await tabs.getByRole("tab", { name: "Basket, 0 items" }).click();
    await expect(page).toHaveURL("/basket");
    await tabs.getByRole("tab", { name: "Profile" }).click();
    await expect(page).toHaveURL("/profile");
    await tabs.getByRole("tab", { name: "Explore" }).click();
    await expect(page).toHaveURL("/");
    await page.getByRole("button", { name: "Scan a bag" }).filter({ visible: true }).click();
    await expect(page).toHaveURL("/scan");
  });

  test("the basket tab counts what's in the basket", async ({ page }) => {
    clearOrders(seed.alice.id);
    await signIn(page);
    await page.goto(`/bean/${seed.kochere.roasterSlug}/${seed.kochere.slug}`);
    await page.getByRole("button", { name: "Add · £14.00" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Added" })).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("tab", { name: "Basket, 1 item" })).toBeVisible();
    await expect(page.getByRole("tablist").getByText("1", { exact: true })).toBeVisible();
    clearOrders(seed.alice.id);
  });

  test("shows the coffee photos", async ({ page }) => {
    await page.goto("/");
    // react-native-web renders each Image with an <img> of the same source. Every in-stock
    // coffee's photo must be there and have loaded.
    for (const name of ["el-diviso", "kochere", "cerrado"]) {
      const img = page.locator(`img[src$="/mock/${name}.jpg"]`).first();
      await expect(img).toBeAttached();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    }
  });

  test("coffee rows scroll sideways", async ({ page }) => {
    await page.goto("/");
    const row = page.getByRole("region", { name: `${seed.secondRoaster.name} coffees` });
    const kochere = row.getByText("Kochere Natural");
    const cerrado = row.getByText("Cerrado Pulped Natural");
    // Bring the row on screen first, so only horizontal position decides visibility.
    // The next card deliberately peeks in from the edge, so check for full visibility.
    await kochere.scrollIntoViewIfNeeded();
    await expect(kochere).toBeInViewport({ ratio: 1 });
    await expect(cerrado).not.toBeInViewport({ ratio: 1 });
    // The row's FlatList renders as a horizontally scrolling div; scroll it to the end.
    const scrolled = await cerrado.evaluate((el) => {
      for (let node = el.parentElement; node; node = node.parentElement) {
        if (["auto", "scroll"].includes(getComputedStyle(node).overflowX)) {
          // Not scrollTo(): react-native-web swaps that for its own ({ x, y }) on scroll views.
          node.scrollLeft = node.scrollWidth;
          return true;
        }
      }
      return false;
    });
    expect(scrolled).toBe(true);
    await expect(cerrado).toBeInViewport({ ratio: 1 });
    await expect(kochere).not.toBeInViewport({ ratio: 1 });
  });

  test("spotlight counts through roasters and jumps to their coffees", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("01 / 02")).toBeVisible();
    const card = page.getByRole("link", { name: `${seed.roaster.name}, visit their page` }).first();
    await card.scrollIntoViewIfNeeded();
    await expect(page.getByText("02 / 02")).toBeVisible();
    await expect(page.getByText(/first specialty roastery/)).toBeVisible();

    await page.getByRole("button", { name: "See their coffees" }).click();
    await expect(page.getByRole("region", { name: `${seed.roaster.name} coffees` }).getByText(seed.inStock.name)).toBeInViewport();
  });

  test("roasters open their page (Roaster Profile)", async ({ page }) => {
    await page.goto("/");
    // The collection grid's card (the spotlight has one too).
    await page.getByRole("link", { name: `${seed.roaster.name}, visit their page` }).last().click();
    await expect(page).toHaveURL(`/roaster/${seed.roaster.slug}`);
    await expect(screenHeading(page, seed.roaster.name)).toBeVisible();
    await expect(page.getByText("Established 2016").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("“Roasted light, so you taste the farm, not the furnace.”").filter({ visible: true })).toBeVisible();
    await expect(screenHeading(page, "Current Roasts")).toBeVisible();
    // Earlier screens stay mounted (hidden) in the stack, so look at what's on screen.
    const elDiviso = page.getByText(seed.inStock.name).filter({ visible: true });
    await expect(elDiviso).toBeVisible();
    await expect(page.getByText("from £12.50").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Sold out", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByText("12 Call Lane, Leeds LS1 6DT").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("north-star.coffee →").filter({ visible: true })).toBeVisible();

    await elDiviso.click();
    await expect(page).toHaveURL(beanPath);
  });

  test("opens the bean screen from a coffee card", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("region", { name: `${seed.roaster.name} coffees` }).getByRole("link").filter({ hasText: seed.inStock.name }).click();
    await expect(page).toHaveURL(beanPath);
    await expect(screenHeading(page, seed.inStock.name)).toBeVisible();
  });

  test("uses the dark palette", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    const headline = screenHeading(page, "The Collection");
    await expect(headline).toBeVisible();
    expect(await style(headline, "color")).toBe("rgb(235, 232, 227)");
    const screenBackground = await page.evaluate(() =>
      [...document.querySelectorAll("div")].some((el) => getComputedStyle(el).backgroundColor === "rgb(28, 28, 25)"),
    );
    expect(screenBackground).toBe(true);
  });
});

test.describe("settings", () => {
  const LIGHT = { headline: "rgb(51, 69, 55)", surface: "rgb(252, 249, 244)" };
  const DARK = { headline: "rgb(235, 232, 227)", surface: "rgb(28, 28, 25)" };
  const option = (page: Page, name: string) =>
    page.getByRole("radiogroup", { name: "Appearance" }).getByRole("radio", { name, exact: true });

  /** Explore's headline and screen background are in this palette. */
  async function expectPalette(page: Page, colors: typeof LIGHT) {
    const headline = screenHeading(page, "The Collection");
    await expect(headline).toBeVisible();
    await expect.poll(() => style(headline, "color")).toBe(colors.headline);
    const surface = await page.evaluate(
      (bg) => [...document.querySelectorAll("div")].some((el) => getComputedStyle(el).backgroundColor === bg),
      colors.surface,
    );
    expect(surface).toBe(true);
  }

  test("the menu on Profile opens Settings, which matches the phone to start with", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Profile" }).click();
    await page.getByRole("button", { name: "Menu" }).filter({ visible: true }).click();
    await expect(page).toHaveURL("/settings");
    await expect(page.getByRole("region", { name: "Appearance" })).toBeVisible();
    await expect(option(page, "Match my phone")).toHaveAttribute("aria-checked", "true");
    await expect(option(page, "Light")).toHaveAttribute("aria-checked", "false");
    await expect(option(page, "Dark")).toHaveAttribute("aria-checked", "false");
  });

  test("dark stays dark on a light phone, and is remembered", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/settings");
    await option(page, "Dark").click();
    await expect(option(page, "Dark")).toHaveAttribute("aria-checked", "true");
    await expect(option(page, "Match my phone")).toHaveAttribute("aria-checked", "false");

    await page.goto("/");
    await expectPalette(page, DARK);
    await page.reload();
    await expectPalette(page, DARK);
  });

  test("light stays light on a dark phone, and matching the phone follows it again", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/settings");
    await option(page, "Light").click();
    await page.goto("/");
    await expectPalette(page, LIGHT);

    await page.goto("/settings");
    await expect(option(page, "Light")).toHaveAttribute("aria-checked", "true");
    await option(page, "Match my phone").click();
    await page.goto("/");
    await expectPalette(page, DARK);
    await page.emulateMedia({ colorScheme: "light" });
    await expectPalette(page, LIGHT);
  });

  test("your grinder: recipes' grind settings are translated to it", async ({ page }) => {
    // Alice's V60 is on a Comandante C40 at 24 clicks: 24 of 40 across 0–1090 µm is 654 µm.
    const alices = (p: Page) => p.getByRole("link", { name: "V60 Pour-Over recipe by alice" });
    await page.goto(beanPath);
    await expect(alices(page)).toContainText("About 654 µm · Medium");
    await expect(alices(page)).not.toContainText("On your");

    await page.goto("/settings");
    const grinders = page.getByRole("region", { name: "Your grinder" }).getByRole("group", { name: "Grinders" });
    await expect(grinders.getByRole("button", { name: "Baratza Encore", exact: true })).toHaveAttribute("aria-selected", "false");
    await grinders.getByRole("button", { name: "Baratza Encore", exact: true }).click();
    await expect(grinders.getByRole("button", { name: "Baratza Encore", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("You brew with a Baratza Encore.")).toBeVisible();

    // (654 − 250) / 23.75 ≈ 17 on an Encore, which covers 250–1200 µm over 40 steps.
    await page.goto(beanPath);
    await expect(alices(page)).toContainText("On your Baratza Encore: about 17");
    await alices(page).click();
    await expect(page.getByText("Grind size", { exact: true })).toBeVisible();
    await expect(page.getByText("About 654 µm", { exact: true })).toBeVisible();
    await expect(page.getByText("On your Baratza Encore", { exact: true })).toBeVisible();
    await expect(page.getByText("About 17", { exact: true })).toBeVisible();

    // Kept on the device, and tapping it again goes back to no grinder.
    await page.goto("/settings");
    await expect(grinders.getByRole("button", { name: "Baratza Encore", exact: true })).toHaveAttribute("aria-selected", "true");
    await grinders.getByRole("button", { name: "Baratza Encore", exact: true }).click();
    await expect(grinders.getByRole("button", { name: "Baratza Encore", exact: true })).toHaveAttribute("aria-selected", "false");
    await page.goto(beanPath);
    await expect(alices(page)).toContainText("About 654 µm · Medium");
    await expect(alices(page)).not.toContainText("On your");
  });
});

test.describe("search", () => {
  const results = (page: Page) => page.getByRole("list", { name: "Results" }).filter({ visible: true }).getByRole("listitem");
  const status = (page: Page) => page.getByRole("status").filter({ visible: true });
  const chip = (page: Page, group: string, name: string) =>
    page.getByRole("group", { name: group }).filter({ visible: true }).getByRole("button", { name, exact: true });

  test("opens from Discover and finds coffees as you type", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Search coffees" }).click();
    await expect(page).toHaveURL("/search");
    await expect(screenHeading(page, "Find your next coffee")).toBeVisible();
    await expect(status(page)).toHaveText("3 coffees");
    await expect(results(page)).toHaveCount(3);

    const box = page.getByRole("searchbox", { name: "Search coffees" });
    await expect(box).toBeFocused();
    await box.fill("jasmine");
    await expect(status(page)).toHaveText("1 coffee");
    await expect(results(page)).toHaveCount(1);
    await expect(results(page).first()).toContainText(seed.kochere.name);
    await expect(results(page).first()).toContainText("Hackney Heights · Ethiopia · Notes of blueberry & jasmine");

    await results(page).first().click();
    await expect(page).toHaveURL(`/bean/${seed.kochere.roasterSlug}/${seed.kochere.slug}`);
  });

  test("filters, sorts and clears", async ({ page }) => {
    await page.goto("/search");
    await expect(status(page)).toHaveText("3 coffees");
    await chip(page, "Sort", "Lowest price").click();
    await expect(results(page).nth(0)).toContainText(seed.cerrado.name);
    await expect(results(page).nth(0)).toContainText("£9.50");
    await expect(results(page).nth(2)).toContainText(seed.kochere.name);

    await chip(page, "Origin", "Colombia").click();
    await expect(chip(page, "Origin", "Colombia")).toHaveAttribute("aria-selected", "true");
    await expect(results(page)).toHaveCount(1);
    await expect(results(page).first()).toContainText(seed.inStock.name);
    await chip(page, "Origin", "Colombia").click();
    await expect(results(page)).toHaveCount(3);

    await chip(page, "Price", "Under £10").click();
    await expect(results(page)).toHaveCount(1);
    await chip(page, "More", "Include sold out").click();
    // Sold-out coffees have no price to compare, so a price cap still leaves them out.
    await expect(results(page)).toHaveCount(1);
    await chip(page, "Price", "Under £10").click();
    await expect(status(page)).toHaveText("5 coffees");
    await expect(results(page).filter({ hasText: "Sold out" })).toHaveCount(2);

    await page.getByRole("searchbox", { name: "Search coffees" }).fill("zzz");
    await expect(page.getByText("No coffees match. Try fewer filters or different words.")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(status(page)).toHaveText("3 coffees");
    await expect(page.getByRole("searchbox", { name: "Search coffees" })).toHaveValue("");
    await expect(chip(page, "More", "Include sold out")).toHaveAttribute("aria-selected", "false");
  });
});

test.describe("bean", () => {
  test("shows specs, prices and recipes", async ({ page }) => {
    await page.goto(beanPath);
    await expect(screenHeading(page, seed.inStock.name)).toBeVisible();
    await expect(page.getByText("Colombia • Light roast", { exact: true })).toBeVisible();
    await expect(page.getByText("from £12.50", { exact: true })).toBeVisible();
    for (const note of seed.inStock.tastingNotes) {
      // First match: the coffee's own notes (reviews further down can repeat them).
      const chip = page.getByText(note, { exact: true }).first();
      await expect(chip).toBeVisible();
      expect(await style(chip.locator(".."), "background-color")).toBe(rgb.secondaryContainer);
    }
    for (const [label, value] of [
      ["Roaster", seed.roaster.name],
      ["Region", "Huila, Colombia"],
      ["Producer", "Néstor Lasso"],
      ["Altitude", "1,850 MASL"],
      ["Process", "Washed"],
      ["Varietals", "Pink Bourbon"],
    ] as const) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
      await expect(page.getByText(value, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole("radio")).toHaveText([/250g \/ Wholebean\s*£12\.50/, /1kg \/ Wholebean\s*£42\.00/]);
    await expect(page.getByText("15g → 250g (1:16.7)")).toBeVisible();
    await expect(page.getByText("Comandante C40 @ 24 clicks")).toBeVisible();
    await expect(page.getByText("18g → 40g (1:2.2)")).toBeVisible();
  });

  test("filters recipes by brew method", async ({ page }) => {
    await page.goto(beanPath);
    const v60 = page.getByText("15g → 250g (1:16.7)");
    const espresso = page.getByText("18g → 40g (1:2.2)");
    await expect(v60).toBeVisible();

    const filter = (name: string) => page.getByRole("button", { name, exact: true });
    await filter("Espresso").click();
    await expect(espresso).toBeVisible();
    await expect(v60).toHaveCount(0);
    await expect(filter("Espresso")).toHaveAttribute("aria-selected", "true");
    expect(await style(filter("Espresso"), "background-color")).toBe(rgb.surfaceTint);

    await filter("V60").click();
    await expect(v60).toBeVisible();
    await expect(espresso).toHaveCount(0);

    await filter("AeroPress").click();
    await expect(page.getByText("15g → 230g (1:15.3)")).toBeVisible();
    await expect(v60).toHaveCount(0);

    await filter("All").click();
    await expect(v60).toBeVisible();
    await expect(espresso).toBeVisible();
  });

  test("orders the chosen size and quantity on the roaster's Shopify checkout", async ({ page }) => {
    // expo-web-browser opens a popup on web; record the URL instead of leaving for Shopify.
    await page.addInitScript(() => {
      const opened: string[] = ((window as unknown as { opened: string[] }).opened = []);
      window.open = (url) => {
        opened.push(String(url));
        return { closed: false, focus() {}, close() {} } as unknown as Window;
      };
    });
    await page.goto(beanPath);
    const cart = (variant: string, qty: number) => `https://${seed.roaster.checkoutDomain}/cart/${variant}:${qty}`;
    const order = page.getByRole("button", { name: /^Order ·/ });

    await expect(page.getByRole("radio", { name: /250g/ })).toHaveAttribute("aria-checked", "true");
    await expect(order).toHaveText("Order · £12.50");
    await expect(page.getByText(`You'll check out on ${seed.roaster.name}' own shop.`)).toBeVisible();

    const large = page.getByRole("radio", { name: /1kg/ });
    await large.click();
    await expect(large).toHaveAttribute("aria-checked", "true");
    expect(await style(large, "background-color")).toBe(rgb.surfaceTint);

    await expect(page.getByRole("button", { name: "Fewer" })).toBeDisabled();
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "More" }).click();
    await expect(page.getByLabel("Quantity 3")).toBeVisible();
    await expect(order).toHaveText("Order · £126.00");

    await order.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([
      cart(seed.inStock.variants.large, 3),
    ]);
  });

  test("shows the sold-out note when nothing is in stock", async ({ page }) => {
    await page.goto(`/bean/${seed.roaster.slug}/${seed.soldOut.slug}`);
    await expect(screenHeading(page, seed.soldOut.name)).toBeVisible();
    await expect(page.getByText("Sold out — reviews and recipes stay here for reference.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Order ·/ })).toHaveCount(0);
  });

  test("adds the coffee to the signed-in user's shelf", async ({ page, request }) => {
    const before = await shelfSize(request);
    await signIn(page);
    await page.goto(beanPath);
    await page.getByRole("button", { name: "Add to my shelf" }).click();
    await expect.poll(() => shelfSize(request)).toBe(before + 1);
  });
});

test.describe("recipe", () => {
  const recipePath = `/recipe/${seed.inStock.v60RecipeId}`;

  test("opens from a coffee's brewing guide", async ({ page }) => {
    await page.goto(beanPath);
    await page.getByRole("link", { name: "V60 Pour-Over recipe by alice" }).click();
    await expect(page).toHaveURL(recipePath);
    await expect(screenHeading(page, "V60 Pour-Over")).toBeVisible();
  });

  test("shows the parameters, profile and steps", async ({ page }) => {
    await page.goto(recipePath);
    await expect(screenHeading(page, "V60 Pour-Over")).toBeVisible();
    await expect(page.getByText("Recipe by alice")).toBeVisible();
    await expect(page.getByText(/^A clean, bright cup/)).toBeVisible();

    for (const [label, value] of [
      ["Coffee dose", "15 g"],
      ["Total water", "250 g"],
      ["Temperature", "94 °C"],
      ["Grind", "24 clicks on Comandante C40"],
      ["Brew time", "2:45"],
    ] as const) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
      await expect(page.getByText(value, { exact: true })).toBeVisible();
    }
    await expect(page.getByText("Anticipated profile")).toBeVisible();
    for (const note of seed.inStock.tastingNotes) await expect(page.getByText(note, { exact: true })).toBeVisible();

    await expect(screenHeading(page, "The Ritual")).toBeVisible();
    for (const [n, title, meta] of [
      ["01", "The bloom", "0:00 · to 45g"],
      ["02", "The main pour", "0:30 · to 150g"],
      ["03", "The finish", "1:15 · to 250g"],
    ] as const) {
      await expect(page.getByText(n, { exact: true })).toBeVisible();
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      await expect(page.getByText(meta, { exact: true })).toBeVisible();
    }

    // Back to the coffee from the byline.
    await page.getByText(seed.inStock.name).click();
    await expect(page).toHaveURL(beanPath);
  });

  test("brew timer follows the steps, pauses and resets", async ({ page }) => {
    await page.clock.install();
    await page.goto(recipePath);
    const clock = page.getByLabel(/^Brew time /);
    await expect(page.getByText("Timer ready")).toBeVisible();
    await expect(clock).toHaveText("00:00");
    await expect(page.getByText("Target 2:45")).toBeVisible();

    await page.getByRole("button", { name: "Start brewing" }).click();
    await page.clock.runFor(5_000);
    await expect(clock).toHaveText("00:05");
    await expect(page.getByText("The bloom", { exact: true }).last()).toBeVisible();

    await page.clock.runFor(30_000);
    await expect(clock).toHaveText("00:35");
    // Status shows the step under way, and its number is highlighted in the list.
    await expect(page.locator('[aria-current="step"]')).toContainText("The main pour");

    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByText("Paused")).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(clock).toHaveText("00:35");

    await page.getByRole("button", { name: "Resume" }).click();
    await page.clock.runFor(130_000);
    await expect(page.getByText("Brew complete")).toBeVisible();

    await page.getByRole("button", { name: "Pause" }).click();
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(clock).toHaveText("00:00");
    await expect(page.getByText("Timer ready")).toBeVisible();
    await expect(page.locator('[aria-current="step"]')).toHaveCount(0);
  });

  test("says when a recipe doesn't exist", async ({ page }) => {
    await page.goto("/recipe/00000000-0000-4000-8000-000000000999");
    await expect(page.getByText("Recipe not found.")).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("brewing guide", () => {
  test("puts the roaster's recommendation first, then the community by upvotes", async ({ page }) => {
    await page.goto(beanPath);
    const roaster = page.getByRole("region", { name: "From the roaster" });
    await expect(roaster.getByRole("link")).toHaveCount(1);
    const pick = roaster.getByRole("link", { name: `V60 Pour-Over recipe by ${seed.roaster.name}` });
    await expect(pick).toContainText("Roaster's pick");
    await expect(pick.getByRole("button", { name: /^Upvote, 12 upvotes$/ })).toBeVisible();

    const community = page.getByRole("region", { name: "From the community" }).getByRole("link");
    await expect(community).toHaveCount(3);
    await expect(community.nth(0)).toHaveAccessibleName("V60 Pour-Over recipe by alice");
    await expect(community.nth(1)).toHaveAccessibleName("AeroPress recipe by alice");
    await expect(community.nth(2)).toHaveAccessibleName("Espresso recipe by ben");
    await expect(community.nth(0)).not.toContainText("Roaster's pick");
  });

  test("the recipe screen credits the roaster", async ({ page }) => {
    await page.goto(`/recipe/${seed.inStock.roasterRecipeId}`);
    await expect(page.getByText("Roaster's pick")).toBeVisible();
    await expect(page.getByText(`Recommended by ${seed.roaster.name}. Tried it? Upvote it.`)).toBeVisible();
  });
});

test.describe("upvotes", () => {
  const espresso = `/recipe/${seed.inStock.espressoRecipeId}`;

  test("signed-out people are asked to sign in", async ({ page }) => {
    await page.goto(espresso);
    await page.getByRole("button", { name: /^Upvote, \d+ upvotes?$/ }).click();
    await expect(page).toHaveURL("/sign-in");
  });

  test("toggle on and off, and persist", async ({ page }) => {
    await signIn(page);
    await page.goto(espresso);
    const before = page.getByRole("button", { name: "Upvote, 2 upvotes" });
    await expect(before).toHaveAttribute("aria-pressed", "false");

    // Wait for the server to record it: reloading straight away would abort the request.
    const saved = page.waitForResponse((r) => r.url().includes("recipes.toggleUpvote") && r.ok());
    await before.click();
    await saved;
    const after = page.getByRole("button", { name: "Remove upvote, 3 upvotes" });
    await expect(after).toHaveAttribute("aria-pressed", "true");
    expect(await style(after, "background-color")).toBe(rgb.surfaceTint);

    // Comes back from the server after a reload.
    await page.reload();
    await expect(page.getByRole("button", { name: "Remove upvote, 3 upvotes" })).toBeVisible();

    await page.getByRole("button", { name: "Remove upvote, 3 upvotes" }).click();
    await expect(page.getByRole("button", { name: "Upvote, 2 upvotes" })).toHaveAttribute("aria-pressed", "false");
  });

  test("the API refuses votes on recipes that don't exist", async ({ request }) => {
    const res = await request.post(`${apiUrl}/trpc/recipes.toggleUpvote`, {
      headers: { authorization: `Bearer ${accessToken(seed.alice).token}` },
      data: { json: { recipeId: "00000000-0000-4000-8000-000000000999" } },
    });
    expect(res.status()).toBe(404);
  });
});

test.describe("add your recipe", () => {
  // Remove what the tests posted, so recipe counts elsewhere stay as seeded.
  test.afterAll(() => sql(`delete from brew_recipes where user_id = '${seed.alice.id}' and id::text not like '00000000-0000-4000-8000-%'`));

  const newPath = `/recipe/new?beanId=${seed.inStock.id}&beanName=${encodeURIComponent(seed.inStock.name)}`;

  test("asks signed-out people to sign in", async ({ page }) => {
    await page.goto(newPath);
    await expect(page.getByRole("button", { name: "Sign in to add a recipe" })).toBeVisible();
  });

  test("validates, then shares a recipe that shows up on the coffee", async ({ page }) => {
    await signIn(page);
    await page.goto(beanPath);
    await page.getByRole("button", { name: "Add your recipe" }).click();
    await expect(screenHeading(page, "Add your recipe")).toBeVisible();
    // The coffee page stays mounted under the modal, so take the last match (the form's byline).
    await expect(page.getByText(seed.inStock.name).last()).toBeVisible();

    // Nothing filled in.
    await page.getByRole("button", { name: "Share recipe" }).click();
    await expect(page.getByText("Enter the coffee dose")).toBeVisible();
    await expect(page.getByText("Enter the total water")).toBeVisible();

    await page.getByRole("button", { name: "Chemex", exact: true }).click();
    await page.getByLabel("Coffee dose (g)").fill("16");
    await page.getByLabel("Total water (g)").fill("260");
    await expect(page.getByText("Ratio 1:16.3")).toBeVisible();
    await page.getByLabel("Temperature (°C)").fill("150");
    await page.getByLabel("Brew time").fill("4:00");
    await page.getByLabel("Grinder").fill("Baratza Encore");
    await page.getByLabel("Grind setting").fill("18");
    await page.getByLabel("Notes").fill("Bright and tea-like.");

    await page.getByRole("button", { name: "Add step" }).click();
    await page.getByLabel("Step 1 title").fill("Bloom");
    await page.getByLabel("Step 1 starts at").fill("0:30");
    await page.getByLabel("Step 1 water to (g)").fill("60");
    await page.getByRole("button", { name: "Add step" }).click();
    await page.getByLabel("Step 2 title").fill("Fill");
    await page.getByLabel("Step 2 starts at").fill("0:00");
    await page.getByLabel("Step 2 water to (g)").fill("260");
    await page.getByLabel("Step 2 instructions").fill("Slow spirals to the top.");

    await page.getByRole("button", { name: "Share recipe" }).click();
    await expect(page.getByText("Enter a temperature between 0 and 100°C")).toBeVisible();
    await expect(page.getByText("Steps need to be in time order")).toBeVisible();

    await page.getByLabel("Temperature (°C)").fill("94");
    await page.getByLabel("Step 1 starts at").fill("0:00");
    await page.getByLabel("Step 2 starts at").fill("0:45");
    await page.getByRole("button", { name: "Share recipe" }).click();

    await expect(page).toHaveURL(/\/recipe\/[0-9a-f-]{36}$/);
    await expect(screenHeading(page, "Chemex")).toBeVisible();
    await expect(page.getByText("Recipe by alice")).toBeVisible();
    await expect(page.getByText("16 g", { exact: true })).toBeVisible();
    await expect(page.getByText("18 on Baratza Encore", { exact: true })).toBeVisible();
    await expect(page.getByText("Fill", { exact: true })).toBeVisible();
    await expect(page.getByText("0:45 · to 260g")).toBeVisible();

    await page.goto(beanPath);
    await expect(
      page.getByRole("region", { name: "From the community" }).getByRole("link", { name: "Chemex recipe by alice" }),
    ).toBeVisible();
  });
});

test.describe("reviews", () => {
  const cerradoPath = `/bean/${seed.cerrado.roasterSlug}/${seed.cerrado.slug}`;
  test.afterAll(() => clearReviews(seed.cerrado.id));

  test("the coffee page shows the sensory profile and asks for a review", async ({ page }) => {
    await page.goto(beanPath);
    const reviews = page.getByRole("region", { name: "Reviews" });
    await reviews.getByText("Sensory profile").scrollIntoViewIfNeeded();
    await expect(reviews.getByLabel("Acidity 4.5 of 5")).toBeVisible();
    await expect(reviews.getByText("Bright & citric")).toBeVisible();
    await expect(reviews.getByText("Bright and juicy, with a long floral finish.")).toBeVisible();

    // Signed out, writing a review asks you to sign in.
    await reviews.getByRole("button", { name: "Write a review" }).click();
    await expect(page.getByRole("button", { name: "Sign in to review" })).toBeVisible();
  });

  test("from the shelf's prompt to a posted review", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    // Only Cerrado (at its peak, not yet reviewed) gets the prompt.
    const prompts = page.getByRole("link", { name: /^How was .*\? Review it$/ });
    await expect(prompts).toHaveCount(1);
    await expect(prompts).toHaveAccessibleName(`How was ${seed.cerrado.name}? Review it`);
    await prompts.click();
    await expect(page).toHaveURL(`/review/${seed.cerrado.roasterSlug}/${seed.cerrado.slug}`);
    await expect(screenHeading(page, seed.cerrado.name)).toBeVisible();

    await page.getByRole("button", { name: "Post review" }).click();
    await expect(page.getByRole("alert")).toHaveText("Choose a star rating.");

    await page.getByRole("radio", { name: "4 stars" }).click();
    await page.getByRole("radio", { name: "Acidity 2 of 5, Gentle" }).click();
    await page.getByRole("radio", { name: "Body 5 of 5, Syrupy" }).click();
    await expect(page.getByText("Syrupy", { exact: true })).toBeVisible();
    await page.getByRole("checkbox", { name: "Hazelnut" }).click();
    await page.getByLabel("Add a note").fill("Caramel");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "Caramel" })).toHaveAttribute("aria-checked", "true");
    await page.getByLabel("Your notes").fill("Nutty and sweet, great in a flat white.");
    await page.getByRole("button", { name: "Post review" }).click();
    // Posting closes the review and returns to where you came from (and the request has finished).
    await expect(page).toHaveURL("/journal");

    // On the coffee: the new rating, sensory profile and review.
    await page.goto(cerradoPath);
    const reviews = page.getByRole("region", { name: "Reviews" });
    await reviews.getByText("Nutty and sweet, great in a flat white.").scrollIntoViewIfNeeded();
    await expect(reviews.getByText("4.0 (1 review)")).toBeVisible();
    await expect(reviews.getByLabel("Acidity 2 of 5")).toBeVisible();
    await expect(reviews.getByLabel("Body 5 of 5")).toBeVisible();
    await expect(reviews.getByText("alice", { exact: true })).toBeVisible();
    await expect(reviews.getByRole("button", { name: "Edit your review" })).toBeVisible();

    // And the shelf stops asking.
    await page.goto("/journal");
    await expect(page.getByText(seed.cerrado.name)).toBeVisible();
    await expect(page.getByRole("link", { name: /^How was .*\? Review it$/ })).toHaveCount(0);
  });

  test("editing opens your review as you left it", async ({ page }) => {
    await signIn(page);
    await page.goto(`/review/${seed.roaster.slug}/${seed.inStock.slug}`);
    await expect(page.getByRole("radio", { name: "5 stars" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("radio", { name: "Acidity 5 of 5, Bright & citric" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("checkbox", { name: "Rhubarb" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByLabel("Your notes")).toHaveValue("Bright and juicy, with a long floral finish.");
    await expect(page.getByRole("button", { name: "Update review" })).toBeVisible();
  });
});

test.describe("profile", () => {
  const visible = (page: Page) => page.locator("body");
  test.afterAll(() =>
    sql(`update profiles set display_name = 'Alice', bio = 'Chasing bright, floral coffees.',
           default_grinder = 'Comandante C40', default_brew_method = 'v60' where username = 'alice'`),
  );

  test("signed out, the top bar's profile asks you to sign in", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Profile" }).click();
    await expect(page).toHaveURL("/profile");
    await expect(page.getByRole("button", { name: "Sign in to see your profile" })).toBeVisible();
  });

  test("shows your stats, reviews and recipes, and edits", async ({ page }) => {
    await signIn(page);
    await page.goto("/profile");
    await expect(screenHeading(page, "Alice")).toBeVisible();
    await expect(page.getByText("@alice")).toBeVisible();
    await expect(page.getByText("Chasing bright, floral coffees.")).toBeVisible();
    for (const stat of ["4 Recipes", "2 Roasters", "1 Review"]) await expect(page.getByLabel(stat, { exact: true })).toBeVisible();

    const reviews = page.getByRole("region", { name: "Your Reviews" });
    await expect(reviews.getByRole("link", { name: seed.inStock.name })).toBeVisible();
    await expect(reviews.getByLabel("Acidity 5 of 5, Bright & citric")).toBeVisible();
    await expect(reviews.getByText("“Bright and juicy, with a long floral finish.”")).toBeVisible();
    const recipes = page.getByRole("region", { name: "Your Recipes" });
    await expect(recipes.getByRole("link")).toHaveCount(4);

    await page.getByRole("button", { name: "Edit profile" }).click();
    const form = page.getByRole("form", { name: "Edit profile" });
    await expect(form.getByLabel("Name")).toHaveValue("Alice");
    await expect(form.getByRole("button", { name: "V60 Pour-Over", exact: true })).toHaveAttribute("aria-selected", "true");
    await form.getByLabel("About you").fill("x".repeat(161));
    await form.getByRole("button", { name: "Save profile" }).click();
    await expect(form.getByText("Keep this under 160 characters")).toBeVisible();

    await form.getByLabel("Name").fill("Alice B");
    await form.getByLabel("About you").fill("Mostly filter.");
    await form.getByRole("button", { name: "Chemex", exact: true }).click();
    await form.getByRole("button", { name: "Save profile" }).click();
    await expect(form).toHaveCount(0);
    await expect(screenHeading(page, "Alice B")).toBeVisible();
    await expect(page.getByText("Mostly filter.")).toBeVisible();
    await expect(page.getByText(/^Brews with Chemex · Comandante C40 · Member since/)).toBeVisible();
    await expect(visible(page)).not.toContainText("Chasing bright");
  });

  test("other people's profiles open from reviews and recipes", async ({ page }) => {
    await page.goto(beanPath);
    const reviews = page.getByRole("region", { name: "Reviews" });
    await reviews.getByRole("link", { name: "ben's profile" }).click();
    await expect(page).toHaveURL("/user/ben");
    await expect(screenHeading(page, "ben").filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Reviews" }).filter({ visible: true }).getByLabel("Acidity 4 of 5, Bright")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit profile" })).toHaveCount(0);

    await page.goto(`/recipe/${seed.inStock.v60RecipeId}`);
    await page.getByRole("link", { name: "Recipe by alice" }).click();
    await expect(page).toHaveURL("/user/alice");
    await expect(page.getByRole("region", { name: "Reviews" }).filter({ visible: true })).toBeVisible();
  });

  test("says when there's no one by that name", async ({ page }) => {
    await page.goto("/user/nobody-here");
    await expect(page.getByText("There's no one here by that name.")).toBeVisible();
  });
});

test.describe("basket and checkout", () => {
  const kochere = `/bean/${seed.kochere.roasterSlug}/${seed.kochere.slug}`;
  test.beforeEach(() => clearOrders(seed.alice.id));
  test.afterAll(() => clearOrders(seed.alice.id));

  test("signed out, adding to the basket asks you to sign in first", async ({ page }) => {
    await page.goto(kochere);
    await expect(page.getByText("Delivery from Hackney Heights: £3.95, free on orders of £30.00 or more.")).toBeVisible();
    await page.getByRole("button", { name: "Add · £14.00" }).click();
    await expect(page).toHaveURL("/sign-in");
  });

  test("add coffees, check out, pay on Stripe's page and see the order", async ({ page }) => {
    await signIn(page);
    await page.goto("/");
    await expect(page.getByRole("tab", { name: "Basket, 0 items" })).toBeVisible();

    await page.goto(kochere);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Add · £28.00" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Added" })).toContainText("Added 2 × 250g / Wholebean");
    await page.getByRole("link", { name: "View basket →" }).click();
    await expect(page).toHaveURL("/basket");

    const group = page.getByRole("region", { name: "From Hackney Heights" }).filter({ visible: true });
    await expect(group.getByRole("listitem")).toHaveCount(1);
    const summary = page.getByRole("region", { name: "Order summary" }).filter({ visible: true });
    await expect(summary).toContainText("Subtotal£28.00");
    await expect(summary).toContainText("Delivery from Hackney Heights£3.95");
    await expect(summary).toContainText("Total£31.95");
    await expect(summary.getByText("Add £2.00 more from Hackney Heights for free delivery.")).toBeVisible();

    // Down to one, then back to two.
    const quantity = group.getByRole("group", { name: `Quantity of ${seed.kochere.name}` });
    await quantity.getByRole("button", { name: "Fewer" }).click();
    await expect(summary).toContainText("Total£17.95");
    await quantity.getByRole("button", { name: "More" }).click();
    await expect(summary).toContainText("Total£31.95");

    await summary.getByRole("button", { name: "Proceed to checkout" }).click();
    await expect(page).toHaveURL("/checkout");
    const pay = page.getByRole("button", { name: "Pay £31.95" });
    await pay.click();
    await expect(page.getByText("Enter a UK postcode, like LS1 6DT")).toBeVisible();
    await page.getByLabel("Full name").fill("Alice Smith");
    await page.getByLabel("Street address").fill("1 Mare Street");
    await page.getByLabel("Town or city").fill("London");
    await page.getByLabel("Postcode").fill("e8 1aa");

    // Stripe's page opens in the browser (a new tab on the web); the app waits on its order screen.
    const [stripe] = await Promise.all([page.waitForEvent("popup"), pay.click()]);
    await expect(stripe).toHaveURL(new RegExp(`^http://localhost:${ports.fakeStripe}/pay/`));
    await expect(page).toHaveURL(/\/order\/[0-9a-f-]{36}$/);
    await expect(screenHeading(page, "Waiting for your payment")).toBeVisible();

    await stripe.getByRole("button", { name: "Pay £31.95" }).click();
    await expect(stripe.getByRole("heading", { name: "Payment received" })).toBeVisible();
    await stripe.close();

    await expect(screenHeading(page, "Your brew is on its way.")).toBeVisible();
    const manifest = page.getByRole("region", { name: "What you ordered" });
    await expect(manifest).toContainText("Kochere Natural · 250g / Wholebean");
    await expect(manifest).toContainText("With the roaster");
    await expect(manifest).toContainText("Total£31.95");
    await expect(page.getByText(/^PB-[0-9A-F]{8}$/)).toBeVisible();

    await page.getByRole("button", { name: "All your orders" }).click();
    await expect(page).toHaveURL("/orders");
    await expect(page.getByRole("link", { name: /^Order PB-/ })).toHaveCount(1);
  });

  test("signed out, the basket asks you to sign in", async ({ page }) => {
    await page.goto("/basket");
    await expect(page.getByRole("button", { name: "Sign in to see your basket" })).toBeVisible();
  });
});

test.describe("add to my shelf", () => {
  const started = new Date().toISOString();
  test.afterAll(() => sql(`delete from shelf_entries where user_id = '${seed.alice.id}' and created_at > '${started}'`));

  test("signed out, it asks you to sign in", async ({ page }) => {
    await page.goto(beanPath);
    await page.getByRole("button", { name: "Add to my shelf" }).click();
    await expect(page).toHaveURL("/sign-in");
  });

  test("the bag shows up in the Journal tab straight away", async ({ page }) => {
    await signIn(page);
    // The Journal tab first, so it's already loaded (and stays mounted) when the bag is added.
    await page.goto("/journal");
    const shelf = page.getByRole("region", { name: "On your shelf" }).filter({ visible: true });
    const bags = shelf.getByRole("heading", { name: seed.inStock.name, exact: true });
    await expect(bags.first()).toBeVisible();
    const before = await bags.count();

    await page.getByRole("tab", { name: "Explore" }).click();
    await page.getByRole("region", { name: `${seed.roaster.name} coffees` }).getByRole("link").filter({ hasText: seed.inStock.name }).click();
    await expect(page).toHaveURL(beanPath);
    await page.getByRole("button", { name: "Add to my shelf" }).click();
    await expect(page.getByRole("button", { name: "Add to my shelf" })).toBeEnabled();

    // Back to the tabs (the coffee opened on top of them), then to the Journal tab as it was.
    await page.goBack();
    await page.getByRole("tab", { name: "Journal" }).click();
    await expect(bags).toHaveCount(before + 1);
  });
});

test.describe("shelf", () => {
  test("asks signed-out users to sign in, then shows the sign-in form", async ({ page }) => {
    await page.goto("/journal");
    const cta = page.getByRole("button", { name: "Sign in to see your journal" });
    await expect(cta).toBeVisible({ timeout: 30_000 }); // react-query retries the 401 before erroring
    await cta.click();

    await expect(page).toHaveURL("/sign-in");
    await expect(page.getByRole("heading", { name: "The Ritual Awaits" })).toBeVisible();
    const email = page.getByLabel("Email address");
    await expect(email).toHaveAttribute("placeholder", "your@email.com");
    expect(await style(email, "background-color")).toBe("rgb(229, 226, 221)");
    expect(await style(email, "border-top-width")).toBe("0px");
    await expect(page.getByLabel("Password")).toHaveAttribute("type", "password");
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
    await expect(page.getByText("PROPPERBREW", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL("/journal");
  });

  test("signing in through the form shows your shelf", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByLabel("Email address").fill(accounts.alice.email);
    await page.getByLabel("Password").fill(accounts.alice.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    // A real session from the auth service, stored by supabase-js...
    await expect
      .poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith("-auth-token"))))
      .toBe(true);
    // ...that the shelf then loads with.
    await page.goto("/journal");
    await expect(page.getByText(seed.soldOut.name)).toBeVisible();
    await expect(page.getByText(/^Day 10 post-roast$/).first()).toBeVisible();
  });

  test("lists the signed-in user's bags with their rest state", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    await expect(page.getByText(seed.inStock.name).first()).toBeVisible();
    await expect(page.getByText(/^Day 10 post-roast$/).first()).toBeVisible();
    await expect(page.getByText(seed.soldOut.name)).toBeVisible();
    // The add-to-shelf test may have added another undated bag.
    await expect(page.getByText("Add a roast date to track resting").first()).toBeVisible();
  });
});

test.describe("accounts", () => {
  test.afterAll(deleteTestUsers);
  const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@auth-test.example`;

  async function signInWithForm(page: Page, email: string, password: string) {
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  }

  test("continue with Google: a new account, signed in, and back out to cancel", async ({ page }) => {
    const email = unique("appgoogle");
    await page.goto("/profile");
    await page.getByRole("button", { name: "Sign in to see your profile" }).click();
    await expect(page.getByText("or with email")).toBeVisible();
    await page.getByRole("button", { name: "Continue with Google" }).click();
    // The provider's page (the fake one in fake-oauth.ts).
    await expect(page.getByRole("heading", { name: "Fake sign-in" })).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Name").fill("Grace Hopper");
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page).toHaveURL("/");
    expect(sql(`select p.display_name from profiles p join auth.users u on u.id = p.id where u.email = '${email}'`)).toBe("Grace Hopper");
    await page.getByRole("tab", { name: "Profile" }).click();
    await expect(screenHeading(page, "Grace Hopper")).toBeVisible();

    // Signed out, then cancelled at the provider: back on sign-in, saying so.
    await page.evaluate(() => localStorage.clear());
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Continue with Apple" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("alert")).toHaveText("You didn't finish signing in with Apple. Try again, or use your email.");
    // No leftover query (the web build's router keeps the fragment; on a phone there's none).
    await expect(page).toHaveURL(/\/sign-in(#.*)?$/);
  });

  test("a new account is confirmed by email, on the website", async ({ page }) => {
    const email = unique("appnewbie");
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill("short");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("Use at least 8 characters for your password.");
    await page.getByLabel("Password").fill("a-long-password");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page.getByRole("status")).toContainText(`Check your email. We've sent a link to ${email} to confirm your account, then sign in here.`);

    // Not until it's confirmed.
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Confirm your email first");
    await expect(page.getByRole("button", { name: "Resend the email" })).toBeVisible();

    const { link } = await emailTo(email, "Confirm your PropperBrew account");
    await page.goto(link!);
    await expect(page).toHaveURL(new RegExp(`^${webUrl}/welcome`));
    await expect(page.getByRole("heading", { name: "Welcome to PropperBrew" })).toBeVisible();

    await page.goto(`http://localhost:${ports.mobile}/sign-in`);
    await signInWithForm(page, email, "a-long-password");
    await expect(page).toHaveURL("/");
  });

  test("forgot your password: the link opens the website to choose a new one", async ({ page }) => {
    const user = await createUser("appforgetful");
    await page.goto("/sign-in");
    await page.getByLabel("Email address").fill(user.email);
    await page.getByRole("button", { name: "Forgot your password?" }).click();
    await expect(page).toHaveURL(`/forgot-password?email=${encodeURIComponent(user.email)}`);
    // The sign-in screen stays mounted underneath.
    await expect(page.getByLabel("Email address").filter({ visible: true })).toHaveValue(user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("status")).toHaveText(
      `If there's an account for ${user.email}, we've sent it a link. Choose your new password there, then sign in here with it.`,
    );
    const { link } = await emailTo(user.email, "Reset your PropperBrew password");
    await page.goto(link!);
    await expect(page).toHaveURL(new RegExp(`^${webUrl}/reset-password`));
    await expect(page.getByRole("form", { name: "Choose a new password" })).toBeVisible();
  });

  test("signing in from a prompt brings you back to it", async ({ page }) => {
    const user = await createUser("appreturner");
    await page.goto("/basket");
    await page.getByRole("button", { name: "Sign in to see your basket" }).click();
    await expect(page).toHaveURL("/sign-in");
    await signInWithForm(page, user.email, user.password);
    await expect(page).toHaveURL("/basket");
    await expect(page.getByText("Your basket is empty.")).toBeVisible();
  });

  test("account settings: change password, sign out, delete the account", async ({ page }) => {
    const user = await createUser("appleaver");
    await page.goto("/profile");
    await page.getByRole("button", { name: "Sign in to see your profile" }).click();
    await signInWithForm(page, user.email, user.password);
    await expect(page).toHaveURL("/profile");
    await page.getByRole("button", { name: "Account settings" }).click();
    await expect(page).toHaveURL("/account");

    const password = page.getByRole("region", { name: "Password" });
    await password.getByLabel("Current password").fill("wrong-password");
    await password.getByLabel("New password").fill("another-long-password");
    await password.getByRole("button", { name: "Change password" }).click();
    await expect(password.getByRole("alert")).toHaveText("That's not your current password.");
    await password.getByLabel("Current password").fill(user.password);
    await password.getByRole("button", { name: "Change password" }).click();
    await expect(password.getByRole("status")).toHaveText("Your password has been changed.");

    await page.getByRole("region", { name: "Sign out" }).getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL("/");
    await page.goto("/sign-in");
    // Signing out on purpose isn't "you've been signed out".
    await expect(page.getByText("You've been signed out.", { exact: false })).toHaveCount(0);
    await signInWithForm(page, user.email, "another-long-password");
    await expect(page).toHaveURL("/");

    await page.goto("/account");
    const danger = page.getByRole("region", { name: "Delete your account" });
    const remove = danger.getByRole("button", { name: "Delete my account" });
    await expect(remove).toBeDisabled();
    await danger.getByLabel("Type “delete my account” to confirm").fill("delete my account");
    await remove.click();
    await expect(page).toHaveURL("/");
    expect(sql(`select count(*) from auth.users where id = '${user.id}'`)).toBe("0");

    await page.goto("/sign-in");
    await signInWithForm(page, user.email, "another-long-password");
    await expect(page.getByRole("alert")).toHaveText("That email and password don't match an account.");
  });

  test("a session that runs out says so on the sign-in screen", async ({ page }) => {
    const user = await createUser("appsleepy");
    await page.goto("/sign-in");
    await signInWithForm(page, user.email, user.password);
    await expect(page).toHaveURL("/");
    // The stored session has run out by the time the app next starts. Changed as the next page
    // loads, before the app does: changed under the open app, it can drop it before the reload.
    await page.addInitScript(() => {
      const key = Object.keys(localStorage).find((k) => k.endsWith("-auth-token"));
      if (!key) return;
      const session = JSON.parse(localStorage.getItem(key)!);
      localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1, refresh_token: "revoked" }));
    });
    await page.goto("/sign-in");
    await expect(page.getByRole("status")).toHaveText("You've been signed out. Sign in again to carry on.");
  });
});

test.describe("reporting", () => {
  test.afterAll(() => sql("delete from reports"));

  test("report someone's review from the coffee screen", async ({ page }) => {
    await signIn(page);
    await page.goto(beanPath);
    const reviews = page.getByRole("region", { name: "Reviews" });
    // Not on your own review.
    await expect(reviews.getByRole("button", { name: "Report alice's review" })).toHaveCount(0);
    await reviews.getByRole("button", { name: "Report ben's review" }).click();
    const sheet = page.getByRole("dialog", { name: "Report ben's review" });
    await sheet.getByRole("button", { name: "Send report" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Choose what's wrong.");
    await sheet.getByRole("radio", { name: "Spam or advertising" }).click();
    await sheet.getByRole("button", { name: "Send report" }).click();
    await expect(reviews.getByRole("status")).toHaveText("Thanks for telling us. We'll take a look.");
    expect(sql("select target_type || '|' || reason from reports where reporter_id = '" + seed.alice.id + "'")).toBe("review|spam");
  });

  test("signed out, report asks you to sign in", async ({ page }) => {
    await page.goto(beanPath);
    await page.getByRole("region", { name: "Reviews" }).getByRole("button", { name: "Report ben's review" }).click();
    await expect(page).toHaveURL("/sign-in");
  });
});

test.describe("photos", () => {
  const photo = new URL("../../apps/api/public/mock/kochere.jpg", import.meta.url).pathname;
  test.afterAll(() => {
    sql(`update profiles set avatar_url = null where id = '${seed.alice.id}'`);
    clearReviews(seed.cerrado.id);
  });

  test("a profile photo from the photo library", async ({ page }) => {
    await signIn(page);
    await page.goto("/profile");
    await page.getByRole("button", { name: "Edit profile" }).click();
    const form = page.getByRole("form", { name: "Edit profile" });
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), form.getByRole("button", { name: "Choose photo" }).click()]);
    await chooser.setFiles(photo);
    await expect(form.getByRole("button", { name: "Change photo" })).toBeVisible();
    await expect(form.getByRole("img", { name: "Profile photo preview" })).toBeVisible();
    await form.getByRole("button", { name: "Save profile" }).click();
    await expect(form).toHaveCount(0);
    expect(sql(`select avatar_url from profiles where id = '${seed.alice.id}'`)).toMatch(new RegExp(`/uploads/avatar/${seed.alice.id}/[0-9a-f-]+\\.webp$`));
    await expect(page.locator(`img[src*="/uploads/avatar/${seed.alice.id}/"]`).filter({ visible: true })).toHaveCount(1);
  });

  test("a review with a photo", async ({ page }) => {
    await signIn(page);
    await page.goto(`/review/${seed.cerrado.roasterSlug}/${seed.cerrado.slug}`);
    await page.getByRole("radio", { name: "5 stars" }).click();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose photo" }).click()]);
    await chooser.setFiles(photo);
    await expect(page.getByRole("img", { name: "Your photo (optional) preview" })).toBeVisible();
    await page.getByRole("button", { name: "Post review" }).click();
    // Opened straight from a link, posting goes on to the coffee.
    await expect(page).toHaveURL(`/bean/${seed.cerrado.roasterSlug}/${seed.cerrado.slug}`);
    await expect(page.getByRole("region", { name: "Reviews" }).locator('img[src*="/uploads/review/"]')).toHaveCount(1);
  });
});

test.describe("brew journal", () => {
  test.beforeEach(() => sql(`delete from brews where user_id = '${seed.alice.id}'`));
  test.afterAll(() => sql(`delete from brews where user_id = '${seed.alice.id}'`));

  test("log a brew from a bag on your shelf, then change it and brew it again", async ({ page }) => {
    await signIn(page);
    await page.goto("/journal");
    await expect(page.getByText("No brews yet.", { exact: false })).toBeVisible();
    await expect(page.getByLabel("Brews: 0")).toBeVisible();
    await page.getByRole("link", { name: `Log a brew of ${seed.cerrado.name}` }).click();
    await expect(page).toHaveURL(/\/brew\/new\?/);
    const form = page.getByRole("form", { name: "Brew" }).filter({ visible: true });
    await form.getByRole("button", { name: "Save brew" }).click();
    await expect(form.getByText("Enter the coffee dose")).toBeVisible();
    await form.getByRole("radio", { name: "AeroPress", exact: true }).click();
    await form.getByLabel("Coffee (g)").fill("15");
    await form.getByLabel("Water (g)").fill("230");
    await expect(form.getByLabel("Ratio 1:15.3")).toBeVisible();
    await form.getByLabel("Brew time").fill("1:45");
    await form.getByRole("radio", { name: "4 stars" }).click();
    await form.getByLabel("Notes").fill("Chocolatey. Keep it.");
    await form.getByRole("button", { name: "Save brew" }).click();

    await expect(page).toHaveURL("/journal");
    const recent = page.getByRole("region", { name: "Recent brews" }).filter({ visible: true });
    const brew = recent.getByRole("link", { name: new RegExp(`^AeroPress, ${seed.cerrado.name}, `) });
    await expect(brew).toContainText("15g → 230g (1:15.3) · 1:45");
    await expect(brew).toContainText("Chocolatey. Keep it.");
    await expect(page.getByLabel("Brew: 1").filter({ visible: true })).toBeVisible();
    await expect(page.getByLabel("Favourite: AeroPress").filter({ visible: true })).toBeVisible();

    // Change it.
    await brew.click();
    await expect(page).toHaveURL(/\/brew\/[0-9a-f-]{36}$/);
    const edit = page.getByRole("form", { name: "Brew" }).filter({ visible: true });
    await expect(edit.getByLabel("Notes")).toHaveValue("Chocolatey. Keep it.");
    await edit.getByLabel("Notes").fill("Chocolatey. Next time 240g.");
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL("/journal");
    await expect(recent.getByText("Chocolatey. Next time 240g.")).toBeVisible();

    // Brew it again: the form starts from that brew, without its stars and notes.
    await recent.getByRole("link", { name: /^AeroPress/ }).click();
    await page.getByRole("button", { name: "Brew again" }).click();
    await expect(page.getByText("Starting from that brew.", { exact: false })).toBeVisible();
    const again = page.getByRole("form", { name: "Brew" }).filter({ visible: true });
    await expect(again.getByLabel("Water (g)")).toHaveValue("230");
    await expect(again.getByLabel("Notes")).toHaveValue("");
    await again.getByLabel("Water (g)").fill("240");
    await again.getByRole("button", { name: "Save brew" }).click();
    await expect(page).toHaveURL("/journal");
    await expect(recent.getByRole("link")).toHaveCount(2);
    expect(sql(`select string_agg(water_weight_g::text, ',' order by brewed_at) from brews where user_id = '${seed.alice.id}'`)).toBe("230,240");

    // Delete one.
    await recent.getByRole("link").first().click();
    await page.getByRole("button", { name: "Delete this brew" }).click();
    await expect(page).toHaveURL("/journal");
    await expect(recent.getByRole("link")).toHaveCount(1);
  });

  test("log the brew you just made from a recipe", async ({ page }) => {
    await signIn(page);
    await page.goto(`/recipe/${seed.inStock.v60RecipeId}`);
    await page.getByRole("button", { name: "Log this brew" }).click();
    await expect(page.getByText("Starting from the recipe.", { exact: false })).toBeVisible();
    const form = page.getByRole("form", { name: "Brew" }).filter({ visible: true });
    await expect(form.getByRole("radio", { name: "V60 Pour-Over", exact: true })).toHaveAttribute("aria-checked", "true");
    await expect(form.getByLabel("Coffee (g)")).toHaveValue("15");
    await form.getByRole("button", { name: "Save brew" }).click();
    await expect(page).toHaveURL("/journal");
    expect(sql(`select recipe_id from brews where user_id = '${seed.alice.id}'`)).toBe(seed.inStock.v60RecipeId);
  });

  test("signed out, logging a brew asks you to sign in", async ({ page }) => {
    await page.goto(`/recipe/${seed.inStock.v60RecipeId}`);
    await page.getByRole("button", { name: "Log this brew" }).click();
    await expect(page).toHaveURL("/sign-in");
  });
});

test.describe("roaster reviews", () => {
  test.beforeEach(() => sql("delete from roaster_reviews"));
  test.afterAll(() => sql("delete from roaster_reviews"));

  test("review a roaster from its screen (Rate Roaster)", async ({ page }) => {
    await signIn(page);
    await page.goto(`/roaster/${seed.secondRoaster.slug}`);
    const region = page.getByRole("region", { name: "What People Say" });
    await expect(region.getByText(`No reviews of ${seed.secondRoaster.name} yet.`)).toBeVisible();
    await region.getByRole("button", { name: `Review ${seed.secondRoaster.name}` }).click();
    await expect(page).toHaveURL(`/roaster-review/${seed.secondRoaster.slug}`);
    await expect(page.getByText("Reviewing roaster")).toBeVisible();

    await page.getByRole("button", { name: "Submit feedback" }).click();
    await expect(page.getByRole("alert")).toHaveText("Choose an overall rating.");
    await page.getByRole("radio", { name: "4 stars" }).click();
    await page.getByRole("radio", { name: "Shipping 5 of 5" }).click();
    await expect(page.getByText("5.0 / 5.0")).toBeVisible();
    await page.getByLabel("The narrative").fill("Fast and plastic-free.");
    await expect(page.getByText("218 characters left")).toBeVisible();
    await page.getByLabel("Add a note").fill("Hazelnut");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("button", { name: "Remove Hazelnut" })).toBeVisible();
    await page.getByRole("button", { name: "Submit feedback" }).click();

    await expect(page).toHaveURL(`/roaster/${seed.secondRoaster.slug}`);
    await expect(region.getByText("“Fast and plastic-free.”")).toBeVisible();
    await expect(region.getByText("Shipping 5/5")).toBeVisible();
    await expect(region.getByRole("button", { name: "Edit your review" })).toBeVisible();
    expect(sql("select rating || '|' || shipping || '|' || array_to_string(notes, ',') from roaster_reviews")).toBe("4|5|Hazelnut");
  });

  test("signed out, reviewing a roaster asks you to sign in", async ({ page }) => {
    await page.goto(`/roaster/${seed.secondRoaster.slug}`);
    await page.getByRole("region", { name: "What People Say" }).getByRole("button", { name: `Review ${seed.secondRoaster.name}` }).click();
    await expect(page).toHaveURL("/sign-in");
  });
});

test.describe("following and notifications", () => {
  const cleanUp = () => sql("delete from roaster_follows; delete from notifications;");
  test.beforeEach(cleanUp);
  test.afterAll(cleanUp);

  test("follow a roaster from its screen; its new coffees show on Explore", async ({ page }) => {
    await signIn(page);
    await page.goto(`/roaster/${seed.secondRoaster.slug}`);
    await page.getByRole("button", { name: `Follow ${seed.secondRoaster.name}` }).click();
    await expect(page.getByRole("button", { name: "Following" })).toBeVisible();
    await page.goto("/");
    const section = page.getByRole("region", { name: "From roasters you follow" });
    await expect(section.getByText(seed.kochere.name)).toBeVisible();
    await expect(section.getByText(seed.cerrado.name)).toBeVisible();
  });

  test("the bell shows unread notifications; opening one goes where it's about", async ({ page }) => {
    sql(`insert into notifications (user_id, kind, title, body, path, created_at) values
           ('${seed.alice.id}', 'peak', 'Ready to brew', 'Cerrado Pulped Natural has rested.', '/journal', now() - interval '1 hour'),
           ('${seed.alice.id}', 'new_coffee', 'New from Hackney Heights', 'Kochere Natural has just arrived.', '/bean/${seed.kochere.roasterSlug}/${seed.kochere.slug}', now())`);
    await signIn(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Notifications, 2 unread" }).click();
    await expect(page).toHaveURL("/notifications");
    const items = page.getByRole("link", { name: /^Unread: / });
    await expect(items).toHaveCount(2);
    await expect(items.first()).toHaveAccessibleName("Unread: New from Hackney Heights. Kochere Natural has just arrived.");
    await items.first().click();
    await expect(page).toHaveURL(`/bean/${seed.kochere.roasterSlug}/${seed.kochere.slug}`);
    await expect.poll(() => sql(`select count(*) from notifications where user_id = '${seed.alice.id}' and read_at is null`)).toBe("1");

    await page.goto("/notifications");
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(page.getByRole("link", { name: /^Unread: / })).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  });

  test("signed out, following and notifications ask you to sign in", async ({ page }) => {
    await page.goto("/notifications");
    await expect(page.getByRole("button", { name: "Sign in to see your notifications" })).toBeVisible();
    await page.goto(`/roaster/${seed.secondRoaster.slug}`);
    await page.getByRole("button", { name: `Follow ${seed.secondRoaster.name}` }).click();
    await expect(page).toHaveURL("/sign-in");
  });
});

test.describe("subscriptions", () => {
  const cleanUp = () => sql("delete from checkouts where subscription_id is not null; delete from subscriptions;");
  test.beforeEach(cleanUp);
  test.afterAll(cleanUp);

  test("subscribe from a coffee, pay on Stripe's page, then pause it", async ({ page }) => {
    await signIn(page);
    await page.goto(`/bean/${seed.kochere.roasterSlug}/${seed.kochere.slug}`);
    await page.getByRole("button", { name: "Subscribe: every 2 or 4 weeks" }).click();
    await expect(page).toHaveURL(/\/subscribe\?/);
    await page.getByRole("radio", { name: "Every 4 weeks", exact: true }).click();
    const summary = page.getByRole("region", { name: "Your subscription" });
    await expect(summary).toContainText("Every 4 weeks · £17.95");
    await page.getByLabel("Full name").fill("Alice Smith");
    await page.getByLabel("Street address").fill("1 Mare Street");
    await page.getByLabel("Town or city").fill("London");
    await page.getByLabel("Postcode").fill("e8 1aa");

    const [stripe] = await Promise.all([page.waitForEvent("popup"), summary.getByRole("button", { name: "Subscribe · £17.95" }).click()]);
    await expect(stripe).toHaveURL(new RegExp(`^http://localhost:${ports.fakeStripe}/pay/`));
    await stripe.getByRole("button", { name: "Pay £17.95" }).click();
    await expect(stripe.getByRole("heading", { name: "Payment received" })).toBeVisible();
    await stripe.close();

    // Watching for the new one (?started=) until Stripe has confirmed it.
    await expect(page).toHaveURL(/\/subscriptions\?started=[0-9a-f-]{36}$/);
    const card = page.getByRole("region", { name: "Kochere Natural · 250g / Wholebean" });
    await expect(card).toContainText("Active");
    await expect(page.getByText("Confirming your subscription…")).toHaveCount(0);
    await expect(card).toContainText("every 4 weeks · £17.95 each time");
    await card.getByRole("button", { name: "Pause" }).click();
    await expect(card).toContainText("Paused: nothing is sent or charged until you resume.");
    expect(sql("select status from subscriptions")).toBe("paused");
  });
});
