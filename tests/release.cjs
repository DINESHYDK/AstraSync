const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { chromium } = require("playwright-core");
// Set ASTRA_PART to timer or rest to run the two halves side by side.
const part = process.env.ASTRA_PART;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "astra-release-"));
const ext = path.join(tmp, "extension");
fs.cpSync("extension", ext, { recursive: true });
// Simulate granting the optional sites without a browser permission dialog in headless runs.
const file = path.join(ext, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(file));
manifest.host_permissions.push(...manifest.optional_host_permissions);
delete manifest.optional_host_permissions;
fs.writeFileSync(file, JSON.stringify(manifest));
async function start() {
  const ctx = await chromium.launchPersistentContext(
    path.join(tmp, "profile"),
    {
      executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
      headless: true,
      args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
      viewport: { width: 1120, height: 940 },
      deviceScaleFactor: 0.75,
    },
  );
  const sw =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 5000 }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(5500);
  await page.goto(new URL("index.html#settings", sw.url()).href);
  await page.waitForSelector("#setup:visible");
  await sw.evaluate(() => {
    globalThis.calls = [];
    globalThis.fetch = async (url, opt) => {
      calls.push([url, opt.method, opt.body]);
      return Response.json(
        url.includes("/git/ref/")
          ? { object: { sha: "head" } }
          : url.includes("/git/commits/")
            ? { tree: { sha: "base" } }
            : url.includes("/git/")
              ? { sha: "newcommit" }
              : { private: true, id: 12 },
      );
    };
  });
  return { ctx, sw, page };
}
(async () => {
  let { ctx, sw, page } = await start();
  try {
    await page.fill("[name=repo]", "demo/practice");
    await page.fill("[name=token]", "TEST_FAKE_LOGIN");
    await page.check("[name=remember]");
    await page.click("#setup .primary");
    await page.waitForSelector("#attempt:visible");
    await page.click("nav [data-view=settings]");
    await page.click("#enable");
    await page.getByText("Disable", { exact: true }).waitFor();
    assert.ok(
      !JSON.stringify(
        await page.evaluate(() => chrome.storage.local.get(null)),
      ).includes("TEST_FAKE_LOGIN"),
    );
    if (process.env.ASTRA_SCREEN)
      await page.screenshot({ path: path.join(tmp, "settings.png") });
    console.log("Connected", tmp);
  } finally {
    await ctx.close();
  }
  ({ ctx, sw, page } = await start());
  try {
    await page.waitForSelector("#lock:visible");
    assert.ok(
      await page.evaluate(
        async () =>
          (await chrome.storage.session.get("token")).token ===
          "TEST_FAKE_LOGIN",
      ),
    );
    const problem = await ctx.newPage();
    await problem.route("https://leetcode.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<title>Offline test page</title>",
      }),
    );
    await problem.route("https://leetcode.com/submissions/detail/**", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ state: "SUCCESS", status_code: 11 }),
      }),
    );
    await problem.goto("https://leetcode.com/problems/two-sum/");
    await problem.bringToFront();
    const arm = await page.evaluate(async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return chrome.runtime.sendMessage({
        type: "arm",
        tabId: tab.id,
        target: (await chrome.storage.local.get("target")).target,
        data: {
          url: tab.url,
          title: "Two Sum",
          language: "cpp",
          code: "// captured",
          notes: "note",
          topic: "Arrays",
        },
      });
    });
    assert.ok(arm.message, arm.error);
    const route = (url) =>
      problem.evaluate((url) => history.pushState(null, "", url), url);
    await route("/problems/two-sum/submissions/5678/");
    await page.waitForFunction(
      () =>
        chrome.extension
          .getViews({ type: "popup" })[0]
          ?.document.querySelector("#result")?.textContent ===
        "Synced to GitHub",
    );
    const rows = () =>
      page.evaluate(async () =>
        Object.values(await chrome.storage.local.get(null)).filter(
          (v) => v.status,
        ),
      );
    assert.equal((await rows())[0].submissionId, "5678");
    assert.equal((await rows())[0].verdict, "Unverified");
    const close = async () => {
      await page.evaluate(() =>
        chrome.extension.getViews({ type: "popup" })[0].close(),
      );
      await page.waitForFunction(
        () => !chrome.extension.getViews({ type: "popup" }).length,
      );
    };
    await close();
    await route("/problems/two-sum/");
    await route("/problems/two-sum/submissions/5678/");
    await page.waitForTimeout(350);
    assert.equal(
      await page.evaluate(
        () => chrome.extension.getViews({ type: "popup" }).length,
      ),
      0,
    );
    await route("/problems/two-sum/submissions/5679/");
    await page.waitForFunction(() =>
      chrome.extension
        .getViews({ type: "popup" })[0]
        ?.document.querySelector("#status")
        ?.textContent.includes("5679"),
    );
    assert.equal((await rows()).length, 1);
    await close();
    await page.bringToFront();
    await page.check("#consent");
    await page.click("#autoToggle");
    await page.getByText("Turn off", { exact: true }).waitFor();
    await problem.bringToFront();
    await route("/problems/two-sum/");
    const submit = async (id, action = "submit") =>
      problem.evaluate(
        async ([id, action]) => {
          await fetch("/problems/two-sum/" + action + "/", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              lang: "cpp",
              typed_code: "// demo " + id,
              unrelated: "discard me",
            }),
          });
          history.pushState(
            null,
            "",
            "/problems/two-sum/submissions/" + id + "/",
          );
        },
        [id, action],
      );
    const review = () =>
      page.waitForFunction(
        () =>
          chrome.extension
            .getViews({ type: "popup" })[0]
            ?.document.querySelector("#review")?.hidden === false,
      );
    async function saved(id, verdict) {
      for (let i = 0; i < 130; i++) {
        if (
          (await rows()).some(
            (r) =>
              r.submissionId === id &&
              r.status === "synced" &&
              r.verdict === verdict,
          )
        )
          return;
        await page.waitForTimeout(200);
      }
      throw Error("Missing sync " + JSON.stringify(await rows()));
    }
    await submit("6000", "interpret_solution");
    await page.waitForTimeout(350);
    assert.equal((await rows()).length, 1);
    await submit("6001");
    await review();
    assert.ok((await rows()).some((r) => r.code === "// demo 6001"));
    await page.evaluate(() =>
      chrome.extension
        .getViews({ type: "popup" })[0]
        .document.querySelector("#cancelAuto")
        .click(),
    );
    await page.waitForFunction(
      async () =>
        !Object.values(await chrome.storage.local.get(null)).some(
          (v) => v.status === "reviewing",
        ),
    );
    await close();
    assert.equal((await rows()).length, 1);
    if (part !== "rest") {
      await submit("6002");
      await review();
      await page.evaluate(() => {
        const w = chrome.extension.getViews({ type: "popup" })[0];
        const field = w.document.querySelector("#reflection");
        field.value = "my note";
        field.dispatchEvent(new w.Event("input", { bubbles: true }));
      });
      await close();
      await saved("6002", "Unverified");
      assert.equal(
        (await rows()).find((v) => v.submissionId === "6002").notes,
        "my note",
      );
    }
    assert.ok(
      !JSON.stringify(await sw.evaluate(() => calls)).includes("discard me"),
    );
    if (part === "timer") return console.log("Passed countdown auto-save.");
    await submit("6003");
    await review();
    await page.evaluate(() => {
      const d = chrome.extension.getViews({ type: "popup" })[0].document;
      d.querySelector("#outcome").value = "Accepted";
      d.querySelector("#saveAuto").click();
    });
    await saved("6003", "Accepted");
    await close();
    const outcome = (value) =>
      page.waitForFunction(
        (value) =>
          chrome.extension
            .getViews({ type: "popup" })[0]
            ?.document.querySelector("#outcome")?.value === value,
        value,
      );
    const click = (id) =>
      page.evaluate(
        (id) =>
          chrome.extension
            .getViews({ type: "popup" })[0]
            .document.querySelector(id)
            .click(),
        id,
      );
    const judged = (id) =>
      problem.evaluate(
        (id) => fetch("/submissions/detail/" + id + "/check/"),
        id,
      );
    await submit("6004");
    await review();
    await judged("6004");
    await outcome("Wrong answer");
    await click("#saveAuto");
    await saved("6004", "Wrong answer");
    await close();
    await submit("6005");
    await review();
    await page.evaluate(() => {
      const w = chrome.extension.getViews({ type: "popup" })[0];
      const field = w.document.querySelector("#outcome");
      field.value = "Time limit";
      field.dispatchEvent(new w.Event("input", { bubbles: true }));
    });
    await page.waitForFunction(async () =>
      Object.values(await chrome.storage.local.get(null)).some((r) => r.chosen),
    );
    await judged("6005");
    await page.waitForTimeout(400);
    await click("#saveAuto");
    await saved("6005", "Time limit");
    await close();
    await submit("6006");
    await review();
    const until = async () =>
      (await rows()).find((r) => r.submissionId === "6006").until;
    const first = await until();
    const note = (type) =>
      page.evaluate((type) => {
        const w = chrome.extension.getViews({ type: "popup" })[0];
        const field = w.document.querySelector("#reflection");
        field.dispatchEvent(new w.Event(type));
        return w.document.querySelector("#countdown").textContent;
      }, type);
    assert.equal(await note("focus"), "Paused");
    await page.waitForTimeout(2600);
    assert.ok((await until()) - first > 1500);
    assert.match(await note("blur"), /^\d+s$/);
    await page.evaluate(() => {
      const w = chrome.extension.getViews({ type: "popup" })[0];
      const field = w.document.querySelector("#outcome");
      for (const value of ["Accepted", "Unverified"]) {
        field.value = value;
        field.dispatchEvent(new w.Event("input", { bubbles: true }));
      }
    });
    await judged("6006");
    await page.waitForTimeout(400);
    await click("#saveAuto");
    await saved("6006", "Unverified");
    console.log("Passed detected verdict and user override.");
    assert.equal(
      await sw.evaluate(() => calls.filter((c) => c[1] === "PATCH").length),
      part === "rest" ? 5 : 6,
    );
    await close();
    console.log(
      "Passed auto-sync, Run exclusion, cancellation, notes, popup dismissal and repeat Submit.",
    );
    await page.bringToFront();
    await problem.route("https://takeuforward.org/**", (r) =>
      r.fulfill({ contentType: "text/html", body: "<title>Practice</title>" }),
    );
    await problem.route("https://backend-go.takeuforward.org/**", (r) =>
      r.fulfill({
        status: r.request().url().includes("fail") ? 500 : 200,
        headers: { "access-control-allow-origin": "*" },
        body: r.request().url().includes("check-submit")
          ? '{"status":"success","data":{"status":"Accepted","completed":true}}'
          : '{"accepted":true}',
      }),
    );
    await problem.goto(
      "https://takeuforward.org/practice/dsa/rotate-array?list=a2z",
    );
    const tuf = (mode = "submit", suffix = "") =>
      problem.evaluate(
        async ([mode, suffix]) => {
          await fetch(
            "https://backend-go.takeuforward.org/api/v2/judge/submit" + suffix,
            {
              method: "POST",
              body: JSON.stringify({
                usercode: "// hello TUF",
                language: "C++",
                slug: "rotate-array",
                mode,
                extra: "discard me",
              }),
            },
          );
        },
        [mode, suffix],
      );
    const tufRows = async () =>
      (await rows()).filter((r) => r.platform === "TUF");
    await problem.bringToFront();
    await tuf();
    await page.waitForTimeout(250);
    assert.equal((await tufRows()).length, 0);
    await page.bringToFront();
    await page.check("#tufConsent");
    await page.click("#tufToggle");
    await page.getByText("Disable TUF", { exact: true }).waitFor();
    await problem.bringToFront();
    await tuf("run");
    await tuf("submit", "?fail");
    await page.waitForTimeout(400);
    assert.equal((await tufRows()).length, 0);
    await tuf();
    await review();
    const [attempt] = await tufRows();
    assert.equal(attempt.language, "cpp");
    assert.equal(attempt.code, "// hello TUF");
    assert.equal(attempt.verdict, "Unverified");
    assert.match(attempt.path, /tuf\/rotate-array\//);
    assert.ok(!JSON.stringify(attempt).includes("discard me"));
    await problem.evaluate(
      () =>
        new Promise((resolve) => {
          const x = new XMLHttpRequest();
          x.open(
            "GET",
            "https://backend-go.takeuforward.org/api/v2/judge/check-submit?submission_id=t1&slug=rotate-array",
          );
          x.onload = resolve;
          x.send();
        }),
    );
    await outcome("Accepted");
    await page.evaluate(() =>
      chrome.extension
        .getViews({ type: "popup" })[0]
        .document.querySelector("#saveAuto")
        .click(),
    );
    for (let i = 0; i < 40 && (await tufRows())[0]?.status !== "synced"; i++)
      await page.waitForTimeout(100);
    assert.equal((await tufRows())[0].status, "synced");
    assert.equal((await tufRows())[0].verdict, "Accepted");
    await close();
    await tuf();
    await review();
    assert.equal((await tufRows()).length, 2);
    await close();
    await page.bringToFront();
    await page.click("#tufToggle");
    await page.getByText("Enable TUF", { exact: true }).waitFor();
    assert.equal((await tufRows()).length, 1);
    assert.ok(
      await page.evaluate(
        async () => !!(await chrome.storage.local.get("autoTarget")).autoTarget,
      ),
    );
    console.log(
      "Passed TUF opt-in, Run and HTTP failure exclusion, popup, sync, repeat submission and independent disable.",
    );
    await page.click("#lock");
    await page.waitForSelector("#lock", { state: "hidden" });
    console.log(
      "Passed restart, remembered session, submission URL, auto snapshot, deduplication, new attempt prompt.",
    );
  } finally {
    await ctx.close();
  }
  ({ ctx, page } = await start());
  try {
    assert.equal(await page.isVisible("#lock"), false);
    assert.equal(
      await page.evaluate(
        async () => !!(await chrome.storage.session.get("token")).token,
      ),
      false,
    );
    console.log("Passed forget and restart.");
  } finally {
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
