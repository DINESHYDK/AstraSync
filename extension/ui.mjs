// Quick verdict pills backed by a native select, which stays the source of truth.
const quick = [
  ["Accepted", "Accepted"],
  ["Wrong answer", "Wrong"],
  ["Time limit", "TLE"],
];
export function tone(verdict) {
  if (verdict === "Accepted") return "";
  if (["Time limit", "Memory limit"].includes(verdict)) return "warn";
  if (["Wrong answer", "Runtime error", "Compile error"].includes(verdict))
    return "err";
  return "muted";
}
export function dot(verdict) {
  const mark = document.createElement("span");
  mark.className = "dot " + tone(verdict);
  return mark;
}
export function verdictPills(select) {
  const more = select.closest(".more");
  const label = more.querySelector("span");
  const pills = quick.map(([value, text]) => {
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "pill";
    pill.title = value;
    pill.append(dot(value), text);
    pill.onclick = () => {
      select.value = value;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      sync();
    };
    more.before(pill);
    return pill;
  });
  function sync() {
    pills.forEach((pill, i) =>
      pill.setAttribute("aria-pressed", String(select.value === quick[i][0])),
    );
    const other = select.value && !quick.some(([v]) => v === select.value);
    label.textContent = other ? select.value : "More…";
    more.classList.toggle("active", !!other);
  }
  select.addEventListener("input", sync);
  select.addEventListener("change", sync);
  select.form?.addEventListener("reset", () => setTimeout(sync));
  sync();
  return sync;
}
