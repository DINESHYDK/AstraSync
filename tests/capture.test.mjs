import { test } from "node:test";
import assert from "node:assert/strict";
import {
  tufSubmit,
  sourceFromSubmit,
  matchResult,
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
