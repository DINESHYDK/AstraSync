const assert = require("node:assert/strict"),
  path = require("node:path");
const { chromium } = require("playwright-core");
const ext = path.resolve("extension");
(async () => {
  const ctx = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    headless: true,
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
    viewport: { width: 900, height: 860 },
  });
  try {
    const isGuide = (p) => p.url().endsWith("/welcome.html");
    const page =
      ctx.pages().find(isGuide) ||
      (await ctx.waitForEvent("page", { predicate: isGuide, timeout: 9000 }));
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = async (name) => {
      if (process.env.ASTRA_SHOTS)
        await page.screenshot({
          path: path.join(process.env.ASTRA_SHOTS, name + ".png"),
          fullPage: true,
        });
    };
    const heading = (text) =>
      page.locator("h1:visible", { hasText: text }).waitFor();
    const sw =
      ctx.serviceWorkers().find((s) => s.url().endsWith("/worker.js")) ||
      (await ctx.waitForEvent("serviceworker", { timeout: 5000 }));
    await sw.evaluate(() => {
      globalThis.privateRepo = false;
      globalThis.deny = true;
      globalThis.fetch = async (url) =>
        globalThis.deny
          ? Response.json({ message: "Not Found" }, { status: 404 })
          : Response.json(
              url.includes("/git/ref/")
                ? { object: { sha: "head" } }
                : url.includes("/git/")
                  ? { sha: "blob" }
                  : { private: globalThis.privateRepo, id: 7 },
            );
    });
    await heading("Every solution");
    const playing = () =>
      page.evaluate(
        () =>
          document
            .querySelector("#logo")
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === "running").length,
      );
    // The logo animation must finish by itself instead of looping.
    for (let i = 0; i < 40 && (await playing()); i++)
      await page.waitForTimeout(200);
    assert.equal(await playing(), 0);
    await shot("w1");
    await page.click("#logo");
    assert.ok((await playing()) > 0);
    await page.click("#next");
    await heading("home for your code");
    const repo = new URL(await page.getAttribute("#newRepo", "href"));
    assert.equal(repo.searchParams.get("visibility"), "private");
    await shot("w2");
    await page.click("#next");
    await heading("key for AstraSync");
    const token = new URL(await page.getAttribute("#newToken", "href"));
    assert.equal(token.searchParams.get("contents"), "write");
    assert.ok(await page.isDisabled("#next"));
    assert.equal(await page.textContent("#next"), "Get your key to continue");
    await shot("w3");
    await page.click("#back");
    await heading("home for your code");
    assert.equal(await page.isDisabled("#next"), false);
    await page.click("#next");
    assert.ok(await page.isDisabled("#next"));
    await page.waitForSelector("#next:enabled", { timeout: 11000 });
    assert.equal(await page.textContent("#next"), "Next");
    await page.click("#next");
    await heading("Connect the two");
    await page.getByText("Skip for now").click();
    await page.waitForSelector("#needsConnection:visible");
    assert.ok(await page.isDisabled("#lc"));
    await page.click("#back");
    await page.fill("[name=repo]", "https://github.com/demo/dsa-practice");
    await page.fill("[name=token]", "TEST_FAKE");
    await page.click("#verify");
    await page.waitForSelector("#notice.error:visible");
    assert.equal(await page.inputValue("[name=token]"), "TEST_FAKE");
    await shot("w4-error");
    await sw.evaluate(() => (globalThis.deny = false));
    await page.click("#verify");
    await page.waitForSelector("#publicLine:visible");
    await sw.evaluate(() => (globalThis.privateRepo = true));
    await page.click("#verify");
    await page.waitForSelector("#connected:visible");
    assert.equal(await page.inputValue("[name=token]"), "");
    assert.ok(
      !JSON.stringify(
        await page.evaluate(() => chrome.storage.local.get(null)),
      ).includes("TEST_FAKE"),
    );
    await shot("w4");
    await page.reload();
    await heading("Connect the two");
    await page.click("#next");
    await heading("saves by itself");
    await page.click("#lc");
    await page.getByText("Tick the box above").waitFor();
    // The browser's own permission prompt cannot be clicked in a headless run.
    await page.evaluate(() => {
      chrome.permissions.request = async () => false;
    });
    await page.check("#consent");
    await page.click("#lc");
    await page.getByText("did not allow LeetCode").waitFor();
    assert.equal(await page.getAttribute("#lc", "aria-checked"), "false");
    await shot("w5");
    await page.click("#next");
    await heading("Submit one problem");
    assert.match(
      await page.getAttribute("#repoLink", "href"),
      /demo\/dsa-practice\/tree\/main\/DSA\/submissions$/,
    );
    await shot("w6");
    await page.evaluate(() => chrome.storage.local.set({ dark: true }));
    await page.reload();
    await shot("w6-dark");
    await page.setViewportSize({ width: 420, height: 800 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
      0,
    );
    await shot("w6-narrow");
    await page.click("#next");
    await page.waitForURL("**/index.html#journal");
    assert.deepEqual(errors, []);
    console.log(
      "Passed first-run guide, errors, public consent, connection, permission refusal and finish.",
    );
  } finally {
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
