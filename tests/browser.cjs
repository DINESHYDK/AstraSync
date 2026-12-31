const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const executablePath = process.env.CHROMIUM_PATH || chromium.executablePath();
(async () => {
  const path = require("path"),
    extension = path.resolve("extension");
  const ctx = await chromium.launchPersistentContext("", {
    executablePath,
    headless: true,
    args: [
      "--disable-extensions-except=" + extension,
      "--load-extension=" + extension,
    ],
    viewport: { width: 1120, height: 940 },
    deviceScaleFactor: 0.75,
  });
  try {
    const sw =
      ctx.serviceWorkers()[0] ||
      (await ctx.waitForEvent("serviceworker", { timeout: 6000 }));
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.error(e));
    page.setDefaultTimeout(4000);
    await page.goto(
      sw.url().replace("worker.js", "index.html") +
        "#https://leetcode.com/problems/two-sum/",
    );
    await page.waitForSelector("#setup:visible");
    console.log("ready", sw.url());
    await sw.evaluate(() => {
      globalThis.calls = [];
      globalThis.fetch = async (url, opt) => {
        if (globalThis.offline) throw Error("Offline");
        if (globalThis.denied && url.endsWith("/git/trees"))
          return Response.json(
            { message: "Resource not accessible by personal access token" },
            { status: 403 },
          );
        calls.push([url, opt.method]);
        let val = url.includes("/git/ref/")
          ? { object: { sha: "head" } }
          : url.includes("/git/commits/")
            ? { tree: { sha: "base" } }
            : url.includes("/git/")
              ? { sha: "commit" }
              : { private: true, id: 12 };
        return Response.json(val);
      };
    });
    await page.fill("[name=repo]", "tester/test");
    await page.fill("[name=token]", "fake");
    await page.click("#setup .primary");
    await page.waitForSelector("#attempt:visible");
    await page.click("#theme");
    await page.selectOption("[name=verdict]", "Accepted");
    await page.fill("[name=code]", "sample");
    await page.click("[name=revision]");
    await page.click("summary");
    await page.fill("[name=notes]", "Remember this");
    await sw.evaluate(() => {
      globalThis.denied = true;
    });
    await page.click("#submit");
    await page.getByText(/Write files · GitHub 403/).waitFor();
    await page.click("#retry");
    await page
      .locator("#notice.error")
      .filter({ hasText: "Contents → Read and write" })
      .waitFor();
    await sw.evaluate(() => {
      globalThis.denied = false;
    });
    await page.click("#retry");
    await page.getByText(/SYNCED ·/).waitFor();
    await page
      .locator("#notice")
      .filter({ hasText: "Synced 1 attempt" })
      .waitFor();
    assert.equal(
      await sw.evaluate(() => calls.filter((c) => c[1] === "PATCH").length),
      1,
    );
    await page.click('[data-view="save"]');
    await page.fill(
      "[name=url]",
      "https://takeuforward.org/practice/dsa/rotate-array",
    );
    await page.selectOption("[name=verdict]", "Wrong answer");
    await page.fill("[name=code]", "// offline attempt");
    await sw.evaluate(() => {
      globalThis.offline = true;
    });
    await page.click("#submit");
    await page.getByText("Offline", { exact: true }).waitFor();
    const submitAgain = () =>
      sw.evaluate(async () => {
        const entry = Object.values(await chrome.storage.local.get(null)).find(
          (v) => v.status === "queued",
        );
        return entry;
      });
    const entry = await submitAgain();
    assert.equal(entry.platform, "TUF");
    assert.equal(entry.code, "// offline attempt");
    const dup = await page.evaluate(
      (data) =>
        chrome.runtime.sendMessage({ type: "save", target: data.target, data }),
      entry,
    );
    assert.match(dup.error, /Already recorded/);
    await sw.evaluate(() => {
      globalThis.offline = false;
    });
    async function change(repo) {
      await page.click('nav [data-view="settings"]');
      await page.fill("[name=repo]", repo);
      await page.fill("[name=token]", "fake");
      await page.click("#setup .primary");
      await page.waitForSelector("#attempt:visible");
    }
    await change("friend/other");
    await page.click('[data-view="journal"]');
    await page.click("#retry");
    await page.waitForTimeout(300);
    assert.equal(
      await sw.evaluate(() => calls.filter((c) => c[1] === "PATCH").length),
      1,
    );
    assert.equal((await submitAgain()).status, "queued");
    await change("tester/test");
    await page.click('[data-view="journal"]');
    await page
      .locator("article p")
      .filter({ hasText: /SYNCED ·/ })
      .nth(1)
      .waitFor();
    assert.equal(
      await sw.evaluate(() => calls.filter((c) => c[1] === "PATCH").length),
      2,
    );
    await page.evaluate(async () => {
      const all = await chrome.storage.local.get(null);
      const [key, row] = Object.entries(all).find(([, v]) => v.status);
      const past = new Date();
      past.setMonth(past.getMonth() - 1, 15);
      const id = "last-month";
      await chrome.storage.local.set({
        ["attempt:" + id]: {
          ...row,
          id,
          title: "Older problem",
          created: past.toISOString(),
        },
      });
    });
    const articles = page.locator("article");
    await page.getByText("Older problem").waitFor();
    assert.equal(await articles.count(), 3);
    await page.click("#calendarToggle");
    await page.click("#days .today");
    assert.equal(await articles.count(), 2);
    await page.click("#prevMonth");
    await page.click('#days [data-day$="-15"]');
    assert.equal(await articles.count(), 1);
    assert.match(await page.textContent("#dayChip"), /15/);
    await page.click("#dayChip");
    assert.equal(await articles.count(), 3);
    assert.equal(await page.isVisible("#dayChip"), false);
    await page.click("#today");
    assert.ok(await page.isDisabled("#nextMonth"));
    const download = page.waitForEvent("download");
    await page.click("#export");
    assert.match((await download).suggestedFilename(), /practice-.*md/);
    assert.ok(
      !JSON.stringify(
        await sw.evaluate(() => chrome.storage.local.get(null)),
      ).includes("fake"),
    );
    console.log(
      "Passed capture, journal, offline, duplicate, destination isolation, retry and export.",
    );
  } finally {
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
