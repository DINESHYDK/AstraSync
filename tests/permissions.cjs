const { chromium } = require("playwright-core"),
  fs = require("fs"),
  path = require("path"),
  os = require("os");
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "astra-perm-")),
    ext = path.join(tmp, "extension");
  fs.cpSync("extension", ext, { recursive: true });
  const manifest = path.join(ext, "manifest.json");
  const original = fs.readFileSync(manifest, "utf8");
  const start = async () =>
    chromium.launchPersistentContext(path.join(tmp, "profile"), {
      executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
      headless: true,
      args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
    });
  const assert = require("node:assert/strict");
  const old = JSON.parse(original);
  old.optional_host_permissions = old.optional_host_permissions.filter(
    (s) => !s.includes("takeuforward"),
  );
  old.version = "0.4.0";
  fs.writeFileSync(manifest, JSON.stringify(old));
  const ctx = await start();
  try {
    const sw =
      ctx.serviceWorkers().find((s) => s.url().endsWith("/worker.js")) ||
      (await ctx.waitForEvent("serviceworker", {
        predicate: (s) => s.url().endsWith("/worker.js"),
        timeout: 4500,
      }));
    // Browsers disable unpacked extensions on reload while Developer mode is off.
    const manager = await ctx.newPage();
    await manager.goto("chrome://extensions");
    await manager.evaluate(() =>
      chrome.developerPrivate.updateProfileConfiguration({
        inDeveloperMode: true,
      }),
    );
    fs.writeFileSync(manifest, original);
    const page = await ctx.newPage();
    await page.goto(new URL("index.html#settings", sw.url()).href);

    await page.waitForSelector("#reloadExtension:visible", { timeout: 3000 });
    assert.ok(await page.isDisabled("#tufToggle"));
    await page.evaluate(() =>
      chrome.storage.local.set({ testJournal: "keep" }),
    );
    const next = ctx.waitForEvent("page", { timeout: 5000 });
    await page.click("#reloadExtension", { noWaitAfter: true });
    const settings = await next;
    await settings.waitForURL("**/index.html#settings", { timeout: 4000 });
    await settings.waitForSelector("#tufConsent:visible", { timeout: 4000 });
    assert.equal(await settings.isVisible("#reloadCard"), false);
    assert.equal(
      await settings.evaluate(
        async () => (await chrome.storage.local.get("testJournal")).testJournal,
      ),
      "keep",
    );
    assert.equal(
      await settings.evaluate(() => chrome.runtime.getManifest().version),
      JSON.parse(original).version,
    );
    const result = await settings.evaluate(async () => {
      const { tufSites } = await import("./capture.mjs");
      return Promise.race([
        chrome.permissions.request(tufSites).catch((e) => e.message),
        new Promise((r) => setTimeout(() => r("pending"), 1100)),
      ]);
    });
    assert.ok(
      result === "pending" || typeof result === "boolean",
      String(result),
    );
    console.log(
      "Passed stale manifest detection, reload, Settings recovery, local preservation and native TUF request:",
      result,
    );
  } finally {
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
