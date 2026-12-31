import { problemLink } from "./core.mjs";
import { submission } from "./prompts.mjs";
const extensions = {
  cpp: "cpp",
  "c#": "cs",
  js: "js",
  py: "py",
  sql: "sql",
  go: "go",
  c: "c",
  csharp: "cs",
  python: "py",
  python3: "py",
  java: "java",
  javascript: "js",
  typescript: "ts",
  golang: "go",
  rust: "rs",
  kotlin: "kt",
  swift: "swift",
  mysql: "sql",
  postgresql: "sql",
  ruby: "rb",
  php: "php",
  dart: "dart",
};
export function sourceFromSubmit(event, page) {
  if (
    event.method !== "POST" ||
    event.tabId < 0 ||
    event.frameId !== 0 ||
    event.type !== "xmlhttprequest"
  )
    return;
  const match = event.url.match(
    /^https:\/\/(?:www\.)?leetcode\.com\/problems\/([\w-]+)\/submit\/?(?:\?.*)?$/i,
  );
  if (
    !match ||
    event.initiator !== new URL(event.url).origin ||
    !page?.startsWith(event.initiator + "/problems/")
  )
    return;
  const link = problemLink(page);
  if (
    !link ||
    link.url !== problemLink(event.url)?.url ||
    /[?&]contest/i.test(page)
  )
    return;
  const body = decode(event);
  return attempt(link, body?.typed_code, body?.lang);
}
export const tufSites = { origins: ["https://*.takeuforward.org/*"] };
export function tufSubmit(event, page) {
  const link = problemLink(page);
  if (
    link?.platform !== "TUF" ||
    event.method !== "POST" ||
    event.frameId !== 0 ||
    event.tabId < 0 ||
    event.type !== "xmlhttprequest"
  )
    return;
  const source = new URL(page);
  const endpoint = new URL(event.url);
  const match = source.pathname.match(/^\/practice\/[\w-]+\/([\w-]+)\/?$/);
  if (
    !match ||
    source.origin !== event.initiator ||
    !/(^|\.)takeuforward\.org$/.test(source.hostname) ||
    /[?&](contest|assessment|exam|test)/i.test(page) ||
    !/^https:\/\/(?:[\w-]+\.)*takeuforward\.org$/.test(endpoint.origin) ||
    !/\/judge\/submit\/?$/.test(endpoint.pathname)
  )
    return;
  const body = decode(event);
  const item = body?.data?.usercode ? body.data : body;
  if (
    !item ||
    [body, item].some(
      (x) =>
        (x.slug != null && x.slug !== match[1]) ||
        /run|test|debug|compile|contest|exam|assessment/i.test(String(x.mode)),
    )
  )
    return;
  const lang = String(item.language ?? "")
    .trim()
    .toLowerCase();
  return attempt(
    link,
    item.usercode,
    /^(c\+\+|cpp)\s*\d*$/.test(lang) ? "cpp" : lang,
  );
}
function decode(event) {
  const chunks = event.requestBody?.raw;
  if (
    !chunks?.length ||
    chunks.some((c) => !c.bytes) ||
    chunks.reduce((n, c) => n + c.bytes.byteLength, 0) > 1000000
  )
    return;
  let body;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    body = JSON.parse(
      chunks.map((c) => decoder.decode(c.bytes, { stream: true })).join("") +
        decoder.decode(),
    );
  } catch {
    return;
  }
  return body;
}
function attempt(link, code, lang) {
  if (typeof code !== "string" || !code.trim() || code.length > 150000) return;
  return {
    url: link.url,
    title: link.title.replace(/\b\w/g, (c) => c.toUpperCase()),
    code,
    language: Object.hasOwn(extensions, lang) ? extensions[lang] : "txt",
    topic: "",
    notes: "",
    confidence: "Confidence unknown",
    assistance: "Assistance unknown",
    verdict: "Unverified",
  };
}
export function matchResult(item, url, now = Date.now()) {
  const result = submission(url);
  if (
    !item ||
    !result ||
    item.previous === result.id ||
    item.expires <= now ||
    problemLink(url)?.url !== item.data.url
  )
    return null;
  return result.id;
}

// Runs in the page and must stay self-contained. It reads only the judge's reply
// to the page's own result check, then removes itself. Resolves null when unsure.
export function watchVerdict(platform, slug, timeout) {
  const store = (window[Symbol.for("astrasync.verdict")] ??= {
    seen: new Set(),
  });
  store.stop?.();
  return new Promise((resolve) => {
    const proto = XMLHttpRequest.prototype;
    const nativeFetch = window.fetch,
      nativeOpen = proto.open;
    let mine,
      done = false;
    function finish(result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (mine) store.seen.add(mine);
      if (window.fetch === fetchHook) window.fetch = nativeFetch;
      if (proto.open === openHook) proto.open = nativeOpen;
      if (store.stop === stop) delete store.stop;
      resolve(result);
    }
    const stop = () => finish(null);
    // The submission ID of a result check, or undefined for any other request.
    function check(raw) {
      if (done) return;
      let url;
      try {
        url = new URL(String(raw?.url ?? raw), location.href);
      } catch {
        return;
      }
      let id;
      if (platform === "LeetCode") {
        if (url.origin !== location.origin) return;
        id = url.pathname.match(
          /^\/submissions\/detail\/(\d+)\/(?:v2\/)?check\/?$/,
        )?.[1];
      } else {
        if (
          !/^https:\/\/(?:[\w-]+\.)*takeuforward\.org$/.test(url.origin) ||
          !/\/judge\/check-submit(?:\/[\w-]+)?\/?$/.test(url.pathname)
        )
          return;
        const asked = url.searchParams.get("slug");
        if (asked && asked !== slug) return;
        id =
          url.searchParams.get("submission_id") ||
          url.searchParams.get("submissionId") ||
          url.pathname.match(/check-submit\/([\w-]+)/)?.[1];
      }
      if (!id || store.seen.has(id)) return;
      mine ??= id;
      return id === mine ? id : undefined;
    }
    function read(id, body) {
      if (done || !body || typeof body !== "object") return;
      if (platform === "LeetCode") {
        if (body.state !== "SUCCESS") return;
        const verdict = {
          10: "Accepted",
          11: "Wrong answer",
          12: "Memory limit",
          14: "Time limit",
          15: "Runtime error",
          20: "Compile error",
        }[body.status_code];
        return finish(verdict ? { id, verdict } : null);
      }
      // An outer status only describes the HTTP envelope, so read the inner result.
      let item = body;
      for (
        let i = 0;
        i < 3 && item.data && typeof item.data === "object";
        i++
      )
        item = item.data;
      const text = [
        item.verdict,
        item.submission_status,
        item.status_text,
        item.status,
      ].find((v) => typeof v === "string" && v.trim());
      const label = (text || "").toLowerCase().replace(/[\s_-]+/g, " ").trim();
      const passed = item.passed_test_cases ?? item.passedTestCases,
        total = item.total_test_cases ?? item.totalTestCases;
      const verdict = [
        [/^accepted$/, "Accepted"],
        [/^wrong answer\b/, "Wrong answer"],
        [/^(time limit|tle$)/, "Time limit"],
        [/^(memory limit|mle$)/, "Memory limit"],
        [/^(compile|compilation) error\b/, "Compile error"],
        [/^runtime error\b/, "Runtime error"],
      ].find(([pattern]) => pattern.test(label))?.[1];
      if (verdict === "Accepted" && total > 0 && !(passed >= total))
        return finish(null);
      if (verdict) finish({ id, verdict });
      else if (item.completed === true) finish(null);
    }
    function fetchHook(...args) {
      const reply = nativeFetch.apply(this, args);
      const id = check(args[0]);
      if (id)
        reply
          .then((r) => (r.ok ? r.clone().json() : null))
          .then((body) => read(id, body))
          .catch(() => {});
      return reply;
    }
    function openHook(method, url, ...rest) {
      const id = check(url);
      if (id)
        this.addEventListener(
          "load",
          () => {
            try {
              if (this.status >= 200 && this.status < 300)
                read(
                  id,
                  this.responseType === "json"
                    ? this.response
                    : JSON.parse(this.responseText),
                );
            } catch {}
          },
          { once: true },
        );
      return nativeOpen.call(this, method, url, ...rest);
    }
    const timer = setTimeout(stop, timeout);
    store.stop = stop;
    window.fetch = fetchHook;
    proto.open = openHook;
  });
}

// A local notice in an isolated world. No page content is read.
export function toast(text) {
  const slot = "astra-sync-feedback";
  document.getElementById(slot)?.remove();
  const host = document.createElement("div");
  host.id = slot;
  host.style.cssText =
    "position:fixed;z-index:2147483647;right:18px;bottom:34px;pointer-events:none";
  const panel = document.createElement("div");
  panel.style.cssText =
    "font:500 13px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;" +
    "color:#f4f4f6;background:#121215;border:1px solid #2c2c35;border-radius:12px;" +
    "padding:11px 16px;max-width:320px;box-shadow:0 12px 32px rgba(0,0,0,.35)";
  panel.textContent = "AstraSync · " + text;
  host.attachShadow({ mode: "closed" }).append(panel);
  document.documentElement.append(host);
  setTimeout(() => host.remove(), 6500);
}
