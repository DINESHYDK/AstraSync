import { problemLink, languages, sameTarget } from "./core.mjs";
import { submission } from "./prompts.mjs";
import { verdictPills } from "./ui.mjs";
await chrome.runtime.sendMessage({ type: "ready" });
const $ = (s) => document.querySelector(s);
const { local, session } = chrome.storage;
const form = $("#capture"),
  f = form.elements;
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const draftKey = "draft:" + tab.id,
  selectionKey = "selection:" + tab.id;
const link = problemLink(tab.url);
const { target, dark, language } = await local.get([
  "target",
  "dark",
  "language",
]);
const armKey = "armed:" + tab.id,
  promptKey = "prompt:" + tab.id;
const memory = await session.get([
  draftKey,
  selectionKey,
  "token",
  armKey,
  promptKey,
]);
const submitted = submission(tab.url);
const prompt =
  memory[promptKey]?.id === submitted?.id ? memory[promptKey] : null;
const unlocked = !!memory.token;
document.documentElement.classList.toggle(
  "dark",
  dark ?? matchMedia("(prefers-color-scheme:dark)").matches,
);
const openPage = (section) =>
  chrome.tabs.create({
    url: chrome.runtime.getURL("index.html") + "#" + section,
  });
$("#settings").onclick = () => openPage("settings");
$("#connect").onclick = () =>
  chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
$("#journal").onclick = () => openPage("journal");
function status(text, error = false) {
  $("#status").hidden = !text;
  $("#status").textContent = text;
  $("#status").classList.toggle("error", error);
}
function toggleLink(show) {
  $("#urlField").hidden = !show;
  $("#link").textContent = show ? "Hide link" : "Edit link";
  $("#link").setAttribute("aria-expanded", String(show));
}
$("#link").onclick = () => toggleLink($("#urlField").hidden);
function identify() {
  const problem = problemLink(f.url.value);
  $("#platform").textContent = problem?.platform || "";
  if (problem && (!f.title.value || f.title.value === f.title.dataset.auto)) {
    f.title.value = f.title.dataset.auto = problem.title.replace(/\b\w/g, (c) =>
      c.toUpperCase(),
    );
  }
}
function lines() {
  $("#lines").textContent = f.code.value
    ? f.code.value.split("\n").length + " lines"
    : "";
}
f.url.oninput = identify;
function fields() {
  return Object.fromEntries(new FormData(form));
}
const syncVerdict = verdictPills(f.verdict),
  syncOutcome = verdictPills($("#outcome"));
let savedId;
async function init() {
  if (!target) {
    $("#destination").hidden = true;
    $("#welcome").hidden = false;
    return;
  }
  $("#destination").textContent =
    (target.private ? "Private" : "PUBLIC") +
    " · " +
    target.repo +
    " / " +
    target.branch +
    " / " +
    target.folder +
    (unlocked ? "" : " · Paused");
  $("#destination").title = $("#destination").textContent;
  $("#destination").classList.toggle("warning", !target.private);
  const { autoTarget, tufTarget } = await local.get([
    "autoTarget",
    "tufTarget",
  ]);
  if (link?.platform === "TUF" && sameTarget(tufTarget, target)) {
    $("#platform").textContent = "TUF · Auto-sync";
    const slot = "tuf:review:" + tab.id;
    const k = "attempt:" + (await session.get(slot))[slot];
    const row = (await local.get(k))[k];
    if (
      row?.status === "reviewing" &&
      row.url === link.url &&
      sameTarget(row.target, target)
    )
      return review(row);
  }
  if (sameTarget(autoTarget, target) && link?.platform === "LeetCode") {
    $("#platform").textContent = "LeetCode · Auto-sync";
    const entry =
      submitted &&
      Object.values(await local.get(null)).find(
        (r) => r.submissionId === submitted.id && sameTarget(r.target, target),
      );
    if (entry?.status === "reviewing") {
      await review(entry);
      return;
    }
    if (entry) {
      savedId = entry.id;
      $("#done").hidden = false;
      $("#again").hidden = true;
      await result();
      return;
    }
  }
  if (prompt?.saved) {
    savedId = prompt.saved;
    $("#done").hidden = false;
    status(
      "Snapshot recorded as Unverified. Use Another attempt to log a result.",
    );
    await session.remove(promptKey);
    await result();
    return;
  }
  if (submitted)
    status(
      prompt?.error ||
        "Submission #" + submitted.id + " · Confirm the result and your code.",
      !!prompt?.error,
    );
  form.hidden = false;
  for (const ext of languages)
    f.language.add(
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
  f.language.value = language || "cpp";
  f.url.value = link?.url || "";
  identify();
  const draft = memory[draftKey],
    selection = memory[selectionKey];
  if (draft && draft.page === link?.url && sameTarget(draft.target, target)) {
    for (const [key, value] of Object.entries(draft.data)) {
      if (key === "revision") f.revision.checked = true;
      else f[key].value = value;
    }
    syncVerdict();
    form.querySelector("details").open = !!(f.notes.value || f.topic.value);
    identify();
  }
  if (selection && link && selection.url === link.url) {
    f.code.value = selection.code;
    await session.remove(selectionKey);
    remember();
    status("Check the selected code and indentation before saving.");
  }
  toggleLink(!problemLink(f.url.value));
  lines();
  $("#public").hidden = target.private;
  $("#publish").required = !target.private;
  if (
    link?.platform === "LeetCode" &&
    !submitted &&
    (await local.get("prompts")).prompts
  ) {
    $("#auto").hidden = false;
    if (memory[armKey]?.until > Date.now())
      $("#arm").textContent = "Cancel snapshot";
  }
  if (!unlocked) {
    status("Sync paused. Save locally or reconnect in Settings.");
    $("#save").textContent = "Save to queue";
  }
  if (!f.title.value) f.url.focus();
  else if (!f.code.value) f.code.focus();
  else $("#capture .verdicts button").focus();
}
function remember() {
  if (!savedId)
    session.set({ [draftKey]: { page: link?.url, target, data: fields() } });
}
form.oninput = () => {
  lines();
  remember();
};
form.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    form.requestSubmit();
  }
};
async function result() {
  const key = "attempt:" + savedId;
  const row = (await local.get(key))[key];
  if (!row) return;
  const synced = row.status === "synced";
  $("#result").textContent = synced
    ? "Synced to GitHub"
    : row.error
      ? "Upload needs attention"
      : "Saved to queue";
  $("#message").textContent =
    row.error || row.title + " · " + row.verdict + " · " + row.target.repo;
  $("#commit").hidden = !synced;
  if (synced)
    $("#commit").href =
      "https://github.com/" + row.target.repo + "/commit/" + row.commit;
  $("#retry").hidden = synced;
  $("#retry").textContent = unlocked ? "Retry sync" : "Reconnect";
}
form.onsubmit = async (e) => {
  e.preventDefault();
  if ($("#save").disabled) return;
  const data = fields();
  $("#save").disabled = true;
  try {
    const reply = await chrome.runtime.sendMessage({
      type: "save",
      tabId: tab.id,
      data:
        submitted && problemLink(data.url)?.url === link?.url
          ? { ...data, submissionId: submitted.id }
          : data,
      target,
    });
    if (reply.error) throw Error(reply.error);
    savedId = reply.id;
    form.hidden = true;
    $("#done").hidden = false;
    status("");
    await session.remove(draftKey);
    await local.set({ language: data.language });
    await result();
  } catch (err) {
    status(err.message, true);
    if (!problemLink(f.url.value)) toggleLink(true);
    window.scrollTo(0, 0);
  } finally {
    $("#save").disabled = false;
  }
};
$("#again").onclick = () => location.reload();
$("#retry").onclick = async () => {
  if (!unlocked) return openPage("settings");
  $("#retry").disabled = true;
  try {
    const reply = await chrome.runtime.sendMessage({ type: "retry" });
    await result();
    if (!$("#retry").hidden)
      status(reply.error || reply.message, !!reply.error);
  } finally {
    $("#retry").disabled = false;
  }
};
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes["attempt:" + savedId]) result();
});
$("#arm").onclick = async () => {
  const btn = $("#arm");
  if (btn.textContent === "Cancel snapshot") {
    await session.remove(armKey);
    btn.textContent = "Arm snapshot";
    return status("Cancelled. No future upload scheduled.");
  }
  if (
    !f.code.reportValidity() ||
    !f.title.reportValidity() ||
    !$("#publish").reportValidity()
  )
    return;
  const data = fields();
  if (
    !confirm(
      "Upload this exact snapshot to " +
        target.repo +
        " when the next unseen submission link opens for this problem in this tab, including history links? Saved as Unverified. Later edits on LeetCode will not be captured.",
    )
  )
    return;
  const reply = await chrome.runtime.sendMessage({
    type: "arm",
    tabId: tab.id,
    data,
    target,
    publish: $("#publish").checked,
  });
  status(reply.error || reply.message, !!reply.error);
  if (!reply.error) btn.textContent = "Cancel snapshot";
};
async function review(entry) {
  const panel = $("#review");
  panel.hidden = false;
  $("#reviewTitle").textContent = entry.title;
  $("#reflection").value = entry.notes;
  let shown = entry.verdict,
    detected = entry.detected,
    chosen = !!entry.chosen;
  $("#outcome").value = shown;
  syncOutcome();
  let until = entry.until,
    hold;
  const tick = () => {
    const left = Math.max(0, until - Date.now());
    $("#countdown").textContent = hold ? "Paused" : Math.ceil(left / 1000) + "s";
    if (!hold) $("#timer").style.width = Math.min(100, left / 200) + "%";
    $("#timer").classList.toggle("paused", !!hold);
    $("#reviewMeta").textContent =
      entry.platform +
      " · " +
      entry.language +
      " · " +
      entry.code.split("\n").length +
      " lines" +
      (detected ? " · Result detected" : "");
  };
  $("#timer").hidden = false;
  tick();
  const clock = setInterval(tick, 300);
  // While the note has focus, keep renewing the time that was left. If the
  // popup closes, renewals stop and the countdown simply continues.
  const note = $("#reflection");
  note.onfocus = () => {
    if (hold) return;
    const remaining = until - Date.now();
    const renew = () =>
      chrome.runtime.sendMessage({ type: "hold", id: entry.id, remaining });
    hold = setInterval(renew, 1000);
    renew();
    tick();
  };
  const resume = () => {
    clearInterval(hold);
    hold = null;
  };
  note.onblur = () => {
    resume();
    tick();
  };
  const k = "attempt:" + entry.id;
  async function update() {
    const row = (await local.get(k))[k];
    if (row?.status === "reviewing") {
      until = row.until;
      // Show a detected result unless the user already picked one.
      if (
        row.detected &&
        !row.chosen &&
        !chosen &&
        $("#outcome").value === shown
      ) {
        $("#outcome").value = shown = row.verdict;
        syncOutcome();
        detected = true;
        tick();
      }
      return;
    }
    clearInterval(clock);
    resume();
    $("#timer").hidden = true;
    panel.hidden = true;
    if (!row) {
      status("Cancelled. Nothing was uploaded.");
      return;
    }
    savedId = entry.id;
    $("#done").hidden = false;
    $("#again").hidden = true;
    await result();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[k]) update();
  });
  const data = () => {
    chosen ||= $("#outcome").value !== shown;
    return {
      notes: $("#reflection").value,
      // Sent only once picked here, so a detected result is never overwritten.
      verdict: chosen ? $("#outcome").value : "",
      revision: $("#revisit").checked,
    };
  };
  panel.oninput = () =>
    chrome.runtime.sendMessage({ type: "reflect", id: entry.id, data: data() });
  for (const [id, action] of [
    ["#saveAuto", "save"],
    ["#cancelAuto", "cancel"],
  ]) {
    $(id).onclick = async () => {
      const reply = await chrome.runtime.sendMessage({
        type: "finishAuto",
        id: entry.id,
        action,
        data: data(),
      });
      if (reply.error) status(reply.error, true);
      await update();
    };
  }
  await update();
}
await init();
