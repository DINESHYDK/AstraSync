import test from "node:test";
import assert from "node:assert/strict";
import {
  destination,
  problemLink,
  record,
  files,
  summary,
  weekly,
  sameTarget,
} from "../extension/core.mjs";
import { client } from "../extension/github.mjs";

const t = {
  repo: "Ada/practice",
  branch: "work/jan",
  folder: "Cpp/DSA/submissions",
  repoId: 12,
  private: true,
};
const data = {
  title: "Two Sum",
  url: "https://leetcode.com/problems/two-sum/submissions/123/?source=x",
  topic: "Arrays",
  notes: "Unicode ✓",
  assistance: "Assistance unknown",
  confidence: "Getting there",
  revision: true,
  code: "// sample",
  verdict: "Accepted",
  language: "cpp",
};
test("repository URL and branch", () => {
  assert.deepEqual(
    destination({ ...t, repo: "https://github.com/Ada/practice.git" }),
    { repo: t.repo, branch: t.branch, folder: t.folder },
  );
  for (const input of [
    { repo: "evil.test/o/r" },
    { repo: "a/.." },
    { branch: "../main" },
    { folder: ".github/workflows" },
    { folder: "x/../../y" },
  ])
    assert.throws(() => destination({ ...t, ...input }));
});
test("normalizes supported links and rejects unrelated pages", () => {
  assert.equal(
    problemLink(data.url).url,
    "https://leetcode.com/problems/two-sum/",
  );
  assert.equal(
    problemLink(
      "https://takeuforward.org/practice/dsa/rotate-array?token=ignore",
    ).url,
    "https://takeuforward.org/practice/dsa/rotate-array",
  );
  for (const url of [
    "https://leetcode.com.example.com/problems/h",
    "file:///bad",
    "https://leetcode.com/login",
    "https://a:b@takeuforward.org/test",
  ])
    assert.equal(problemLink(url), null);
});
test("atomic source and metadata, no repository credentials", async () => {
  const entry = await record(data, t);
  const [code, meta] = files(entry);
  assert.ok(code.content.startsWith("// Problem:  Two Sum (LeetCode)\n"));
  assert.ok(code.content.endsWith("\n\n" + data.code));
  assert.ok(code.path.startsWith("Cpp/DSA/submissions/leetcode/two-sum/"));
  assert.equal(JSON.parse(meta.content).notes, data.notes);
  assert.equal(JSON.parse(meta.content).target, undefined);
  await assert.rejects(record({ ...data, language: "../bad" }, t));
});
test("stable fingerprint scoped to attempt and destination", async () => {
  const a = await record(data, t);
  assert.equal((await record(data, t)).hash, a.hash);
  assert.notEqual(
    (await record({ ...data, notes: "changed" }, t)).hash,
    a.hash,
  );
  assert.notEqual((await record(data, { ...t, repo: "A/new" })).hash, a.hash);
  assert.ok(!sameTarget(t, { ...t, folder: "Different" }));
});
test("weekly counts distinct problems separately from saves", async () => {
  const entries = [
    await record(data, t),
    await record({ ...data, verdict: "Wrong answer" }, t),
  ];
  assert.deepEqual(summary(entries), { problems: 1, accepted: 1, review: 1 });
  assert.ok(weekly(entries).includes("Assistance unknown"));
});
function mock({ visibility = true, unchanged = false, conflict = false } = {}) {
  const calls = [];
  const send = async (url, opts) => {
    assert.ok(url.startsWith("https://api.github.com/repos/Ada/practice"));
    calls.push([url, opts.method, opts.body && JSON.parse(opts.body)]);
    if (opts.method === "PATCH" && conflict)
      return new Response("", { status: 422 });
    return Response.json(
      [
        null,
        { private: visibility, id: 12 },
        { object: { sha: "head" } },
        { tree: { sha: "base" } },
        { sha: unchanged ? "base" : "new" },
        { sha: "commit" },
        {},
      ][calls.length],
    );
  };
  return { calls, api: client(t, "mock", send) };
}
test("one commit with two files, never force pushes", async () => {
  const { calls, api } = mock();
  assert.equal(await api.sync(await record(data, t)), "commit");
  assert.ok(calls[1][0].endsWith("/git/ref/heads/work/jan"));
  assert.equal(calls[3][2].base_tree, "base");
  assert.equal(calls[3][2].tree.length, 2);
  assert.deepEqual(calls[4][2].parents, ["head"]);
  assert.deepEqual(calls[5][2], { sha: "commit", force: false });
});
test("private to public changes prevent writes", async () => {
  const { calls, api } = mock({ visibility: false });
  await assert.rejects(api.sync(await record(data, t)), /visibility/);
  assert.equal(calls.length, 2);
});
test("no extra commit after lost response", async () => {
  const { calls, api } = mock({ unchanged: true });
  await api.sync(await record(data, t));
  assert.equal(calls.length, 4);
});
test("branch conflict is surfaced for retry", async () => {
  const { api } = mock({ conflict: true });
  await assert.rejects(api.sync(await record(data, t)), /Branch moved/);
});

test("Committed code starts with a comment in its own language", async () => {
  const { annotated, stamp } = await import("../extension/core.mjs");
  const base = {
    title: "Two\nSum \\",
    platform: "LeetCode",
    url: "https://leetcode.com/problems/two-sum/",
    verdict: "Accepted",
    created: "2026-12-31T04:08:00.000Z",
    code: "\n  code();\n",
  };
  const cpp = annotated({ ...base, language: "cpp" });
  assert.ok(cpp.startsWith("// Problem:  Two Sum / (LeetCode)\n// Link: "));
  assert.ok(cpp.endsWith("\n\n" + base.code));
  assert.equal(cpp.split("\n").filter((l) => l.startsWith("// ")).length, 4);
  assert.ok(annotated({ ...base, language: "py" }).startsWith("# Problem"));
  assert.ok(annotated({ ...base, language: "sql" }).startsWith("-- Problem"));
  const php = annotated({ ...base, language: "php", code: "<?php\necho 1;" });
  assert.ok(php.startsWith("<?php\n// Problem"));
  assert.ok(php.endsWith("\n\necho 1;"));
  assert.match(
    stamp(base.created),
    /^\d+ (Dec|Jan) 202\d, \d+:\d\d [AP]M \(UTC[+-]\d\d:\d\d\)$/,
  );
});

test("Folder names are short and never shared by two attempts", async () => {
  const { uniquePath } = await import("../extension/core.mjs");
  const now = new Date(2026, 11, 31, 9, 3, 24);
  const first = await record(data, t, now);
  const second = await record({ ...data, code: "// again" }, t, now);
  assert.equal(
    first.path,
    "Cpp/DSA/submissions/leetcode/two-sum/2026-12-31-0903",
  );
  assert.equal(uniquePath(first, [first]), first.path);
  second.path = uniquePath(second, [first]);
  assert.equal(second.path, first.path + "-2");
  const third = await record({ ...data, code: "// more" }, t, now);
  assert.equal(uniquePath(third, [first, second]), first.path + "-3");
});
