import { test } from "node:test";
import assert from "node:assert/strict";
import {
  tufSubmit,
  sourceFromSubmit,
  matchResult,
  watchVerdict,
} from "../extension/capture.mjs";
const page = "https://leetcode.com/problems/two-sum/";
const raw = (value) => ({
  raw: [{ bytes: new TextEncoder().encode(value).buffer }],
});
const event = {
  method: "POST",
  type: "xmlhttprequest",
  tabId: 1,
  frameId: 0,
  initiator: "https://leetcode.com",
  url: page + "submit/",
  requestBody: raw(
    JSON.stringify({ typed_code: "// ✓", lang: "cpp", extra: "unused" }),
  ),
};
test("Keep only code, language and problem, never infer a verdict", () => {
  const data = sourceFromSubmit(event, page);
  assert.equal(data.code, "// ✓");
  assert.equal(data.language, "cpp");
  assert.equal(data.verdict, "Unverified");
  assert.ok(!JSON.stringify(data).includes("unused"));
});
test("Ignore run, unrelated tabs, subframes, malformed requests and contests", () => {
  for (const change of [
    { type: "image" },
    { method: "GET" },
    { url: page + "interpret_solution/" },
    { frameId: 1 },
    { initiator: "https://example.org" },
    { requestBody: raw("bad") },
    { requestBody: raw("{}") },
  ])
    assert.equal(sourceFromSubmit({ ...event, ...change }, page), undefined);
  for (const url of [
    "https://leetcode.com/contest/1/problems/two-sum/",
    page + "?contest=x",
    "https://leetcode.com/problems/another/",
  ])
    assert.equal(sourceFromSubmit(event, url), undefined);
});
test("A result must match the problem and be fresh", () => {
  const item = {
    data: sourceFromSubmit(event, page),
    previous: "87",
    expires: 90,
  };
  assert.equal(matchResult(item, page + "submissions/88/", 89), "88");
  for (const [url, now] of [
    [page + "submissions/88/", 91],
    [page + "submissions/87/", 80],
    [page.replace("two", "three") + "submissions/88/", 70],
    [page, 50],
  ])
    assert.equal(matchResult(item, url, now), null);
});

test("TUF accepts only matching practice submissions", () => {
  const origin = "https://takeuforward.org",
    url = origin + "/practice/dsa/two-sum?list=a2z";
  const body = {
    usercode: "// hi",
    language: "C++17",
    slug: "two-sum",
    mode: "submit",
  };
  const e = {
    ...event,
    initiator: origin,
    url: "https://backend-go.takeuforward.org/api/v2/judge/submit",
    requestBody: raw(JSON.stringify(body)),
  };
  assert.equal(tufSubmit(e, url).language, "cpp");
  assert.equal(tufSubmit(e, url).url, url.split("?")[0]);
  for (const path of [
    "/practice/dsa/other",
    "/contest/dsa/two-sum",
    "/practice-test/dsa/two-sum",
    "/practice/dsa/two-sum?contest=1",
    "/sheet",
  ])
    assert.equal(tufSubmit(e, origin + path), undefined);
  for (const patch of [
    { frameId: 2 },
    { initiator: "https://bad.example" },
    { url: e.url + "Extra" },
    { url: e.url.replace(".org", ".org.fake") },
    { requestBody: raw("{") },
    { method: "GET" },
    ...[{ mode: "run" }, { usercode: " " }, { slug: "other" }].map((x) => ({
      requestBody: raw(JSON.stringify({ ...body, ...x })),
    })),
  ])
    assert.equal(tufSubmit({ ...e, ...patch }, url), undefined);
});

function fakePage(href) {
  const replies = [];
  class XHR extends EventTarget {
    open(method, url) {
      this.url = url;
    }
    reply(body, status = 200) {
      this.status = status;
      this.responseText = JSON.stringify(body);
      this.dispatchEvent(new Event("load"));
    }
  }
  const native = async () => Response.json(replies.shift());
  globalThis.window = { fetch: native };
  globalThis.location = new URL(href);
  globalThis.XMLHttpRequest = XHR;
  return { native, open: XHR.prototype.open, replies, XHR };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const tufPage = "https://takeuforward.org/practice/dsa/two-sum";
const poll = (id, slug = "two-sum") =>
  "https://backend-go.takeuforward.org/api/v2/judge/check-submit?submission_id=" +
  id +
  "&slug=" +
  slug;
test("LeetCode verdict waits for the judge and keeps its submission ID", async () => {
  const p = fakePage(page);
  const result = watchVerdict("LeetCode", "two-sum", 500);
  p.replies.push({ state: "SUCCESS", status_code: 10 });
  await window.fetch("/submissions/detail/runcode_1/check/");
  p.replies.push({ state: "STARTED" });
  await window.fetch("/submissions/detail/88/check/");
  await settle();
  p.replies.push({ state: "SUCCESS", status_code: 11 });
  await window.fetch(new Request(page + "../../submissions/detail/88/check/"));
  assert.deepEqual(await result, { id: "88", verdict: "Wrong answer" });
  assert.equal(window.fetch, p.native);
  assert.equal(p.XHR.prototype.open, p.open);
});
test("TUF verdict ignores the envelope, other problems and earlier attempts", async () => {
  const p = fakePage(tufPage);
  const send = (url, body, status) => {
    const x = new p.XHR();
    x.open("GET", url);
    x.reply(body, status);
  };
  const first = watchVerdict("TUF", "two-sum", 500);
  send(poll("a"), { status: "success", data: { status: "Pending" } });
  const second = watchVerdict("TUF", "two-sum", 500);
  assert.equal(await first, null);
  send(poll("a"), { data: { status: "Accepted" } });
  send(poll("z", "other"), { data: { status: "Accepted" } });
  send(poll("b"), { data: { status: "Accepted" } }, 500);
  send(poll("b"), { status: "success", data: { completed: false } });
  send(poll("b"), {
    status: "success",
    data: { status: "TIME_LIMIT_EXCEEDED", completed: true },
  });
  assert.deepEqual(await second, { id: "b", verdict: "Time limit" });
});
test("Unclear TUF results stay undecided", async () => {
  for (const data of [
    { completed: true },
    { status: "mystery", completed: true },
    { status: "success", completed: true },
    { status: "Accepted", passed_test_cases: 4, total_test_cases: 9 },
  ]) {
    fakePage(tufPage);
    const result = watchVerdict("TUF", "two-sum", 500);
    const x = new XMLHttpRequest();
    x.open("GET", poll("c"));
    x.reply({ status: "success", data });
    assert.equal(await result, null);
  }
  const p = fakePage(tufPage);
  assert.equal(await watchVerdict("TUF", "two-sum", 10), null);
  assert.equal(window.fetch, p.native);
});
