import { destination, problemLink, record, sameTarget } from "./core.mjs";
import { client } from "./github.mjs";

const { local, session } = chrome.storage;
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: "capture",
    title: "Save selected code in AstraSync",
    contexts: ["selection"],
    documentUrlPatterns: [
      "https://*.leetcode.com/problems/*",
      "https://*.takeuforward.org/*",
      "https://takeuforward.com/*",
    ],
  });
});
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const link = problemLink(info.pageUrl);
  if (info.menuItemId !== "capture" || !link || !info.selectionText) return;
  await session.set({
    ["selection:" + tab.id]: { url: link.url, code: info.selectionText },
  });
  // A manually opened popup can recover the selection if Chrome blocks opening it.
  await chrome.action.openPopup({ windowId: tab.windowId }).catch(() => {});
});
chrome.tabs.onRemoved.addListener((id) =>
  session.remove(["draft:" + id, "selection:" + id]),
);
const alarm = "pending";
async function schedule() {
  if (!(await chrome.alarms.get(alarm)))
    await chrome.alarms.create(alarm, { periodInMinutes: 5 });
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === alarm) drain();
});

const key = (id) => "attempt:" + id;
const all = async () =>
  Object.entries(await local.get(null))
    .filter(([k]) => k.startsWith("attempt:"))
    .map(([, v]) => v);
let running;
function drain() {
  if (!running)
    running = upload().finally(() => {
      running = null;
    });
  return running;
}
async function upload() {
  let count = 0;
  for (;;) {
    const { target } = await local.get("target");
    const { token } = await session.get("token");
    if (!token || !target)
      return { error: "Reconnect in Settings to resume uploads." };
    const row = (await all())
      .filter((r) => r.status === "queued" && sameTarget(target, r.target))
      .sort((a, b) => a.created.localeCompare(b.created))[0];
    if (!row)
      return {
        message: count
          ? "Synced " + count + " attempt(s) to " + target.repo + "."
          : "No pending uploads for this destination. Check the repository, branch and folder.",
      };
    try {
      row.commit = await client(target, token).sync(row);
      row.status = "synced";
      delete row.error;
      delete row.code;
    } catch (err) {
      row.error = err.message;
    }
    await local.set({ [key(row.id)]: row });
    if (row.error) return { error: row.error };
    count++;
  }
}
async function handle(m) {
  if (m.type === "connect") {
    const target = destination(m.data);
    const token = m.data.token.trim();
    const { private: privateRepo, repoId } = await client(
      target,
      token,
    ).verify();
    if (!privateRepo && !m.data.publicOK)
      throw Error(
        "This repository is public. Confirm public sharing below or choose a private one.",
      );
    await client(target, token).checkWrite();
    target.private = privateRepo;
    target.repoId = repoId;
    await session.remove("token");
    await local.set({ target });
    await session.set({ token });
    drain();
    return (
      "Contents write access verified for " +
      target.repo +
      ". Branch rules still apply."
    );
  }
  if (m.type === "lock") {
    await session.remove("token");
    return "Sync paused. Reconnect to resume.";
  }
  if (m.type === "save") {
    const { target } = await local.get("target");
    if (!sameTarget(target, m.target))
      throw Error("Check your destination in Settings before saving.");
    const row = await record(m.data, target);
    if (
      (await all()).some(
        (r) =>
          r.hash === row.hash && Date.now() - Date.parse(r.created) < 60000,
      )
    )
      throw Error("Already recorded in the last minute. See Journal.");
    await local.set({ [key(row.id)]: row });
    drain();
    return {
      message: "Saved locally. Check Journal for sync status.",
      id: row.id,
    };
  }
  if (m.type === "retry") {
    const result = await drain();
    if (result.error) throw Error(result.error);
    return result.message;
  }
  if (m.type === "remove") {
    if (running) throw Error("Wait until the upload finishes.");
    await local.remove(key(m.id));
    return "Removed locally. GitHub history is unchanged.";
  }
  throw Error("Unknown action.");
}
// Serialize writes from multiple capture tabs.
let chain = Promise.resolve();
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  chain = chain
    .then(() => handle(m))
    .then(
      (message) => reply(typeof message === "string" ? { message } : message),
      (e) => reply({ error: e.message }),
    );
  return true;
});

async function badge() {
  const pending = (await all()).filter((r) => r.status === "queued");
  const { token } = await session.get("token");
  const error = pending.some((r) => r.error);
  const text = error ? "!" : pending.length ? String(pending.length) : "";
  await chrome.action.setBadgeBackgroundColor({
    color: error ? "#AC371D" : "#145746",
  });
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({
    title: pending.length
      ? "AstraSync · " +
        pending.length +
        " queued" +
        (!token ? " · paused" : error ? " · check Journal" : "")
      : "Save practice in AstraSync",
  });
}
chrome.storage.onChanged.addListener((changes) => {
  if (
    Object.keys(changes).some((k) => k.startsWith("attempt:") || k === "token")
  )
    badge();
});
badge();
