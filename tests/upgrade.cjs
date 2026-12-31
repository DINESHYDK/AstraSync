// Run from a git checkout with the previous release in its history.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { execFileSync } = require("node:child_process");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "astra-upgrade-"));
const ext = path.join(tmp, "extension");
const launch = () =>
  chromium.launchPersistentContext(path.join(tmp, "profile"), {
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    headless: true,
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
async function boot(reload = false) {
  const ctx = await launch();
  let sw =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 5000 }));
  let page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(new URL("index.html", sw.url()).href);
  if (reload) {
    const manager = await ctx.newPage();
    await manager.goto("chrome://extensions");
    await manager.locator("#devMode").first().click({ timeout: 3000 });

    await manager
      .locator("extensions-item #dev-reload-button")
      .first()
      .click({ timeout: 3000 });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    page = await ctx.newPage();
    page.setDefaultTimeout(4500);
    await page.goto(new URL("index.html", sw.url()).href);
    sw =
      ctx.serviceWorkers().at(-1) ||
      (await ctx.waitForEvent("serviceworker", { timeout: 4000 }));
  }
  await page.waitForSelector("section:visible");
  await sw.evaluate(() => {
    globalThis.calls = [];
    globalThis.fetch = async (url, opt) => {
      calls.push([url, opt.method, opt.body]);
      if (globalThis.deny && url.endsWith("/git/blobs"))
        return Response.json(
          { message: "Resource not accessible by personal access token" },
          { status: 403 },
        );
      if (globalThis.offline && url.endsWith("/git/trees"))
        throw Error("Offline");
      return Response.json(
        url.includes("/git/ref/")
          ? { object: { sha: "head" } }
          : url.includes("/git/commits/")
            ? { tree: { sha: "base" } }
            : url.includes("/git/")
              ? { sha: "newcommit" }
              : { private: false, id: 42 },
      );
    };
  });
  return { ctx, sw, page };
}
const connect = (page) =>
  page.evaluate(() =>
    chrome.runtime.sendMessage({
      type: "connect",
      data: {
        repo: "sample/study",
        branch: "main",
        folder: "DSA",
        token: "example",
        publicOK: true,
      },
    }),
  );
const records = (page) =>
  page.evaluate(async () =>
    Object.values(await chrome.storage.local.get(null)).filter((r) => r.status),
  );
(async () => {
  const git = (...args) => execFileSync("git", args);
  fs.mkdirSync(ext);
  for (const file of git("ls-tree", "-r", "--name-only", "163c377", "extension")
    .toString()
    .trim()
    .split("\n")) {
    fs.writeFileSync(path.join(tmp, file), git("show", "163c377:" + file));
  }
  const old = await boot();
  try {
    await old.sw.evaluate(() => {
      globalThis.offline = true;
    });
    assert.ok((await connect(old.page)).message);
    await old.page.evaluate(async () =>
      chrome.runtime.sendMessage({
        type: "save",
        target: (await chrome.storage.local.get("target")).target,
        data: {
          title: "Test",
          url: "https://leetcode.com/problems/two-sum/",
          code: "// previous version",
          language: "cpp",
          topic: "Arrays",
          verdict: "Accepted",
          notes: "keep me",
        },
      }),
    );
    await old.page.waitForFunction(async () =>
      Object.values(await chrome.storage.local.get(null)).some(
        (r) => r.error === "Offline",
      ),
    );
  } finally {
    await old.ctx.close();
  }
  fs.cpSync("extension", ext, { recursive: true });
  const { ctx, sw, page } = await boot(true);
  try {
    const [row] = await records(page);
    assert.equal(row.code, "// previous version");
    assert.equal(row.notes, "keep me");
    assert.equal(row.status, "queued");
    assert.equal(
      await page.evaluate(
        async () => !!(await chrome.storage.session.get("token")).token,
      ),
      false,
    );
    await sw.evaluate(() => {
      globalThis.deny = true;
    });
    const blocked = await connect(page);
    assert.match(blocked.error, /Verify write access · GitHub 403/);
    assert.equal((await records(page))[0].status, "queued");
    await page.waitForFunction(
      async () => (await chrome.action.getBadgeText({})) === "!",
    );
    await sw.evaluate(() => {
      globalThis.deny = false;
    });
    assert.ok((await connect(page)).message);
    await page.waitForFunction(async () =>
      Object.values(await chrome.storage.local.get(null)).some(
        (r) => r.status === "synced",
      ),
    );
    assert.equal((await records(page))[0].id, row.id);
    await page.waitForFunction(
      async () => (await chrome.action.getBadgeText({})) === "",
    );
    assert.equal(
      await sw.evaluate(() => calls.filter((c) => c[1] === "PATCH").length),
      1,
    );
    await page.bringToFront();
    await page.evaluate(() => chrome.action.openPopup());
    await page.waitForFunction(() =>
      chrome.extension
        .getViews({ type: "popup" })[0]
        ?.document.querySelector("#capture:not([hidden])"),
    );
    assert.equal(
      ctx.pages().filter((p) => p.url().endsWith("popup.html")).length,
      0,
    );
    await page.evaluate(() => {
      const w = chrome.extension.getViews({ type: "popup" })[0];
      const f = w.document.querySelector("form");
      for (const [k, v] of Object.entries({
        url: "https://takeuforward.org/practice/dsa/rotate-array",
        code: "// new attempt",
        verdict: "Wrong answer",
        notes: "my note",
      })) {
        f.elements[k].value = v;
        f.elements[k].dispatchEvent(new w.Event("input", { bubbles: true }));
      }
      f.requestSubmit();
    });
    await page.waitForFunction(async () =>
      Object.entries(await chrome.storage.session.get(null)).some(
        ([k, v]) => k.startsWith("draft:") && v.data.notes === "my note",
      ),
    );
    assert.equal((await records(page)).length, 1);
    await page.evaluate(() =>
      chrome.extension.getViews({ type: "popup" })[0].close(),
    );
    await page.waitForFunction(
      () => !chrome.extension.getViews({ type: "popup" }).length,
    );
    await page.bringToFront();
    await page.evaluate(() => chrome.action.openPopup());
    await page.waitForFunction(
      () =>
        chrome.extension
          .getViews({ type: "popup" })[0]
          ?.document.querySelector("#code")?.value === "// new attempt",
    );
    await page.evaluate(() => {
      const doc = chrome.extension.getViews({ type: "popup" })[0].document;
      doc.querySelector("#publish").click();
      doc.querySelector("form").requestSubmit();
    });
    await page.waitForFunction(
      () =>
        chrome.extension
          .getViews({ type: "popup" })[0]
          ?.document.querySelector("#result")?.textContent ===
        "Synced to GitHub",
    );
    assert.equal((await records(page)).length, 2);
    assert.equal(
      await sw.evaluate(() => calls.filter((c) => c[1] === "PATCH").length),
      2,
    );
    console.log(
      "Passed real v0.3.0 profile upgrade, blocked write probe, queued replay, native popup, draft recovery, public consent and sync.",
    );
  } finally {
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
