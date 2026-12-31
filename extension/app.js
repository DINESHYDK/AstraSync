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
import { dot, verdictPills } from "./ui.mjs";
const { local, session } = chrome.storage;
await chrome.runtime.sendMessage({ type: "ready" });
const manifest = chrome.runtime.getManifest();
$("#version").textContent = "v" + manifest.version;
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
  $("#autoToggle").setAttribute("aria-checked", String(auto));
  $("#consentLine").hidden = auto;
  $("#enable").disabled = auto;
  $("#enable").closest(".switch-row").hidden = auto;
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
    : "Connect GitHub first.";
  $("#autoState").classList.toggle(
    "warning",
    !!state.target && !state.target.private,
  );

  const tuf = !!sameTarget(state.tufTarget, state.target);
  $("#tufToggle").disabled =
    !tuf && (needsReload || !state.target || !connected);
  $("#tufToggle").textContent = tuf ? "Disable TUF" : "Enable TUF";
  $("#tufToggle").setAttribute("aria-checked", String(tuf));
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
  $("#enable").setAttribute("aria-checked", String(active));
  $("#mode").textContent = active
    ? "On · New submission links open a reminder."
    : "Off";
}
$("#enable").onclick = async () => {
  try {
    if ($("#enable").textContent === "Disable") {
      await local.remove("prompts");
      await chrome.permissions.remove(sites);
    } else if (await chrome.permissions.request(sites)) {
      await local.set({ prompts: true });
    } else notice("Permission declined. Manual capture still works.", true);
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
verdictPills(input.verdict);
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
      (target.private ? "Private" : "Public") +
      (data.remembered ? " · Remembered" : " · This session only")
    : target
      ? "Paused · Reconnect to upload"
      : "Not connected";
  setup.elements.token.placeholder = unlocked
    ? "Connected · paste only to replace or reconnect"
    : "github_pat_…";
  $("#repoLabel").textContent = target ? target.repo : "Connect GitHub →";
  $("#connection").title = target
    ? (unlocked ? "Connected · " : "Paused · ") +
      target.repo +
      " / " +
      target.branch
    : "Choose a repository";
  $("#repoDot").className = "dot " + (!target ? "muted" : unlocked ? "" : "warn");
  $("#submit").textContent = !target
    ? "Connect GitHub →"
    : unlocked
      ? "Sync"
      : "Save to queue";
  if (target) node("kbd", "Ctrl ↵", $("#submit"));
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
function ago(date) {
  const minutes = Math.floor((Date.now() - Date.parse(date)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + "m ago";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h ago";
  return Math.floor(minutes / 1440) + "d ago";
}
const dayOf = (date) => {
  const d = new Date(date);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
};
let month = new Date(new Date().setDate(1)),
  day = null;
function pick(next) {
  day = next;
  draw();
}
function moveMonth(step) {
  month = new Date(month.getFullYear(), month.getMonth() + step, 1);
  calendar();
}
function calendar() {
  const year = month.getFullYear(),
    index = month.getMonth(),
    now = new Date();
  const counts = {};
  for (const row of rows)
    counts[dayOf(row.created)] = (counts[dayOf(row.created)] || 0) + 1;
  const last = new Date(year, index + 1, 0).getDate();
  const keys = Array.from({ length: last }, (_, i) =>
    dayOf(new Date(year, index, i + 1)),
  );
  const total = keys.reduce((n, k) => n + (counts[k] || 0), 0);
  $("#monthName").textContent = month.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  $("#monthTotal").textContent = total
    ? total +
      (total === 1 ? " attempt" : " attempts") +
      " on " +
      keys.filter((k) => counts[k]).length +
      " of " +
      last +
      " days"
    : "No attempts saved";
  const current = year === now.getFullYear() && index === now.getMonth();
  $("#nextMonth").disabled = $("#today").disabled = current;
  const grid = $("#days");
  grid.replaceChildren();
  keys.forEach((k, i) => {
    const count = counts[k] || 0;
    const cell = node("button", i + 1, grid);
    cell.type = "button";
    cell.dataset.day = k;
    cell.dataset.level = Math.min(count, 4);
    cell.disabled = !count;
    if (!i) cell.style.gridColumnStart = new Date(year, index, 1).getDay() + 1;
    if (k === dayOf(now)) cell.classList.add("today");
    const text =
      new Date(year, index, i + 1).toLocaleDateString(undefined, {
        day: "numeric",
        month: "long",
      }) +
      ", " +
      count +
      (count === 1 ? " attempt" : " attempts");
    cell.title = text;
    cell.setAttribute("aria-label", text);
    cell.setAttribute("aria-pressed", String(k === day));
    cell.onclick = () => {
      pick(k === day ? null : k);
      grid.querySelector('[data-day="' + k + '"]')?.focus();
    };
  });
}
for (let i = 0; i < 7; i++)
  node(
    "span",
    // 1 January 2023 was a Sunday.
    new Date(2023, 0, 1 + i).toLocaleDateString(undefined, {
      weekday: "short",
    }),
    $("#weekdays"),
  );
$("#prevMonth").onclick = () => moveMonth(-1);
$("#nextMonth").onclick = () => moveMonth(1);
$("#today").onclick = () => {
  month = new Date(new Date().setDate(1));
  calendar();
};
$("#dayChip").onclick = () => pick(null);
function openCalendar(open) {
  $("#calendar").hidden = !open;
  $("#calendarToggle").setAttribute("aria-expanded", String(open));
}
$("#calendarToggle").onclick = () => {
  const open = $("#calendar").hidden;
  openCalendar(open);
  local.set({ calendar: open });
  if (!open && day) pick(null);
};
openCalendar(!!(await local.get("calendar")).calendar);
// Rows the user opened or closed. Rows with an error start open.
const toggled = new Map();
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
    [week.length, week.length === 1 ? "save (7d)" : "saves (7d)"],
    [s.accepted, "accepted"],
    [s.review, "to review"],
  ]) {
    const div = node("div", "", $("#stats"));
    node("strong", n, div);
    node("span", label, div);
  }
  $("#pip").textContent = rows.length || "";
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
    const bar = node("span", "", chart);
    bar.classList.toggle("active", !!count);
    bar.style.height = 5 + (19 * count) / max + "px";
    bar.title =
      new Date(end).toLocaleDateString(undefined, { weekday: "short" }) +
      " · " +
      count;
  }
  chart.setAttribute(
    "aria-label",
    "Saves per day, oldest first: " + buckets.map((b) => b.count).join(", "),
  );
  const independent = week.filter(
    (r) => r.assistance === "Independently",
  ).length;
  const unknown = week.filter(
    (r) => r.assistance === "Assistance unknown",
  ).length;
  $("#insight").textContent =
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
  $("#retry").disabled = $("#retry").hidden = !pending.length;
  // A picked day can disappear when its last entry is removed.
  if (day && !rows.some((r) => dayOf(r.created) === day)) day = null;
  calendar();
  $("#dayChip").hidden = !day;
  if (day)
    $("#dayChip").textContent =
      new Date(day + "T12:00").toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      }) + " ✕";
  $("#dayChip").title = "Show every day";
  const search = $("#search").value.toLowerCase(),
    filter = $("#filter").value;
  const list = $("#entries");
  list.replaceChildren();
  for (const row of rows) {
    if (day && dayOf(row.created) !== day) continue;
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
    const open = toggled.get(row.id) ?? !!row.error;
    const head = node("button", "", item);
    head.type = "button";
    head.className = "row";
    head.setAttribute("aria-expanded", String(open));
    const left = node("span", "", head),
      right = node("span", "", head);
    const mark = dot(row.verdict);
    mark.title = row.verdict;
    left.append(mark);
    node("strong", row.title, left);
    node(
      "em",
      [row.platform, row.language, row.topic].filter(Boolean).join(" · "),
      left,
    );
    if (row.revision) {
      const flag = node("span", "★", right);
      flag.className = "flag";
      flag.title = "Review later";
    }
    if (row.status === "synced")
      node("code", (row.commit || "synced").slice(0, 7), right);
    else
      node("span", row.error ? "needs attention" : row.status, right).className =
        row.error ? "failed" : "queued";
    node("span", ago(row.created), right).title = new Date(
      row.created,
    ).toLocaleString();
    const detail = node("div", "", item);
    detail.className = "detail" + (open ? " open" : "");
    detail.inert = !open;
    head.onclick = () => {
      const next = detail.inert;
      toggled.set(row.id, next);
      detail.inert = !next;
      detail.classList.toggle("open", next);
      head.setAttribute("aria-expanded", String(next));
    };
    const body = node("div", "", detail);
    if (row.error) node("p", row.error, body).className = "failure";
    if (row.notes) node("p", row.notes, body).className = "note";
    node(
      "p",
      [
        row.verdict,
        row.assistance,
        row.confidence,
        new Date(row.created).toLocaleString(),
      ]
        .filter(Boolean)
        .join(" · "),
      body,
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
      body,
    );
    if (row.code) node("pre", row.code, body).tabIndex = 0;
    const links = node("div", "", body);
    links.className = "links";
    for (const [label, url] of [
      ["Problem ↗", row.url],
      [
        "Commit ↗",
        row.commit &&
          "https://github.com/" + row.target.repo + "/commit/" + row.commit,
      ],
    ]) {
      if (!url) continue;
      const a = node("a", label, links);
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener";
    }
    if (row.code)
      node("button", "Download code", links).onclick = () =>
        download("solution." + row.language, row.code);
    const remove = node("button", "Remove locally", links);
    remove.className = "danger";
    remove.onclick = () => {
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
    ).className = "empty";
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
attempt.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    if (!$("#submit").disabled) $("#submit").click();
  }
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
