export const languages = [
  "cpp",
  "py",
  "java",
  "js",
  "ts",
  "c",
  "cs",
  "go",
  "rs",
  "kt",
  "swift",
  "sql",
  "rb",
  "php",
  "dart",
  "txt",
];
export const clean = (s) => s.trim().replace(/\s+/g, " ");
export function destination({ repo, branch, folder }) {
  const m = repo
    .trim()
    .replace(/\/$/, "")
    .replace(/\.git$/i, "")
    .match(/^(?:https:\/\/github\.com\/)?([\w-]+)\/([\w.-]+)$/i);
  if (!m || /^\.+$/.test(m[2]))
    throw Error("Use owner/repository or its GitHub HTTPS URL.");
  branch = branch.trim();
  folder = folder.trim().replace(/^\/+|\/+$/g, "");
  if (
    !branch ||
    /[\s~^:?*\[\\\x00-\x1f\x7f]|\.\.|@\{|^[-/]|\.$/.test(branch) ||
    branch
      .split("/")
      .some((s) => !s || s.startsWith(".") || s.endsWith(".lock"))
  )
    throw Error("Enter an existing branch name, such as main.");
  if (
    !folder ||
    folder.length > 160 ||
    folder
      .split("/")
      .some(
        (s) => !/^[\p{L}\p{N}_-][\p{L}\p{N}_ .-]*$/u.test(s) || /[ .]$/.test(s),
      )
  )
    throw Error(
      "Use a folder like DSA/submissions without hidden or relative paths.",
    );
  return { repo: m[1] + "/" + m[2], branch, folder };
}
export const sameTarget = (a, b) =>
  a &&
  b &&
  ["repo", "branch", "folder", "private", "repoId"].every((k) => a[k] === b[k]);
export function problemLink(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port)
    return null;
  const host = u.hostname.replace(/^www\./, "");
  const lc =
    host === "leetcode.com" && u.pathname.match(/^\/problems\/([\w-]+)/);
  const tuf =
    ["takeuforward.org", "takeuforward.com", "plus.takeuforward.org"].includes(
      host,
    ) && u.pathname.length > 1;
  if (!lc && !tuf) return null;
  const path = lc ? "/problems/" + lc[1] + "/" : u.pathname;
  const slug = path.split("/").filter(Boolean).at(-1);
  return {
    platform: lc ? "LeetCode" : "TUF",
    url: u.origin + path,
    title: slug.replace(/[-_]+/g, " "),
  };
}
export async function record(data, target, now = new Date()) {
  const link = problemLink(data.url);
  if (!link || !clean(data.title))
    throw Error(
      "Add a problem name and a LeetCode or TakeUForward HTTPS link.",
    );
  if (!languages.includes(data.language) || !data.code.trim())
    throw Error("Choose a language and paste your code.");
  if (data.code.length > 150000)
    throw Error("Keep the solution under 150,000 characters.");
  const entry = {
    platform: link.platform,
    url: link.url,
    title: clean(data.title),
    language: data.language,
    ...(data.submissionId ? { submissionId: data.submissionId } : {}),
    verdict: data.verdict,
    assistance: data.assistance,
    confidence: data.confidence,
    topic: clean(data.topic),
    notes: data.notes.trim(),
    revision: !!data.revision,
    code: data.code,
  };
  const bytes = new TextEncoder().encode(JSON.stringify([target, entry]));
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  const created = now.toISOString();
  const slug =
    entry.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 54)
      .replace(/^-|-$/g, "") || "practice";
  const path = [
    target.folder,
    entry.platform.toLowerCase(),
    slug,
    created.replace(/[:.]/g, "-") + "-" + hash.slice(0, 12),
  ].join("/");
  return {
    ...entry,
    created,
    hash,
    path,
    target,
    id: crypto.randomUUID(),
    status: "queued",
  };
}
export function files(entry) {
  const {
    platform,
    url,
    title,
    language,
    verdict,
    assistance,
    confidence,
    topic,
    notes,
    revision,
    created,
    hash,
    code,
    path,
  } = entry;
  const metadata = {
    ...(entry.submissionId ? { submissionId: entry.submissionId } : {}),
    platform,
    url,
    title,
    language,
    verdict,
    assistance,
    confidence,
    topic,
    notes,
    revision,
    created,
    hash,
  };
  return [
    ["solution." + language, code],
    ["attempt.json", JSON.stringify(metadata, null, 2) + "\n"],
  ].map(([name, content]) => ({
    path: path + "/" + name,
    mode: "100644",
    type: "blob",
    content,
  }));
}
export function summary(rows) {
  const problems = new Set(rows.map((r) => r.url));
  const solved = new Set(
    rows.filter((r) => r.verdict === "Accepted").map((r) => r.url),
  );
  return {
    problems: problems.size,
    accepted: solved.size,
    review: new Set(rows.filter((r) => r.revision).map((r) => r.url)).size,
  };
}
export function weekly(rows) {
  const s = summary(rows);
  return [
    "# AstraSync practice review",
    "Exported " + new Date().toISOString() + " · previous seven days",
    rows.length +
      " saves · " +
      s.problems +
      " distinct links · " +
      s.accepted +
      " accepted · " +
      s.review +
      " bookmarked",
    "Results are self-reported or detected from the judge. Missing attempts and unknown assistance cannot be inferred.",
    ...rows.map((r) =>
      [
        "## " + r.title,
        r.created + " · " + r.platform + " · " + r.verdict + " · " + r.status,
        r.url,
        [
          r.topic,
          r.assistance,
          r.confidence,
          r.revision ? "Review requested" : "",
        ]
          .filter(Boolean)
          .join(" · "),
        r.notes || "No notes",
        r.target.repo + " / " + r.target.branch + " / " + r.path,
      ].join("\n\n"),
    ),
  ].join("\n\n");
}
