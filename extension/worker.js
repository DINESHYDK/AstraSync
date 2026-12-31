import {
  destination,
  problemLink,
  record,
  sameTarget,
  uniquePath,
} from "./core.mjs";
import {
  tufSubmit,
  tufSites,
  sourceFromSubmit,
  matchResult,
  toast,
  watchVerdict,
} from "./capture.mjs";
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

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install" && !(await local.get("target")).target)
    await chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
  const { reopenSettingsAt } = await local.get("reopenSettingsAt");
  if (reopenSettingsAt) {
    await local.remove("reopenSettingsAt");
    if (Date.now() - reopenSettingsAt < 60000)
      await chrome.tabs.create({
        url: chrome.runtime.getURL("index.html#settings"),
      });
  }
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
  if (m.type === "automatic" || m.type === "tufAutomatic") {
    const tuf = m.type === "tufAutomatic";
    if (!m.enabled) {
      await stopAuto(tuf);
      return "Auto-sync disabled. Existing queued saves are unchanged.";
    }
    const { target } = await local.get("target");
    if (
      !sameTarget(m.target, target) ||
      !(await chrome.permissions.contains(tuf ? tufSites : sites)) ||
      !(await session.get("token")).token
    )
      throw Error("Check your site permission and connected destination.");
    if (tuf) {
      await local.set({ tufTarget: target });
      return "TUF auto-sync on for " + target.repo;
    }
    await disarm();
    await local.remove("prompts");
    await local.set({ autoTarget: target });
    return "Auto-sync on for " + target.repo;
  }
  if (m.type === "reflect") {
    const k = key(m.id),
      row = (await local.get(k))[k];
    if (row?.status === "reviewing")
      await local.set({
        [k]: {
          ...row,
          notes: m.data.notes,
          verdict: m.data.verdict || row.verdict,
          chosen: !!row.chosen || !!m.data.verdict,
          revision: m.data.revision,
        },
      });
    return "Updated";
  }
  if (m.type === "hold") {
    const k = key(m.id),
      row = (await local.get(k))[k];
    if (row?.status === "reviewing") {
      const left = Math.min(20000, Math.max(2000, Number(m.remaining) || 0));
      await local.set({ [k]: { ...row, until: Date.now() + left } });
    }
    return "Held";
  }
  if (m.type === "finishAuto") return finalize(m.id, m.action, m.data);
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
    if (!sameTarget(target, (await local.get("tufTarget")).tufTarget))
      await stopAuto(true);
    if (!sameTarget(target, (await local.get("autoTarget")).autoTarget))
      await stopAuto();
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
    await stopAuto(true);
    await stopAuto();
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
    row.path = uniquePath(row, await all());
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
  const pending = (await all()).filter(
    (r) => r.status === "queued" || r.status === "reviewing",
  );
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
chrome.permissions.onRemoved.addListener(() =>
  serialize(async () => {
    if (!(await chrome.permissions.contains(tufSites))) await stopAuto(true);
    if (!(await chrome.permissions.contains(sites))) {
      await stopAuto();
      await local.remove("prompts");
      await disarm();
    }
  }),
);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.prompts && !changes.prompts.newValue)
    disarm();
});
// Browser navigation provides an ID, never a verdict or the submitted code.
async function onRoute(id, url) {
  if ((await local.get("autoTarget")).autoTarget) {
    const k = "capture:" + id,
      item = (await session.get(k))[k];
    if (item && problemLink(url)?.url !== item.data.url)
      await session.remove(k);
    else if (item && matchResult(item, url)) {
      item.url = url;
      await session.set({ [k]: item });
      await pair(id, item);
    }
    return;
  }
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
  if (!change.url || !change.url.match(/^https:\/\/(?:www\.)?leetcode\.com\//))
    return;
  chain = chain.then(() => onRoute(id, change.url)).catch(() => {});
});

// Only practice Submit requests, never headers, cookies or Run.
const filter = {
  urls: [
    "https://leetcode.com/problems/*/submit/*",
    "https://www.leetcode.com/problems/*/submit/*",
    "https://leetcode.com/problems/*/submit",
    "https://www.leetcode.com/problems/*/submit",
  ],
  types: ["xmlhttprequest"],
};
function serialize(job) {
  chain = chain
    .then(job)
    .catch((e) => console.warn("AstraSync capture:", e.message));
}
async function stopAuto(tuf = false) {
  await local.remove(tuf ? "tufTarget" : "autoTarget");
  const captures = Object.keys(await session.get(null)).filter((k) =>
    tuf ? k.startsWith("tuf:") : k.startsWith("capture:"),
  );
  if (captures.length) await session.remove(captures);
  const pending = (await all()).filter(
    (r) =>
      r.status === "reviewing" && r.platform === (tuf ? "TUF" : "LeetCode"),
  );
  if (pending.length) await local.remove(pending.map((r) => key(r.id)));
}
async function startCapture(e) {
  await restored;
  const { target, autoTarget } = await local.get(["target", "autoTarget"]);
  if (!sameTarget(target, autoTarget) || !(await session.get("token")).token)
    return;
  const tab = await chrome.tabs.get(e.tabId);
  if (tab.incognito || !tab.active) return;
  const data = sourceFromSubmit(e, tab.url);
  if (!data) {
    if (
      tab.url?.startsWith(e.initiator + "/problems/") &&
      e.url.includes("/submit/")
    ) {
      await session.remove("capture:" + tab.id);
      chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          func: toast,
          args: ["Could not capture this attempt. Save it from the AstraSync icon."],
        })
        .catch(() => {});
    }
    return;
  }
  const slot = "capture:" + tab.id;
  await session.set({
    [slot]: {
      data,
      target,
      request: e.requestId,
      previous: submission(tab.url)?.id,
      expires: Date.now() + 90000,
    },
  });
  await chrome.alarms.create(slot, { when: Date.now() + 91000 });
  listen(tab.id, slot, e.requestId, data);
}
// Not awaited, so the page can report a verdict while other work continues.
function listen(tabId, slot, request, data) {
  const { platform, url } = problemLink(data.url);
  chrome.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      func: watchVerdict,
      args: [platform, url.split("/").filter(Boolean).at(-1), 60000],
    })
    .then(([frame]) => {
      const result = frame?.result;
      if (result?.verdict)
        serialize(() => applyVerdict(slot, request, result));
    })
    .catch(() => {});
}
async function applyVerdict(slot, request, result) {
  const item = (await session.get(slot))[slot];
  if (item?.request === request) {
    item.result = result;
    return session.set({ [slot]: item });
  }
  const row = (await all()).find(
    (r) => r.status === "reviewing" && r.capture === request,
  );
  // A result the user picked wins over the detected one.
  if (
    !row ||
    row.chosen ||
    (row.submissionId && row.submissionId !== result.id)
  )
    return;
  await local.set({
    [key(row.id)]: { ...row, verdict: result.verdict, detected: true },
  });
}
chrome.webRequest.onBeforeRequest.addListener(
  (e) => {
    if (e.method === "POST") serialize(() => startCapture(e));
  },
  filter,
  ["requestBody"],
);
function complete(e) {
  if (e.method !== "POST") return;
  serialize(async () => {
    const slot = "capture:" + e.tabId;
    const item = (await session.get(slot))[slot];
    if (!item || item.request !== e.requestId) return;
    if (e.error || e.statusCode < 200 || e.statusCode >= 300)
      return session.remove(slot);
    item.ok = true;
    await session.set({ [slot]: item });
    await pair(e.tabId, item);
  });
}
chrome.webRequest.onCompleted.addListener(complete, filter);
chrome.webRequest.onErrorOccurred.addListener(complete, filter);
async function pair(tabId, item) {
  if (!item.ok) return;
  const submissionId = matchResult(item, item.url);
  if (!submissionId) return;
  await session.remove("capture:" + tabId);
  const { target, autoTarget } = await local.get(["target", "autoTarget"]);
  if (!sameTarget(target, item.target) || !sameTarget(target, autoTarget))
    return;
  if (
    (await all()).some(
      (r) => r.submissionId === submissionId && sameTarget(target, r.target),
    )
  )
    return;
  const row = await record({ ...item.data, submissionId }, target);
  await beginReview(tabId, row, item);
}
async function beginReview(tabId, row, item) {
  row.capture = item.request;
  if (
    item.result &&
    (!row.submissionId || row.submissionId === item.result.id)
  ) {
    row.verdict = item.result.verdict;
    row.detected = true;
  }
  if (row.platform === "TUF")
    await session.set({ ["tuf:review:" + tabId]: row.id });
  row.status = "reviewing";
  row.until = Date.now() + 20000;
  await local.set({ [key(row.id)]: row });
  await countdown(row);
  const tab = await chrome.tabs.get(tabId);
  if (
    !tab.active ||
    (row.platform === "TUF"
      ? problemLink(tab.url)?.url !== row.url
      : submission(tab.url)?.id !== row.submissionId)
  )
    return;
  chrome.scripting
    .executeScript({
      target: { tabId },
      func: toast,
      args: [
        "Code captured. Auto-save in 20 seconds. Open AstraSync to add notes or cancel.",
      ],
    })
    .catch(() => {});
  chrome.action.openPopup({ windowId: tab.windowId }).catch(() => {});
}
const timers = new Map();
// The alarm is a fallback in case the browser stops this worker early.
async function countdown({ id, until }) {
  clearTimeout(timers.get(id));
  timers.set(
    id,
    setTimeout(
      () => {
        timers.delete(id);
        serialize(() => finalize(id, "timer"));
      },
      until - Date.now() + 100,
    ),
  );
  await chrome.alarms.create("finish:" + id, { when: until });
}
async function finalize(id, action, fields = {}) {
  const slot = key(id);
  const {
    [slot]: row,
    target,
    autoTarget,
    tufTarget,
  } = await local.get([slot, "target", "autoTarget", "tufTarget"]);
  if (row?.status !== "reviewing") {
    if (action === "timer") return;
    throw Error("The countdown ended. Check Journal for the saved attempt.");
  }
  if (
    action === "cancel" ||
    !sameTarget(row.target, target) ||
    !sameTarget(target, row.platform === "TUF" ? tufTarget : autoTarget)
  ) {
    await local.remove(slot);
    return "Cancelled";
  }
  if (action === "timer" && row.until > Date.now()) {
    await countdown(row);
    return;
  }
  const updated = await record(
    {
      ...row,
      notes: fields.notes ?? row.notes,
      verdict: fields.verdict || row.verdict,
      revision: fields.revision ?? row.revision,
    },
    target,
    new Date(row.created),
  );
  updated.id = id;
  updated.path = uniquePath(updated, await all());
  await local.set({ [slot]: updated });
  drain();
  return "Saved";
}
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name.startsWith("tuf:request:"))
    serialize(() => session.remove(a.name));
  if (a.name.startsWith("finish:"))
    serialize(() => finalize(a.name.slice(7), "timer"));
  if (a.name.startsWith("capture:"))
    serialize(async () => {
      const item = (await session.get(a.name))[a.name];
      if (item?.expires <= Date.now()) {
        await session.remove(a.name);
        const tabId = Number(a.name.split(":")[1]);
        const tab = await chrome.tabs.get(tabId);
        if (problemLink(tab.url)?.url === item.data.url)
          chrome.scripting
            .executeScript({
              target: { tabId },
              func: toast,
              args: ["No matching submission link. Save it from the AstraSync icon."],
            })
            .catch(() => {});
      }
    });
});
chrome.tabs.onRemoved.addListener((id) =>
  session.remove(["capture:" + id, "tuf:review:" + id]),
);
const tufFilter = {
  urls: [
    "https://*.takeuforward.org/*/judge/submit*",
    "https://*.takeuforward.org/judge/submit*",
  ],
  types: ["xmlhttprequest"],
};
const requestSlot = (e) => "tuf:request:" + e.tabId + ":" + e.requestId;
chrome.webRequest.onBeforeRequest.addListener(
  (e) => {
    if (e.method !== "POST" || e.tabId < 0 || e.frameId !== 0) return;
    serialize(async () => {
      await restored;
      const { target, tufTarget } = await local.get(["target", "tufTarget"]);
      if (!sameTarget(target, tufTarget) || !(await session.get("token")).token)
        return;
      const tab = await chrome.tabs.get(e.tabId);
      if (!tab.active || tab.incognito) return;
      const data = tufSubmit(e, tab.url);
      if (!data) return;
      const slot = requestSlot(e),
        expires = Date.now() + 90000;
      await session.set({
        [slot]: { data, target, expires, request: e.requestId },
      });
      await chrome.alarms.create(slot, { when: expires });
      listen(tab.id, slot, e.requestId, data);
    });
  },
  tufFilter,
  ["requestBody"],
);
function finishTuf(e) {
  if (e.method !== "POST") return;
  serialize(async () => {
    const slot = requestSlot(e);
    const item = (await session.get(slot))[slot];
    if (!item) return;
    await session.remove(slot);
    await chrome.alarms.clear(slot);
    if (
      e.error ||
      !(e.statusCode >= 200 && e.statusCode < 300) ||
      item.expires <= Date.now()
    )
      return;
    const { target, tufTarget } = await local.get(["target", "tufTarget"]);
    if (
      !sameTarget(target, item.target) ||
      !sameTarget(target, tufTarget) ||
      !(await chrome.permissions.contains(tufSites))
    )
      return;
    const tab = await chrome.tabs.get(e.tabId);
    if (problemLink(tab.url)?.url !== item.data.url) return;
    await beginReview(tab.id, await record(item.data, target), item);
  });
}
chrome.webRequest.onCompleted.addListener(finishTuf, tufFilter);
chrome.webRequest.onErrorOccurred.addListener(finishTuf, tufFilter);

serialize(async () => {
  for (const row of await all())
    if (row.status === "reviewing") await finalize(row.id, "timer");
});
