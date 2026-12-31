import { files } from "./core.mjs";

export function client(target, token, send = fetch) {
  if (!token) throw Error("Unlock GitHub with a token in Settings.");
  const base = "https://api.github.com/repos/" + target.repo;
  const ref =
    "heads/" + target.branch.split("/").map(encodeURIComponent).join("/");
  async function api(route, method = "GET", data) {
    const res = await send(base + route, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: data && JSON.stringify(data),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const detail =
        typeof body?.message === "string"
          ? body.message.replaceAll(token, "[redacted]").slice(0, 350)
          : "";
      const stage =
        route === "/git/blobs"
          ? "Verify write access"
          : route.startsWith("/git/refs/")
            ? "Update branch"
            : route === "/git/trees"
              ? "Write files"
              : route === "/git/commits"
                ? "Create commit"
                : route.startsWith("/git/commits/")
                  ? "Read commit"
                  : route.startsWith("/git/ref/")
                    ? "Read branch"
                    : "Read repository";
      const limited =
        res.status === 429 ||
        (res.status === 403 &&
          (res.headers.get("x-ratelimit-remaining") === "0" ||
            res.headers.has("retry-after") ||
            /rate limit/i.test(detail)));
      const messages = {
        401: "Token invalid or expired.",
        403:
          "Select " +
          target.repo +
          " in the token settings and grant Contents → Read and write. Reconnect in Settings.",
        404: "Check repository, branch and token access.",
        409: "Branch conflict or empty repository. Initialise it with a README.",
        422: "Branch moved or write rejected. Check branch rules and retry.",
        429: "GitHub rate limit. Retry later.",
      };
      const hint = limited
        ? messages[429]
        : /protected branch|rule violations|GH006|GH013/i.test(detail)
          ? "Choose a branch that allows direct pushes."
          : messages[res.status];
      const failure = Error(
        [stage + " · GitHub " + res.status, detail, hint]
          .filter(Boolean)
          .join(" — "),
      );
      failure.status = res.status;
      throw failure;
    }
    return res.json();
  }
  async function verify() {
    const repo = await api("");
    if (repo.archived || repo.permissions?.push === false)
      throw Error("Choose a writable repository.");
    const head = await api("/git/ref/" + ref);
    if (!head.object?.sha) throw Error("Branch unavailable.");
    return {
      private: repo.private === true,
      sha: head.object.sha,
      repoId: repo.id,
    };
  }
  async function sync(entry) {
    const info = await verify();
    if (
      info.repoId !== entry.target.repoId ||
      info.private !== entry.target.private
    )
      throw Error(
        "Repository identity or visibility changed. Check settings before sharing.",
      );
    const parent = await api("/git/commits/" + info.sha);
    const tree = await api("/git/trees", "POST", {
      base_tree: parent.tree.sha,
      tree: files(entry),
    });
    // A retry after a lost success response creates no extra commit.
    if (tree.sha === parent.tree.sha) return info.sha;
    const commit = await api("/git/commits", "POST", {
      message: entry.platform + " · " + entry.verdict + " · " + entry.title,
      tree: tree.sha,
      parents: [info.sha],
    });
    await api("/git/refs/" + ref, "PATCH", { sha: commit.sha, force: false });
    return commit.sha;
  }
  async function checkWrite() {
    // A constant, unreferenced blob exercises Contents write permission without changing a ref.
    const blob = await api("/git/blobs", "POST", {
      content: "AstraSync permission check",
      encoding: "utf-8",
    });
    if (!blob.sha) throw Error("GitHub did not confirm write access.");
  }
  return { verify, sync, checkWrite };
}
