/** Check motion, widgets, navigation, and responsive layouts on a token-free build.
 * Run: npm run verify:browser -- <base-url> with system Chrome installed.
 * Writes screenshots; exit 0 when assertions pass, nonzero on browser or assertion failure.
 */
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const base = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const output = process.env.BROWSER_ARTIFACT_DIR || ".next/review";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: true });
const errors = [];

async function context(options) {
  const instance = await browser.newContext(options);
  instance.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
  await instance.route("https://mt.marcopontili.com/**", (route) => route.abort());
  return instance;
}

try {
  const mobile = await context({ viewport: { width: 390, height: 667 }, reducedMotion: "no-preference" });
  const page = await mobile.newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  const visual = page.locator(".publishing-visual");
  const state = (value) => page.waitForFunction((expected) =>
    document.querySelector(".publishing-visual")?.getAttribute("data-motion") === expected, value);
  const time = () => visual.evaluate((el) =>
    el.querySelector(".publishing-visual__track span").getAnimations()[0]?.currentTime ?? 0);
  await page.locator("footer").scrollIntoViewIfNeeded();
  await state("paused");
  const initialTime = await time();
  assert.deepEqual(await visual.locator(".publishing-visual__stage").evaluateAll((stages) =>
    stages.map((stage) => getComputedStyle(stage).animationDelay)), ["0s", "0.25s"]);
  await page.waitForTimeout(5100);
  assert.ok(Math.abs(await time() - initialTime) < 40, "Offscreen sequence must wait for the reader");
  await visual.scrollIntoViewIfNeeded();
  await state("running");
  await page.waitForTimeout(350);
  assert.ok(await time() > 0, "Visible sequence must advance");

  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await state("paused");
  const hiddenTime = await time();
  await page.waitForTimeout(200);
  assert.ok(Math.abs(await time() - hiddenTime) < 40, "Hidden-tab event must pause progress");
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await state("running");
  await page.locator("footer").scrollIntoViewIfNeeded();
  await state("paused");
  const pausedTime = await time();
  await page.waitForTimeout(250);
  assert.ok(Math.abs(await time() - pausedTime) < 40, "Offscreen sequence must retain progress");
  await visual.scrollIntoViewIfNeeded();
  await state("running");
  assert.ok(await time() >= pausedTime, "Returning to the illustration must not restart it");
  await state("static");
  await page.locator("footer").scrollIntoViewIfNeeded();
  await visual.scrollIntoViewIfNeeded();
  assert.equal(await visual.getAttribute("data-motion"), "static", "Completed sequence must not replay");

  await page.reload({ waitUntil: "networkidle" });
  const held = () => page.evaluate(() => document.querySelector("main").getAnimations({ subtree: true })
    .filter((animation) => animation.constructor === Animation && animation.playState === "paused").length);
  assert.ok(await held() > 0, "Offscreen blocks should await scrolling");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await state("static");
  assert.equal(await held(), 0, "Enabling reduced motion must release all held blocks");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await page.goto(`${base}/de`, { waitUntil: "networkidle" });
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(".skip-link").evaluate((el) => el === document.activeElement), true);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "main");
  assert.equal(await page.getByRole("complementary", { name: "Seiteninformationen", exact: true }).count(), 1);
  const menu = page.getByRole("button", { name: "Menü" });
  await menu.focus();
  await page.keyboard.press("Space");
  assert.equal(await menu.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.ok(await menu.evaluate((el) => el === document.activeElement));
  await menu.click();
  const outside = page.locator("main a").first();
  await outside.focus();
  await page.keyboard.press("Escape");
  assert.ok(await outside.evaluate((el) => el === document.activeElement));
  await menu.click();
  await page.locator("#site-nav").getByRole("link", { name: "Block-Bibliothek", exact: true }).click();
  await page.waitForURL("**/de/blocks");
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.match(await page.locator("footer").innerText(), /Entdecken[\s\S]*Projekt[\s\S]*Datenschutz/);
  await page.locator("footer").getByRole("link", { name: "So funktioniert es", exact: true }).click();
  await page.waitForURL("**/de/how-it-works");
  assert.equal(await page.locator("html").getAttribute("lang"), "de");
  assert.ok(await page.locator(".related-content a").count() > 0, "Localized related stories must resolve");
  await page.locator(".related-content a").first().click();
  await page.waitForURL("**/de/content-relationships");
  assert.equal(await page.locator("main h1").innerText(), "Inhalte verknüpfen");
  assert.ok(await page.locator("main .code-example a").count() > 0, "Learning notes must link to their implementation");
  await page.getByRole("button", { name: "Menü" }).click();
  await page.locator(".lang-switch").getByRole("link", { name: "EN: English", exact: true }).click();
  await page.waitForURL("**/content-relationships");
  await page.waitForFunction(() => document.documentElement.lang === "en");
  assert.equal(await page.locator("main h1").innerText(), "Content relationships");
  assert.match(await page.locator("footer").innerText(), /Explore[\s\S]*Project[\s\S]*Privacy/);
  assert.equal(await page.locator("footer").getByRole("link", { name: /Marco Pontili/ }).getAttribute("title"), "Marco Pontili");
  assert.equal(await page.locator("footer").getByRole("link", { name: /Marco Pontili/ }).getAttribute("target"), "_blank");
  assert.equal(await page.locator("footer").getByRole("link", { name: /Marco Pontili/ }).getAttribute("rel"), "noopener");
  await mobile.close();

  const animated = await context({ viewport: { width: 1440, height: 1000 }, reducedMotion: "no-preference" });
  const sequencePage = await animated.newPage();
  for (const route of ["how-it-works", "blocks", "content-relationships", "cache-invalidation", "for-agents", "privacy"]) {
    await sequencePage.goto(`${base}/${route}`, { waitUntil: "networkidle" });
    if (route === "for-agents" || route === "privacy") {
      assert.equal(await sequencePage.locator(".publishing-visual, main .actions").count(), 0, `${route}: text only`);
      assert.equal(await sequencePage.locator("main").evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
      const resource = sequencePage.waitForResponse((response) => new URL(response.url()).pathname === "/llms.txt" && response.request().isNavigationRequest());
      await sequencePage.locator("footer").getByRole("link", { name: "llms.txt", exact: true }).click();
      const response = await resource;
      assert.equal(response.status(), 200);
      assert.match(response.headers()["content-type"], /text\/plain/);
      assert.match(await sequencePage.locator("body").innerText(), /^# Next Story/);
      continue;
    }
    const illustration = sequencePage.locator(".publishing-visual");
    assert.equal(await illustration.count(), 1, `${route}: one illustration`);
    await illustration.scrollIntoViewIfNeeded();
    await sequencePage.waitForFunction(() => document.querySelector(".publishing-visual")?.dataset.motion === "running");
    assert.ok(await illustration.locator(".publishing-visual__track span").evaluate((el) => el.getAnimations().length) > 0);
    assert.equal(await sequencePage.locator("h1").evaluate((el) => getComputedStyle(el).animationName), "none", `${route}: headline is visible without waiting for motion`);
    assert.equal(await sequencePage.locator("h1").evaluate((el) => getComputedStyle(el).opacity), "1");
    const delays = await sequencePage.locator(".hero .wrap > div:first-child > *").evaluateAll((els) =>
      els.slice(0, 3).map((el) => parseFloat(getComputedStyle(el).animationDelay)));
    assert.ok(delays.length >= 2 && delays[1] > delays[0], `${route}: stagger copy in reading order`);
    if (await sequencePage.locator(".hero__layout").count()) {
      assert.equal(await sequencePage.locator(".hero__layout").evaluate((el) => getComputedStyle(el).alignItems), "start");
    }
    assert.equal(await sequencePage.evaluate(() => [...document.querySelectorAll("#page-content ~ *")]
      .flatMap((el) => el.getAnimations({ subtree: true })).filter((a) => a.animationName === "heading-rise").length), 0, `${route}: body stays static`);
    await sequencePage.getByRole("link", { name: "Discover more", exact: true }).click();
    await sequencePage.waitForURL((url) => url.hash === "#page-content");
    await sequencePage.waitForFunction(() => scrollY > 200);
  }
  await animated.close();

  for (const colorScheme of ["light", "dark"]) {
    const instance = await context({ viewport: { width: 1440, height: 1000 }, colorScheme, reducedMotion: "reduce" });
    const screen = await instance.newPage();
    await screen.goto(base, { waitUntil: "networkidle" });
    assert.equal(await screen.getByText("source: mock", { exact: true }).count(), 0);
    assert.equal(await screen.locator(".footer-mark").getAttribute("href"), "/");
    for (const [name, selector] of [["primary", ".hero .btn:not(.btn--secondary)"], ["secondary", ".hero .btn--secondary"], ["band", ".cta-band .btn"]]) {
      const button = screen.locator(selector).first();
      await button.scrollIntoViewIfNeeded();
      await screen.mouse.move(0, 0);
      const background = () => button.evaluate((el) => getComputedStyle(el).backgroundColor);
      const normal = await background();
      await button.hover();
      await screen.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.notEqual(await background(), normal, `${name} ${colorScheme}: hover feedback`);
      await button.screenshot({ path: `${output}/cta-${name}-${colorScheme}-hover.png` });
      await screen.mouse.move(0, 0);
      await screen.keyboard.press("Tab");
      await button.focus();
      assert.equal(await button.evaluate((el) => el.matches(":focus-visible")), true);
      assert.equal(await button.evaluate((el) => getComputedStyle(el).outlineStyle), "solid");
      await button.screenshot({ path: `${output}/cta-${name}-${colorScheme}-focus.png` });
      await button.evaluate((el) => el.blur());
      await button.hover();
      const hovered = await background();
      await screen.mouse.down();
      await screen.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.notEqual(await background(), hovered, `${name} ${colorScheme}: active feedback`);
      await button.screenshot({ path: `${output}/cta-${name}-${colorScheme}-active.png` });
      await screen.mouse.move(0, 0);
      await screen.mouse.up();
    }
    await screen.goto(`${base}/blocks`, { waitUntil: "networkidle" });
    assert.equal(await screen.locator('#site-nav a[aria-current="page"]').getAttribute("href"), "/blocks");
    assert.equal(await screen.locator(".lang-switch span").evaluate((el) => getComputedStyle(el).borderBottomWidth), "0px");
    assert.equal(await screen.locator(".cta-band .btn").getAttribute("href"), "/campaign-workshop");
    assert.equal(await screen.locator(".block-label").filter({ hasText: /^hero$/ }).count(), 0);
    await screen.locator(".footer-mark").click();
    await screen.waitForURL(`${base}/`);
    await screen.goto(`${base}/de/blocks`, { waitUntil: "networkidle" });
    assert.equal(await screen.locator(".footer-mark").getAttribute("href"), "/de");
    await screen.locator(".footer-mark").click();
    await screen.waitForURL(`${base}/de`);
    await instance.close();
  }

  for (const width of [390, 1440]) {
    for (const locale of ["en", "de"]) {
      const prefix = locale === "de" ? "/de" : "";
      const instance = await context({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      // Exercise UI outcomes without creating contacts or depending on bot verification.
      await instance.route("https://challenges.cloudflare.com/**", (route) => route.abort());
      await instance.addInitScript(() => {
        window.turnstile = {
          render: (_element, options) => { window.__verificationCallback = options.callback; return "review"; },
          execute: () => window.__verificationCallback("review-token"),
          reset: () => {}, remove: () => {},
        };
      });
      await instance.route("**/turnstile/v0/api.js*", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
      const screen = await instance.newPage();
      await screen.goto(`${base}${prefix}`, { waitUntil: "networkidle" });
      await screen.locator(".hero .btn").first().click();
      await screen.waitForURL(`${base}${prefix}/how-it-works`);
      await screen.locator(".cta-band .btn").click();
      await screen.waitForURL(`${base}${prefix}/blocks`);
      await screen.locator(".cta-band .btn").click();
      await screen.waitForURL(`${base}${prefix}/campaign-workshop`);
      await screen.locator('.hero a[href="#campaign-action"]').click();
      const form = screen.locator(".campaign-action__form");
      await form.getByRole("button").click();
      assert.equal(await form.locator('[aria-invalid="true"]').count(), 2);
      assert.equal(await form.locator('input[name="email"]').evaluate((el) => el === document.activeElement), true);
      await screen.screenshot({ path: `${output}/campaign-errors-${locale}-${width}.png`, fullPage: true });
      await form.locator('input[name="email"]').fill("review@example.com");
      await form.locator('input[name="consent"]').check();
      await screen.route("**/api/lead", (route) => route.fulfill({ status: 429, json: { error: "rate_limited" } }));
      await form.getByRole("button").click();
      await screen.waitForFunction(() => document.querySelector('.campaign-action__status[data-tone="error"]')?.textContent?.includes(document.documentElement.lang === "de" ? "Zu viele" : "Too many"));
      assert.equal(await form.getByRole("button").isEnabled(), true);
      assert.equal(await form.locator('input[name="email"]').inputValue(), "review@example.com");
      await screen.route("**/api/lead", (route) => route.fulfill({ json: { ok: true, mode: "demo" } }));
      await form.getByRole("button").click();
      await screen.locator(".campaign-action__success").waitFor();
      assert.equal(await form.isVisible(), false);
      assert.equal(await screen.locator(".campaign-action__success").evaluate((el) => el === document.activeElement), true);
      assert.match(await screen.locator(".campaign-action__success").innerText(), /review@example.com/);
      assert.match(await screen.locator(".campaign-action__next a").getAttribute("href"), /architecture\.md#campaign-to-lead$/);
      assert.ok(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await screen.screenshot({ path: `${output}/campaign-success-${locale}-${width}.png`, fullPage: true });
      await instance.close();
    }
  }

  for (const locale of ["en", "de"]) {
    const prefix = locale === "de" ? "/de" : "";
    const instance = await context({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const screen = await instance.newPage();
    const widget = screen.locator("[data-widget]");
    await screen.goto(`${base}${prefix}/how-it-works`, { waitUntil: "networkidle" });
    const before = await widget.locator(".app-widget__preview li b").allTextContents();
    const down = widget.locator(".app-widget__order li").first().getByRole("button").last();
    await down.focus();
    await screen.keyboard.press("Enter");
    await screen.waitForFunction(() => document.querySelector('[data-widget] [role="status"]')?.textContent);
    const firstStatus = await widget.getByRole("status").textContent();
    await widget.locator(".app-widget__order li").first().getByRole("button").last().click();
    assert.notEqual(await widget.getByRole("status").textContent(), firstStatus, "Every reorder announces its resulting order");
    await widget.locator(".app-widget__order li").first().getByRole("button").last().click();
    assert.deepEqual(await widget.locator(".app-widget__preview li b").allTextContents(), [before[1], before[0], before[2]]);
    await widget.getByRole("button", { name: locale === "de" ? "Veröffentlichen" : "Publish", exact: true }).click();
    assert.deepEqual(await widget.locator(".app-widget__preview li b").allTextContents(), [before[1], before[0], before[2]]);
    await widget.getByRole("button", { name: locale === "de" ? "Zurücksetzen" : "Reset", exact: true }).click();
    assert.deepEqual(await widget.locator(".app-widget__preview li b").allTextContents(), before);

    await screen.goto(`${base}${prefix}/blocks`, { waitUntil: "networkidle" });
    await widget.getByRole("button", { name: locale === "de" ? "Blöcke untersuchen" : "Inspect blocks" }).click();
    await widget.locator(".app-widget__fields dt").first().waitFor();
    const firstBlock = widget.locator(".app-widget__choices button").first();
    await firstBlock.focus();
    await screen.keyboard.press("Space");
    assert.equal(await firstBlock.getAttribute("aria-pressed"), "true");
    assert.match(await widget.innerText(), /Every block on this site/);
    assert.match(await widget.innerText(), /Jeder Block dieser Site/);
    await widget.getByRole("button", { name: "feature_grid", exact: true }).click();
    const field = widget.getByRole("region", { name: "features: EN", exact: true });
    assert.ok(await field.evaluate((el) => el.scrollHeight > el.clientHeight));
    await field.focus();
    await screen.keyboard.press("ArrowDown");
    await screen.waitForFunction(() => document.activeElement?.scrollTop > 0);
    assert.equal(await field.evaluate((el) => getComputedStyle(el).outlineStyle), "solid");
    await field.screenshot({ path: `${output}/block-field-keyboard-${locale}.png` });

    await screen.goto(`${base}${prefix}/campaign-workshop?utm_source=widget-check&utm_campaign=proof`, { waitUntil: "networkidle" });
    const sent = [];
    screen.on("request", (request) => { if (request.method() === "POST") sent.push(request.url()); });
    await widget.getByRole("button").click();
    assert.match(await widget.innerText(), /widget-check/);
    const firstRefresh = await widget.getByRole("status").textContent();
    await widget.getByRole("button").click();
    assert.notEqual(await widget.getByRole("status").textContent(), firstRefresh);
    assert.match(await widget.innerText(), /utm_campaign/);
    assert.deepEqual(sent, [], "Attribution inspection sends nothing");

    await screen.goto(`${base}${prefix}/cache-invalidation`, { waitUntil: "networkidle" });
    const methods = [];
    screen.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/content/")) methods.push(request.method()); });
    const requestButton = widget.getByRole("button", { name: locale === "de" ? "Erneut anfragen" : "Request again" });
    for (let index = 0; index < 6; index++) {
      await requestButton.click();
      await screen.waitForFunction(() => document.querySelector('[data-widget="cache_inspector"] .btn')?.getAttribute("aria-disabled") === "false");
    }
    assert.equal(await widget.locator(".app-widget__timings li").count(), 5);
    assert.deepEqual(methods, Array(6).fill("HEAD"));
    await widget.locator("summary").focus();
    await screen.keyboard.press("Enter");
    assert.equal(await widget.locator("details").getAttribute("open"), "");
    assert.match(await widget.innerText(), /storyblok:[a-f0-9]{64}/);
    await widget.getByRole("button", { name: "blocks", exact: true }).click();
    assert.equal(await widget.locator(".app-widget__timings li").count(), 0);

    for (const width of [320, 390, 768, 1440]) {
      await screen.setViewportSize({ width, height: 900 });
      for (const colorScheme of ["light", "dark"]) {
        await screen.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        for (const route of ["blocks", "how-it-works", "campaign-workshop", "cache-invalidation"]) {
          await screen.goto(`${base}${prefix}/${route}`, { waitUntil: "networkidle" });
          if (route === "blocks" || route === "campaign-workshop") {
            await widget.locator(".btn").first().click();
            await widget.locator("dl").first().waitFor();
          }
          assert.ok(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route} ${locale} ${width}px: widget overflow`);
          if (width === 390 || width === 1440) await widget.screenshot({ path: `${output}/widget-${route}-${locale}-${width}-${colorScheme}.png` });
        }
      }
    }
    await screen.emulateMedia({ forcedColors: "active" });
    await widget.getByRole("button", { name: "blocks", exact: true }).focus();
    assert.notEqual(await widget.getByRole("button", { name: "blocks", exact: true }).evaluate((el) => getComputedStyle(el).outlineStyle), "none");
    await instance.close();
  }

  const banner = (await readFile("README.md", "utf8")).split("</p>")[0] + "</p>";
  for (const width of [390, 1000]) {
  for (const colorScheme of ["light", "dark"]) {
    const instance = await context({ viewport: { width, height: 600 }, colorScheme });
    await instance.route("http://readme.test/**", (route) => route.fulfill({ path: resolve(new URL(route.request().url()).pathname.slice(1)) }));
    const readme = await instance.newPage();
    await readme.setContent(`<base href="http://readme.test/"><style>body{margin:0}</style>${banner}`);
    await readme.locator("img").evaluate((el) => el.decode());
    assert.equal(await readme.locator("img").count(), 1, "README must render one banner");
    assert.ok((await readme.locator("img").evaluate((el) => el.currentSrc)).endsWith(`readme-${colorScheme}-rounded.svg`));
    await readme.screenshot({ path: `${output}/readme-${width === 1000 ? "" : "390-"}${colorScheme}.png` });
    await instance.close();
  }
  }

  for (const width of [320, 390, 768, 1440]) {
    for (const colorScheme of ["light", "dark"]) {
      const instance = await context({ viewport: { width, height: 900 }, colorScheme, reducedMotion: "reduce" });
      const screen = await instance.newPage();
      await screen.goto(`${base}/de/how-it-works`, { waitUntil: "networkidle" });
      assert.ok(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px ${colorScheme}: horizontal overflow`);
      if (width === 390 || width === 1440) {
        await screen.screenshot({ path: `${output}/how-it-works-${width}-${colorScheme}.png`, fullPage: true });
        await screen.locator("footer").screenshot({ path: `${output}/footer-${width}-${colorScheme}.png` });
        await screen.goto(base, { waitUntil: "networkidle" });
        assert.equal(await screen.locator(".publishing-visual").evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
        await screen.screenshot({ path: `${output}/home-${width}-${colorScheme}.png`, fullPage: true });
        for (const route of ["blocks", "content-relationships", "cache-invalidation", "for-agents", "privacy"]) {
          await screen.goto(`${base}/${route}`, { waitUntil: "networkidle" });
          assert.ok(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route} ${width}px: overflow`);
          assert.equal(await screen.locator("main").evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
          await screen.screenshot({ path: `${output}/${route}-${width}-${colorScheme}.png`, fullPage: true });
        }
      }
      await instance.close();
    }
  }

  const slow = await context({ viewport: { width: 1440, height: 1000 }, reducedMotion: "no-preference" });
  await slow.route("**/_next/static/chunks/**", async (route) => { await new Promise((done) => setTimeout(done, 2000)); await route.continue(); });
  const slowPage = await slow.newPage();
  await slowPage.goto(base, { waitUntil: "commit" });
  await slowPage.waitForFunction(() => document.querySelector(".publishing-visual__track") && getComputedStyle(document.body).margin === "0px");
  const beforeHydration = await slowPage.evaluate(() => ({
    motion: document.querySelector(".publishing-visual").dataset.motion,
    opacity: getComputedStyle(document.querySelector(".publishing-visual__stage")).opacity,
    intro: getComputedStyle(document.querySelector(".hero h1")).animationName,
  }));
  assert.deepEqual(beforeHydration, { motion: "pending", opacity: "0.4", intro: "none" }, "Slow load holds the illustration's first frame without hiding the headline");
  await slowPage.waitForFunction(() => document.querySelector(".publishing-visual")?.dataset.motion !== "pending");
  await slow.close();

  const noScript = await context({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const staticPage = await noScript.newPage();
  await staticPage.goto(base, { waitUntil: "networkidle" });
  assert.equal(await staticPage.locator(".publishing-visual__stage").first().evaluate((el) => getComputedStyle(el).opacity), "1", "No-JS illustration shows its finished state");
  assert.equal(await staticPage.locator(".publishing-visual").evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
  assert.equal(await staticPage.locator(".publishing-visual__stage").count(), 2);
  await noScript.close();
  assert.deepEqual(errors, [], "Browser runtime errors");
  console.log(`ok browser: viewport motion, tab events, localization, keyboard, 4 widths, light/dark, no-JS; screenshots in ${output}`);
} finally {
  await browser.close();
}
