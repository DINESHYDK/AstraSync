import { destination, problemLink, record, sameTarget } from "./core.mjs";
import { client } from "./github.mjs";

import { remember, recover, forget } from "./device.mjs";
import { submission, sites } from "./prompts.mjs";
const { local, session } = chrome.storage;
const restored = (async () => {
  const { target, remembered } = await local.get(["target", "remembered"]);
  if (!target || !remembered || (await session.get("token")).token) return;
  try {
    const token = await recover(target);
    if (token) await session.set({ token });
    else await local.remove("remembered");
  } catch {
    await local.remove("remembered");
  }
})();
chrome.runtime.onStartup.addListener(() => restored.then(drain));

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
  session.remove(["draft:" + id, "selection:" + id, "armed:" + id]),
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
  await restored;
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
      if (err.status === 401 && (await session.get("token")).token === token) {
        await session.remove("token");
        await local.remove("remembered");
        await forget();
        await disarm();
      }
    }
    await local.set({ [key(row.id)]: row });
    if (row.error) return { error: row.error };
    count++;
  }
}
async function handle(m) {
  await restored;
  if (m.type === "ready") return { ready: true };
  if (m.type === "save" && m.tabId) await session.remove("armed:" + m.tabId);
  if (m.type === "arm") {
    const { target } = await local.get("target");
    const tab = await chrome.tabs.get(m.tabId);
    if (
      !sameTarget(m.target, target) ||
      !target ||
      !tab.active ||
      !(await chrome.permissions.contains(sites)) ||
      !(await local.get("prompts")).prompts
    )
      throw Error(
        "Enable LeetCode prompts in Settings and check your destination.",
      );
    const link = problemLink(tab.url);
    if (
      link?.platform !== "LeetCode" ||
      link.url !== problemLink(m.data.url)?.url ||
      submission(tab.url)
    )
      throw Error("Arm from the matching problem page before submitting.");
    if (!target.private && !m.publish)
      throw Error("Confirm public sharing first.");
    const data = { ...m.data, verdict: "Unverified" };
    await record(data, target);
    await session.set({
      ["armed:" + m.tabId]: { target, data, until: Date.now() + 600000 },
    });
    return "Snapshot armed for ten minutes.";
  }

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
    await disarm();
    await session.remove("token");
    await local.remove("remembered");
    await forget();
    if (m.data.remember) await remember(token, target);
    await local.set({ target, remembered: !!m.data.remember });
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
    await local.remove("remembered");
    await forget();
    await disarm();
    return "Sync paused. Saved token removed.";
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
  if (
    sender.id !== chrome.runtime.id ||
    !sender.url?.startsWith(chrome.runtime.getURL(""))
  )
    return;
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
async function disarm() {
  const keys = Object.keys(await session.get(null)).filter((k) =>
    k.startsWith("armed:"),
  );
  if (keys.length) await session.remove(keys);
}
chrome.permissions.onRemoved.addListener(async () => {
  if (!(await chrome.permissions.contains(sites))) {
    await local.remove("prompts");
    await disarm();
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.prompts && !changes.prompts.newValue)
    disarm();
});
// Browser navigation provides an ID, never a verdict or the submitted code.
async function onRoute(id, url) {
  if (
    !(await chrome.permissions.contains(sites)) ||
    !(await local.get("prompts")).prompts
  )
    return;
  const armKey = "armed:" + id;
  const armed = (await session.get(armKey))[armKey];
  if (
    armed &&
    (armed.until < Date.now() ||
      problemLink(url)?.url !== problemLink(armed.data.url)?.url)
  ) {
    await session.remove(armKey);
    return;
  }
  const match = submission(url);
  if (!match) return;
  const tab = await chrome.tabs.get(id);
  if (
    !tab.active ||
    tab.url !== url ||
    !(await chrome.windows.get(tab.windowId)).focused
  )
    return;
  const key = "seen:" + match.id;
  if ((await session.get(key))[key]) return;
  await session.set({ [key]: true });
  const prompt = { id: match.id };
  if (armed) {
    await session.remove(armKey);
    try {
      const result = await handle({
        type: "save",
        data: { ...armed.data, submissionId: match.id },
        target: armed.target,
      });
      prompt.saved = result.id;
      await session.remove("draft:" + id);
    } catch (e) {
      prompt.error = e.message;
    }
  }
  await session.set({ ["prompt:" + id]: prompt });
  await chrome.action.openPopup({ windowId: tab.windowId }).catch(() => {});
}
chrome.tabs.onUpdated.addListener((id, change) => {
  if (!change.url) return;
  chain = chain.then(() => onRoute(id, change.url)).catch(() => {});
});
