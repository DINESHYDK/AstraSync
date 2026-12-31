import { test } from "node:test";
import assert from "node:assert/strict";
import { sourceFromSubmit, matchResult } from "../extension/capture.mjs";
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
