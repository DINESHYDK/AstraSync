import { problemLink } from "./core.mjs";
import { submission } from "./prompts.mjs";
const extensions = {
  cpp: "cpp",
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
  const code = body?.typed_code;
  if (typeof code !== "string" || !code.trim() || code.length > 150000) return;
  return {
    url: link.url,
    title: link.title.replace(/\b\w/g, (c) => c.toUpperCase()),
    code,
    language: Object.hasOwn(extensions, body.lang)
      ? extensions[body.lang]
      : "txt",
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
    "font:600 14px/1.45 system-ui;color:#fff8e8;background:#103e39;border:1px solid #fbd687;border-radius:16px;padding:14px 20px;max-width:320px;box-shadow:0 4px 24px #0005";
  panel.textContent = "AstraSync · " + text;
  host.attachShadow({ mode: "closed" }).append(panel);
  document.documentElement.append(host);
  setTimeout(() => host.remove(), 6500);
}
