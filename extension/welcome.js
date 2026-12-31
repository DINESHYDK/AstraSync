import { sameTarget } from "./core.mjs";
import { tufSites } from "./capture.mjs";
import { sites } from "./prompts.mjs";
const $ = (s) => document.querySelector(s);
const { local, session } = chrome.storage;
await chrome.runtime.sendMessage({ type: "ready" });
const steps = [...document.querySelectorAll("[data-step]")];
const form = $("#connect");
let step, target, connected, changing;
// Creating a token takes a moment, so Next on that step opens after a pause.
const keyStep = 2;
let keyReady = false,
  keyTimer;
const { dark } = await local.get("dark");
document.documentElement.classList.toggle(
  "dark",
  dark ?? matchMedia("(prefers-color-scheme:dark)").matches,
);
function notice(text, error = false) {
  $("#notice").hidden = !text;
  $("#notice").textContent = text;
  $("#notice").classList.toggle("error", error);
  if (text) $("#notice").scrollIntoView({ block: "nearest" });
}
// The step lives in the address, so a refresh or Back button keeps the place.
function show() {
  const wanted = Number(location.hash.slice(1)) - 1;
  const next = steps[wanted] ? wanted : 0;
  if (next === step) return;
  const first = step === undefined;
  step = next;
  notice("");
  steps.forEach((section, i) => (section.hidden = i !== step));
  [...$("#steps").children].forEach((item, i) => {
    item.classList.toggle("past", i < step);
    if (i === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  $("#count").textContent = "Step " + (step + 1) + " of " + steps.length;
  $("#back").disabled = !step;
  // Never leave a pasted token behind in a hidden field.
  if (step !== 3) form.elements.token.value = "";
  if (step === keyStep && !keyReady)
    keyTimer ??= setTimeout(() => {
      keyReady = true;
      label();
    }, 10000);
  label();
  window.scrollTo(0, 0);
  if (!first) steps[step].querySelector("h1").focus();
}
function label() {
  const locked = step === keyStep && !keyReady;
  $("#next").disabled = locked;
  $("#next").textContent =
    step === steps.length - 1
      ? "Open my Journal"
      : locked
        ? "Get your key to continue"
        : step === 3 && !connected
        ? "Skip for now"
        : step === 0
          ? "Get started"
          : "Next";
  $("#next").classList.toggle("primary", step !== 3 || connected);
}
$("#next").onclick = () => {
  if (step === steps.length - 1) location.href = "index.html#journal";
  else location.hash = step + 2;
};
$("#logo").onclick = () => {
  for (const a of $("#logo").getAnimations({ subtree: true })) {
    a.cancel();
    a.play();
  }
};
$("#back").onclick = () => (location.hash = step);
addEventListener("hashchange", show);
async function refresh() {
  const state = await local.get(["target", "autoTarget", "tufTarget"]);
  target = state.target;
  connected = !!target && !!(await session.get("token")).token;
  $("#connected").hidden = !connected;
  form.hidden = $("#help").hidden = connected && !changing;
  if (connected)
    $("#connectedTo").textContent =
      (target.private ? "Private" : "Public") +
      " · " +
      target.repo +
      " / " +
      target.branch +
      " / " +
      target.folder;
  $("#repoLink").hidden = !target;
  if (target)
    $("#repoLink").href =
      "https://github.com/" +
      target.repo +
      "/tree/" +
      [target.branch, target.folder]
        .join("/")
        .split("/")
        .map(encodeURIComponent)
        .join("/");
  $("#needsConnection").hidden = connected;
  $("#where").textContent = !connected
    ? ""
    : target.private
      ? "They go to my private repository " + target.repo + "."
      : "My repository " +
        target.repo +
        " is PUBLIC, so anyone can see my code and notes.";
  const on = {
    lc: !!sameTarget(state.autoTarget, target),
    tuf: !!sameTarget(state.tufTarget, target),
  };
  for (const id of ["lc", "tuf"]) {
    $("#" + id).setAttribute("aria-checked", String(on[id]));
    $("#" + id).disabled = !connected && !on[id];
  }
  $("#agree").hidden = !connected || (on.lc && on.tuf);
  label();
}
async function send(message) {
  const reply = await chrome.runtime.sendMessage(message);
  if (reply.error) throw Error(reply.error);
  return reply;
}
$("#change").onclick = () => {
  changing = true;
  for (const name of ["repo", "branch", "folder"])
    form.elements[name].value = target[name];
  refresh();
};
form.elements.repo.oninput = () => {
  $("#publicLine").hidden = true;
  form.elements.publicOK.checked = false;
};
form.onsubmit = async (e) => {
  e.preventDefault();
  const button = $("#verify");
  button.disabled = true;
  button.textContent = "Checking…";
  notice("");
  try {
    await send({
      type: "connect",
      data: Object.fromEntries(new FormData(form)),
    });
    form.elements.token.value = "";
    changing = false;
    await refresh();
    notice("Connected. AstraSync can save to " + target.repo + ".");
  } catch (err) {
    // The token stays in the field so a small mistake is easy to correct.
    if (/repository is public/i.test(err.message))
      $("#publicLine").hidden = false;
    else $("#help").open = true;
    notice(err.message, true);
  } finally {
    button.disabled = false;
    button.textContent = "Verify & connect";
  }
};
for (const [id, type, origins, name] of [
  ["lc", "automatic", sites, "LeetCode"],
  ["tuf", "tufAutomatic", tufSites, "TakeUForward"],
]) {
  $("#" + id).onclick = async () => {
    const enabled = $("#" + id).getAttribute("aria-checked") !== "true";
    if (enabled && !$("#consent").checked)
      return notice("Tick the box above the switches first.", true);
    try {
      if (enabled && !(await chrome.permissions.request(origins)))
        return notice(
          "Your browser did not allow " + name + ". Try the switch again.",
          true,
        );
      await send({ type, enabled, target });
      await refresh();
      notice(name + (enabled ? " will now save by itself." : " is off."));
    } catch (err) {
      notice(err.message, true);
    }
  };
}
chrome.storage.onChanged.addListener(refresh);
await refresh();
show();
