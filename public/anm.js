// Read-only nurse list. All text is set with textContent, never innerHTML, so names cannot inject markup.
const rows = document.getElementById("rows");
const only = document.getElementById("onlyFlagged");

function cell(text) { const td = document.createElement("td"); td.textContent = text; return td; }

function minutesAgo(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? "just now" : `${m} min ago`;
}

async function load() {
  let list = [];
  try { list = (await (await fetch("/api/records")).json()).records || []; } catch { /* keep the old rows */ }
  const hasRefer = (r) => r.flags.some((f) => f.level === "refer");
  list = list.slice().sort((a, b) => Number(hasRefer(b)) - Number(hasRefer(a)) || (a.saved_at < b.saved_at ? 1 : -1));
  if (only.checked) list = list.filter(hasRefer);
  rows.replaceChildren();
  for (const r of list) {
    const tr = document.createElement("tr");
    if (hasRefer(r)) tr.className = "flagged";
    const flags = document.createElement("td");
    if (!r.flags.length) flags.textContent = "none";
    for (const f of r.flags) { const s = document.createElement("span"); s.className = `pill${f.level === "amber" ? " amber" : ""}`; s.textContent = f.code.replaceAll("_", " ").toLowerCase(); s.title = f.reason; flags.append(s); }
    const rec = r.record;
    tr.append(cell(rec.woman_name), flags, cell(rec.bp_systolic ? `${rec.bp_systolic}/${rec.bp_diastolic}` : "not recorded"), cell(rec.haemoglobin ?? "not recorded"), cell(minutesAgo(r.saved_at)));
    rows.append(tr);
  }
  document.getElementById("tbl").hidden = rows.children.length === 0;
  document.getElementById("empty").hidden = rows.children.length !== 0;
}
only.addEventListener("change", load);
load();
setInterval(load, 5000);
