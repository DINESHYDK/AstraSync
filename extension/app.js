import {
  problemLink,
  languages,
  weekly,
  summary,
  sameTarget,
} from "./core.mjs";
const $ = (s) => document.querySelector(s);
import { tufSites } from "./capture.mjs";
import { sites } from "./prompts.mjs";
const { local, session } = chrome.storage;
await chrome.runtime.sendMessage({ type: "ready" });
const manifest = chrome.runtime.getManifest();
const declared = [
  ...(manifest.host_permissions || []),
  ...(manifest.optional_host_permissions || []),
];
const needsReload = !tufSites.origins.every((origin) =>
  declared.includes(origin),
);
$("#reloadCard").hidden = !needsReload;
$("#loadedVersion").textContent =
  "Your browser is using AstraSync " +
  manifest.version +
  " without the TUF permission. Reload to read the updated extension files.";
$("#reloadExtension").onclick = async () => {
  await local.set({ reopenSettingsAt: Date.now() });
  chrome.runtime.reload();
};
async function modes() {
  const state = await local.get(["target", "autoTarget", "tufTarget"]);
  const connected = !!(await session.get("token")).token;
  const auto = !!sameTarget(state.autoTarget, state.target);
  $("#autoToggle").disabled = !auto && (!state.target || !connected);
  $("#autoToggle").textContent = auto ? "Turn off" : "Turn on";
  $("#consentLine").hidden = auto;
  $("#enable").disabled = auto;
  $("#enable").closest(".card").hidden = auto;
  $("#autoState").textContent = state.target
    ? (auto ? "On" : "Off") +
      " · " +
      (state.target.private ? "Private" : "PUBLIC") +
      " · " +
      state.target.repo +
      " / " +
      state.target.branch +
      " / " +
      state.target.folder
    : "Connect GitHub below to start.";
  $("#autoState").classList.toggle(
    "warning",
    !!state.target && !state.target.private,
  );

  const tuf = !!sameTarget(state.tufTarget, state.target);
  $("#tufToggle").disabled =
    !tuf && (needsReload || !state.target || !connected);
  $("#tufToggle").textContent = tuf ? "Disable TUF" : "Enable TUF";
  $("#tufConsentLine").hidden = tuf || needsReload;
  $("#tufState").textContent = $("#autoState").textContent.replace(
    /^(Off|On) /,
    tuf ? "On " : "Off ",
  );
  $("#tufState").classList.toggle(
    "warning",
    !!state.target && !state.target.private,
  );
  const active =
    !!(await local.get("prompts")).prompts &&
    (await chrome.permissions.contains(sites));
  $("#enable").textContent = active ? "Disable" : "Enable";
  $("#mode").textContent = active
    ? "On · New submission links open a reminder."
    : "Off · Open AstraSync manually or enable submission reminders.";
}
$("#enable").onclick = async () => {
  try {
    if ($("#enable").textContent === "Disable") {
      await local.remove("prompts");
      await chrome.permissions.remove(sites);
    } else if (await chrome.permissions.request(sites)) {
      await local.set({ prompts: true });
    } else notice("Permission declined. Quick save is still available.", true);
    await modes();
  } catch (e) {
    notice(e.message, true);
  }
};
for (const tuf of [false, true]) {
  const toggle = $(tuf ? "#tufToggle" : "#autoToggle");
  const consent = $(tuf ? "#tufConsent" : "#consent");
  toggle.onclick = async () => {
    const enabling = toggle.textContent === (tuf ? "Enable TUF" : "Turn on");
    if (enabling && !consent.checked)
      return notice("Confirm the upload destination and sharing first.", true);
    try {
      if (
        enabling &&
        !(await chrome.permissions.request(tuf ? tufSites : sites))
      )
        return notice("Site permission declined.", true);
      await request(
        { type: tuf ? "tufAutomatic" : "automatic", enabled: enabling, target },
        () => {
          consent.checked = false;
        },
      );
      await modes();
    } catch (e) {
      notice(e.message, true);
    }
  };
}
await modes();

const attempt = $("#attempt"),
  setup = $("#setup"),
  input = attempt.elements;
let target,
  unlocked,
  rows = [],
  week = [],
  view;
const original = problemLink(location.hash.slice(1));
let dark =
  (await local.get("dark")).dark ??
  matchMedia("(prefers-color-scheme:dark)").matches;
function theme() {
  document.documentElement.classList.toggle("dark", dark);
}
theme();
$("#theme").onclick = () => {
  dark = !dark;
  theme();
  local.set({ dark });
};
for (const ext of languages)
  input.language.add(
    new Option(
      {
        cpp: "C++",
        py: "Python",
        js: "JavaScript",
        ts: "TypeScript",
        cs: "C#",
        rs: "Rust",
        kt: "Kotlin",
      }[ext] || ext,
      ext,
    ),
  );
input.language.value = (await local.get("language")).language || "cpp";
function identify() {
  const link = problemLink(input.url.value);
  $("#platform").textContent = link?.platform || "LeetCode / TUF";
  if (
    link &&
    (!input.title.value || input.title.value === input.title.dataset.auto)
  ) {
    input.title.value = input.title.dataset.auto = link.title.replace(
      /\b\w/g,
      (c) => c.toUpperCase(),
    );
  }
}
input.url.oninput = identify;
if (original) {
  input.url.value = original.url;
  identify();
}
function notice(message, error = false) {
  const p = $("#notice");
  p.hidden = !message;
  p.classList.toggle("error", error);
  p.textContent = message;
  if (message) p.scrollIntoView({ block: "nearest" });
}
function show(next) {
  view = next;
  notice("");
  for (const section of document.querySelectorAll("section"))
    section.hidden = section.id !== next;
  for (const b of document.querySelectorAll("nav button"))
    b.setAttribute("aria-pressed", b.dataset.view === next);
  $("#headline").textContent = {
    save: "Save an attempt",
    journal: "Practice journal",
    settings: "Connect GitHub",
  }[next];
  $("#eyebrow").textContent = {
    save: "QUICK SAVE",
    journal: "YOUR WEEK",
    settings: "SETTINGS · v" + manifest.version,
  }[next];
  if (next === "settings" && target) {
    local
      .get("remembered")
      .then((d) => (setup.elements.remember.checked = !!d.remembered));
    for (const name of ["repo", "branch", "folder"])
      setup.elements[name].value = target[name];
  }
  if (next !== "settings") setup.elements.token.value = "";
  window.scrollTo(0, 0);
}
for (const b of document.querySelectorAll("[data-view]"))
  b.onclick = () => show(b.dataset.view);
async function refresh() {
  const data = await local.get(null);
  if (!sameTarget(target, data.target)) {
    $("#consent").checked = false;
    $("#tufConsent").checked = false;
  }
  target = data.target;
  await modes();
  unlocked = !!(await session.get("token")).token;
  rows = Object.entries(data)
    .filter(([k]) => k.startsWith("attempt:"))
    .map(([, v]) => v)
    .sort((a, b) => b.created.localeCompare(a.created));
  week = rows.filter((r) => Date.parse(r.created) >= Date.now() - 7 * 86400000);
  $("#lock").hidden = !unlocked && !data.remembered;
  $("#auth").textContent = unlocked
    ? "Connected · " +
      (data.remembered ? "Remembered on this device" : "Session only") +
      " · The token is hidden."
    : "Disconnected · Connect to upload pending attempts.";
  setup.elements.token.placeholder = unlocked
    ? "Connected · paste only to replace or reconnect"
    : "github_pat_…";
  $("#connection").textContent = target
    ? (unlocked ? "● " : "Paused · ") +
      target.repo +
      " / " +
      target.branch +
      " ↗"
    : "Choose a repository →";
  $("#submit").textContent = !target
    ? "Set up GitHub →"
    : unlocked
      ? "Save & sync ↗"
      : "Save to queue";
  $("#submit").type = target ? "submit" : "button";
  $("#submit").onclick = target ? null : () => show("settings");
  $("#where").textContent = target
    ? (target.private ? "Private" : "PUBLIC") +
      " · " +
      target.repo +
      " / " +
      target.branch +
      " / " +
      target.folder +
      (unlocked ? "" : " · Reconnect in Settings to upload.")
    : "Choose a GitHub destination before saving.";
  $("#where").classList.toggle("warning", !!target && !target.private);
  draw();
}
function node(tag, content, parent) {
  const element = document.createElement(tag);
  element.textContent = content;
  parent.append(element);
  return element;
}
function draw() {
  const s = summary(week);
  $("#stats").replaceChildren();
  for (const [n, label] of [
    [week.length, "Saves"],
    [s.problems, "Problems"],
    [s.accepted, "Accepted"],
    [s.review, "For review"],
  ]) {
    const div = node("div", "", $("#stats"));
    node("strong", n, div);
    node("p", label, div);
  }
  const chart = $("#activity");
  chart.replaceChildren();
  const buckets = Array.from({ length: 7 }, (_, i) => {
    const end = Date.now() - (6 - i) * 86400000;
    return {
      end,
      count: week.filter(
        (r) =>
          Date.parse(r.created) > end - 86400000 &&
          Date.parse(r.created) <= end,
      ).length,
    };
  });
  const max = Math.max(1, ...buckets.map((b) => b.count));
  for (const { end, count } of buckets) {
    const item = node("div", "", chart);
    node("strong", count, item);
    const bar = node("div", "", item);
    bar.style.height = 4 + (42 * count) / max + "px";
    node(
      "small",
      new Date(end).toLocaleDateString(undefined, { weekday: "short" }),
      item,
    );
  }
  const independent = week.filter(
    (r) => r.assistance === "Independently",
  ).length;
  const unknown = week.filter(
    (r) => r.assistance === "Assistance unknown",
  ).length;
  $("#insight").textContent =
    "Rolling 24-hour totals · " +
    independent +
    " independent · " +
    (week.length - independent - unknown) +
    " assisted · " +
    unknown +
    " unspecified";
  const pending = rows.filter((r) => r.status === "queued");
  $("#pending").textContent = pending.length
    ? pending.length +
      " pending across all destinations. Retry sends only matching entries."
    : "All local attempts are synced.";
  if (!rows.length) $("#pending").textContent = "No attempts saved yet.";
  $("#export").disabled = !week.length;
  $("#retry").disabled = !rows.some((r) => r.status === "queued");
  const search = $("#search").value.toLowerCase(),
    filter = $("#filter").value;
  const list = $("#entries");
  list.replaceChildren();
  for (const row of rows) {
    if (
      ![row.title, row.topic, row.platform, row.notes, row.target.repo]
        .join(" ")
        .toLowerCase()
        .includes(search)
    )
      continue;
    if (
      filter === "Review later"
        ? !row.revision
        : filter === "Accepted"
          ? row.verdict !== "Accepted"
          : filter !== "All attempts" && row.status !== filter.toLowerCase()
    )
      continue;
    const item = node("article", "", list);
    node("h3", row.title + (row.revision ? "  ☆" : ""), item);
    node(
      "p",
      [
        new Date(row.created).toLocaleString(),
        row.platform,
        row.topic,
        row.verdict,
        row.assistance,
        row.confidence,
      ]
        .filter(Boolean)
        .join(" · "),
      item,
    );
    node(
      "p",
      row.status.toUpperCase() +
        " · " +
        row.target.repo +
        " / " +
        row.target.branch +
        " / " +
        row.target.folder,
      item,
    );
    if (row.notes) node("p", row.notes, item);
    if (row.error) node("p", row.error, item).className = "warning";
    for (const [label, url] of [
      ["Problem ↗", row.url],
      [
        "Commit ↗",
        row.commit &&
          "https://github.com/" + row.target.repo + "/commit/" + row.commit,
      ],
    ]) {
      if (!url) continue;
      const a = node("a", label, item);
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener";
    }
    if (row.code)
      node("button", "Download code", item).onclick = () =>
        download("solution." + row.language, row.code);
    node("button", "Remove locally", item).onclick = () => {
      if (
        confirm(
          row.code
            ? "Discard this pending upload and its local code?"
            : "Remove this local journal entry? GitHub is unchanged.",
        )
      )
        request({ type: "remove", id: row.id });
    };
  }
  if (!list.childElementCount)
    node(
      "p",
      rows.length
        ? "No matching attempts."
        : "Your first saved attempt will appear here.",
      list,
    );
}
async function request(message, success) {
  try {
    const result = await chrome.runtime.sendMessage(message);
    if (result.error) throw Error(result.error);
    await refresh();
    success?.();
    notice(result.message);
  } catch (e) {
    notice(e.message, true);
  }
}
setup.onsubmit = async (e) => {
  e.preventDefault();
  const button = setup.querySelector(".primary");
  button.disabled = true;
  const data = Object.fromEntries(new FormData(setup));
  setup.elements.token.value = "";
  await request({ type: "connect", data }, () => {
    setup.elements.publicOK.checked = false;
    show("save");
  });
  button.disabled = false;
};
setup.elements.repo.oninput = () => {
  setup.elements.publicOK.checked = false;
};
attempt.onsubmit = async (e) => {
  e.preventDefault();
  if (!target) return show("settings");
  const data = Object.fromEntries(new FormData(attempt));
  if (
    !target.private &&
    !confirm("Publish code and notes publicly to " + target.repo + "?")
  )
    return;
  $("#submit").disabled = true;
  await request({ type: "save", data, target }, () => {
    local.set({ language: data.language });
    attempt.reset();
    input.language.value = data.language;
    identify();
    show("journal");
  });
  $("#submit").disabled = false;
};
$("#lock").onclick = () => request({ type: "lock" });
$("#retry").onclick = async () => {
  if (!unlocked) return show("settings");
  const retry = $("#retry");
  retry.disabled = true;
  retry.textContent = "Retrying…";
  notice("Checking pending uploads…");
  try {
    await request({ type: "retry" });
  } finally {
    retry.textContent = "Retry sync ↻";
    draw();
  }
};
$("#search").oninput = draw;
$("#filter").onchange = draw;
function download(name, text) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
$("#export").onclick = () =>
  download(
    "practice-" + new Date().toISOString().slice(0, 10) + ".md",
    weekly(week),
  );
chrome.storage.onChanged.addListener(refresh);
await refresh();
show(
  location.hash === "#settings" || !target
    ? "settings"
    : location.hash === "#journal"
      ? "journal"
      : "save",
);
