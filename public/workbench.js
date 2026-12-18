"use strict";
const $ = (id) => document.getElementById(id);
const accountChannel = window.BroadcastChannel ? new BroadcastChannel("utensil-account") : null;
if (accountChannel)
  accountChannel.onmessage = () => {
    stopCamera();
    location.reload();
  };
const node = (tag, text = "") => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
const fail = (e) => e?.message || String(e);
const warn = (t) => {
  $("warning").textContent = t;
  $("warning").hidden = !t;
};
const handle = (fn, place) => async (e) => {
  try {
    await fn(e);
  } catch (err) {
    if (place) $(place).textContent = fail(err);
    else warn(fail(err));
  }
};
function action(title, fn) {
  const b = node("button", title);
  b.type = "button";
  b.onclick = handle(fn);
  return b;
}
const fmt = (n) => Number(n).toLocaleString();
const clock = (t) => new Date(t).toLocaleString();
const percentage = (t) => Math.round(t * 100) + "%";
const localDate = (t) => {
  const d = new Date(t);
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const names = { m1: "Spoon", m2: "Fork", m3: "Knife" };
const ids = Object.keys(names);
const allLabel = "All listed detectors (M1 + M2 + M3)";
const title = (id) =>
  id === "all" ? "M1 + M2 + M3" : ids.includes(id) ? id.toUpperCase() + " · " + names[id] : "Unknown";
const total = (rows) => rows.reduce((s, r) => s + Number(r.total), 0);
const classCount = (r, id) => Number(r.counts?.[names[id].toLowerCase()] ?? 0);
const modelCount = (rows, id) => rows.reduce((n, r) => n + classCount(r, id), 0);
function breakdown(row) {
  return (
    ids
      .filter((id) => row.model === "all" || id === row.model)
      .map((id) => names[id] + " × " + classCount(row, id))
      .join(" · ") || "None"
  );
}
const score = (x, k) => (Number.isFinite(x[k]) && x[k] >= 0 && x[k] <= 1 ? x[k].toFixed(4) : "—");
let profile,
  metrics,
  models = [],
  records = [],
  selected = [],
  register = false,
  activeRun,
  revision = 0;
function table(columns, rows, empty = "No records yet.") {
  if (!rows.length) {
    const msg = node("div", empty);
    msg.className = "empty";
    return msg;
  }
  const box = node("div"),
    t = node("table"),
    h = t.createTHead().insertRow(),
    body = t.createTBody();
  box.className = "table";
  for (const heading of columns) h.append(node("th", heading));
  for (const values of rows) {
    const r = body.insertRow();
    for (const v of values) r.insertCell().append(v instanceof Node ? v : String(v ?? "—"));
  }
  box.append(t);
  return box;
}
function modeAuth(creating) {
  register = creating;
  $("login").setAttribute("aria-pressed", !creating);
  $("register").setAttribute("aria-pressed", creating);
  $("nameLabel").hidden = !creating;
  $("fullName").required = creating;
  $("greeting").textContent = creating ? "Create an account" : "Welcome back";
  $("intro").textContent = creating
    ? "Register to start detecting utensils."
    : "Sign in to your detection workspace.";
  $("submit").textContent = creating ? "Create Account" : "Sign In";
  $("password").autocomplete = creating ? "new-password" : "current-password";
  $("password").placeholder = creating ? "At least 8 characters" : "Enter your password";
  $("password").value = "";
  $("password").type = "password";
  $("reveal").textContent = "Show";
  if (!$("submit").disabled) $("authMessage").textContent = "";
}
$("login").onclick = () => modeAuth(false);
$("register").onclick = () => modeAuth(true);
$("reveal").onclick = () => {
  const p = $("password");
  p.type = p.type === "password" ? "text" : "password";
  $("reveal").textContent = p.type === "text" ? "Hide" : "Show";
};
$("auth").onsubmit = handle(async (e) => {
  e.preventDefault();
  if ($("submit").disabled) return;
  const name = $("fullName").value.trim();
  if (register && !name) throw Error("Please enter your full name.");
  $("submit").disabled = true;
  $("authMessage").textContent = "Connecting…";
  try {
    const ready = await Backend.auth(register, name, $("email").value.trim(), $("password").value);
    if (ready) {
      accountChannel?.postMessage("changed");
      location.replace(location.pathname + "?signedin=" + Date.now());
      return;
    }
    modeAuth(false);
    $("authMessage").textContent = "Check your inbox to confirm your email, then sign in.";
  } finally {
    $("submit").disabled = false;
  }
}, "authMessage");
$("logout").onclick = handle(async () => {
  stopCamera();
  await Backend.logout();
  accountChannel?.postMessage("changed");
  location.replace(location.pathname + "?signedout=" + Date.now());
});
function identity() {
  $("identity").textContent = profile.email;
  $("identity").title = profile.full_name + " · " + profile.email;
  $("identity").append(node("small", profile.role));
  $("manage").hidden = profile.role !== "admin";
}
function route() {
  if (!profile || $("app").hidden) return;
  const links = [...$("menu").children];
  const link = links.find((a) => a.hash === location.hash && !a.hidden) || links[0];
  if (link.hash !== location.hash) history.replaceState(null, "", link.hash);
  if (link.hash !== "#detector") stopCamera();
  for (const a of links) {
    const on = a === link;
    $(a.hash.slice(1)).hidden = !on;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  document.title = link.textContent + " · Utensil Lab";
  if ($("inspect").open) $("inspect").close();
  window.scrollTo(0, 0);
  if (link.hash === "#admin") handle(accounts)();
  if (["#dashboard", "#history", "#analytics"].includes(link.hash)) handle(refresh)();
}
window.addEventListener("hashchange", route);
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
async function init() {
  const type = await Backend.init();
  if (location.search.startsWith("?signed")) history.replaceState(null, "", location.pathname);
  $("database").textContent = type + " · Private detection history";
  $("submit").disabled = false;
  $("authMessage").textContent = "";
  profile = await Backend.me();
  if (!profile) return;
  identity();
  [models, metrics] = await Promise.all([Backend.json("/api/models"), Backend.json("/metrics.json")]);
  if (window.ort) {
    ort.env.wasm.wasmPaths = "/vendor/";
    ort.env.wasm.numThreads = 1;
  }
  for (const id of ids) {
    for (const key of ["select", "filter"]) $(key).add(new Option(title(id), id));
    for (const key of ["byClass", "classType"]) $(key).add(new Option(names[id], id));
  }
  $("select").add(new Option(allLabel, "all"));
  $("filter").add(new Option("Combined runs (M1 + M2 + M3)", "all"));
  if (ids.every((id) => models.some((m) => m.id === id))) $("select").value = "all";
  const repo = ""; // Set to your public GitHub source URL when publishing.
  if (repo) {
    $("source").href = repo;
    $("source").hidden = false;
  }
  renderModels();
  resetDetector();
  $("gate").hidden = true;
  $("app").hidden = false;
  route();
}
function renderModels() {
  const scores = [];
  for (const id of ids) {
    const x = metrics[id],
      name = names[id],
      ready = models.some((m) => m.id === id);
    const card = node("article");
    card.className = "model";
    const tag = node("span", id.toUpperCase());
    tag.className = "tag " + id;
    card.append(
      node("small", ready ? "ONNX registered" : "Export needed"),
      tag,
      node("h3", name + " detector"),
    );
    const summary = card.cloneNode(true);
    summary.append(
      node("p", "YOLOv8 · " + name.toLowerCase() + " · Class ID 0"),
      node("strong", "mAP@0.50  " + (score(x, "map50") === "—" ? "pending" : score(x, "map50"))),
    );
    const go = node("a", "Open " + name.toLowerCase() + " detector →");
    go.href = "#detector";
    go.onclick = () => {
      if (!busy) {
        $("select").value = id;
        resetDetector();
      }
    };
    summary.append(node("br"), go);
    $("catalog").append(summary);
    function line(label, value) {
      const p = node("p");
      p.append(node("strong", label + "  "), value);
      card.append(p);
    }
    line("Class", name.toLowerCase() + " · Original ID " + ids.indexOf(id) + " → local ID 0");
    line("Architecture", "Single-class YOLOv8 · 20 logged epochs · 320 × 320 ONNX FP32 export");
    line("Dataset", x.dataset + " · " + x.test_images + " test images");
    line("Training", x.positive[0] + " images with target · " + x.boxes[0] + " boxes");
    line("Validation", x.positive[1] + " images with target · " + x.boxes[1] + " boxes");
    line(
      "Limitations",
      x.limitations + (id === "m2" ? " Only 11 validation images contain a fork." : ""),
    );
    card.append(node("small", x.checkpoint));
    $("details").append(card);
    scores.push([
      id.toUpperCase(),
      name,
      ...["precision", "recall", "f1", "map50", "map50_95"].map((k) => score(x, k)),
    ]);
    const info = node("p", title(id) + " · " + x.evaluation);
    if (x.matrix && /^\/[\w/-]+\.png$/.test(x.matrix)) {
      const link = node("a", " View confusion matrix");
      link.href = x.matrix;
      info.append(link);
    }
    $("evidence").append(info);
  }
  $("scores").append(
    table(
      ["Model", "Target class", "Precision", "Recall", "F1-score", "mAP@0.50", "mAP@0.50–0.95"],
      scores,
    ),
  );
}
function dashboard() {
  const panels = [
    ["Total saved runs", fmt(records.length)],
    ["Total objects detected", fmt(total(records))],
    ["Class breakdown", null],
  ];
  $("stats").replaceChildren();
  for (const [label, v] of panels) {
    const el = node("article");
    el.append(node("small", label));
    const value = node("div", v || "");
    value.className = v ? "stat" : "breakdown";
    if (!v)
      for (const id of ids) {
        const item = node("span");
        item.append(node("b", fmt(modelCount(records, id))), node("small", names[id]));
        value.append(item);
      }
    el.append(value);
    $("stats").append(el);
  }
  $("recent").replaceChildren(
    table(
      ["Date / time", "Image", "Model", "Objects", "Inference"],
      records
        .slice(0, 4)
        .map((r) => [clock(r.created_at), r.source, title(r.model), r.total, r.ms.toFixed(1) + " ms"]),
      "Your first saved detection will appear here.",
    ),
  );
}
async function refresh() {
  const rev = ++revision;
  const current = await Backend.me();
  if (!current || current.id !== profile?.id) {
    location.reload();
    return;
  }
  if (current.role !== profile.role) {
    profile = current;
    identity();
  }
  const rows = await Backend.runs();
  if (rev !== revision) return;
  records = rows;
  dashboard();
  renderHistory();
  analytics();
}
$("reload").onclick = handle(async () => {
  warn("");
  profile = await Backend.me();
  if (!profile) return location.reload();
  identity();
  route();
});
function renderHistory() {
  const q = $("search").value.toLowerCase().trim(),
    m = $("filter").value,
    c = $("byClass").value,
    day = $("day").value;
  selected = records.filter(
    (r) =>
      (!m || r.model === m) &&
      (!day || day === localDate(r.created_at)) &&
      (!c || (c === "empty" ? r.total === 0 : classCount(r, c) > 0)) &&
      [r.id, r.source, title(r.model), ...ids.filter((i) => classCount(r, i) > 0).map((i) => names[i])]
        .join(" ")
        .toLowerCase()
        .includes(q),
  );
  $("summary").textContent =
    selected.length + " matching runs · " + total(selected) + " objects" + (day ? " · " + day : "");
  $("csv").disabled = $("pdf").disabled = !selected.length;
  $("historyRows").replaceChildren(
    table(
      ["Date / time", "Model", "Mode", "Image", "Threshold", "Counts", "Time (ms)", "Actions"],
      selected.map((r) => [
        clock(r.created_at),
        title(r.model),
        r.mode,
        r.source,
        percentage(r.threshold),
        r.total ? breakdown(r) : "None",
        r.ms.toFixed(1),
        action("Inspect / Feedback", () => inspect(r)),
      ]),
      "No matching detections. Run a detector or adjust your filters.",
    ),
  );
}
$("filters").oninput = renderHistory;
$("filters").onsubmit = (e) => {
  e.preventDefault();
  renderHistory();
};
$("filters").onreset = () => setTimeout(renderHistory, 0);
function download(blob, name) {
  if (!blob) return warn("Download failed. Try a smaller image.");
  const a = node("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$("pdf").onclick = () => window.print();
$("csv").onclick = () => {
  const rows = [
    [
      "id",
      "timestamp_UTC",
      "file",
      "model",
      "mode",
      "threshold",
      "inference_ms",
      "total",
      "class_counts",
    ],
  ];
  for (const r of selected)
    rows.push([
      r.id,
      r.created_at,
      r.source,
      title(r.model),
      r.mode,
      r.threshold,
      r.ms,
      r.total,
      JSON.stringify(r.counts),
    ]);
  const quote = (v) => {
    let s = String(v);
    if (/^\s*[=+@-]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  download(
    new Blob([rows.map((r) => r.map(quote).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }),
    "history.csv",
  );
};
function analytics() {
  const id = $("classType").value,
    days = Number($("period").value),
    start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - days + 1);
  const rows = records.filter(
    (r) => (!id || r.model === id || r.model === "all") && (!days || new Date(r.created_at) >= start),
  );
  const mean = rows.length ? (rows.reduce((v, r) => v + r.ms, 0) / rows.length).toFixed(1) + " ms" : "—";
  $("totals").textContent =
    rows.length +
    " saved runs · " +
    (id ? modelCount(rows, id) : total(rows)) +
    " objects · Average full run time " +
    mean;
  const bar = node("div");
  bar.className = "barChart";
  const values = ids.map((i) => (id && id !== i ? 0 : modelCount(rows, i))),
    high = Math.max(1, ...values);
  ids.forEach((k, i) => {
    if (id && k !== id) return;
    const col = node("div");
    col.style.height = (values[i] / high) * 85 + "%";
    col.style.background = ["#09836e", "#d29328", "#7769c9"][i];
    col.append(node("b", fmt(values[i])), node("span", names[k]));
    bar.append(col);
  });
  $("bars").replaceChildren(bar);
  const daily = new Map();
  for (const r of rows) {
    const date = localDate(r.created_at);
    daily.set(date, (daily.get(date) || 0) + (id ? classCount(r, id) : r.total));
  }
  const dates = [...daily.keys()].sort();
  if (!dates.length) {
    $("trend").replaceChildren(node("p", "Save a detection to see your daily totals."));
    return;
  }
  const svg = (type, attrs, text = "") => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", type);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.textContent = text;
    return el;
  };
  const chart = svg("svg", {
    viewBox: "0 0 450 200",
    role: "img",
    "aria-label": "Object counts on days with saved runs",
  });
  const max = Math.max(1, ...daily.values()),
    first = Date.parse(dates[0]),
    span = Date.parse(dates.at(-1)) - first;
  const points = dates.map((d) => [
    span ? 48 + (350 * (Date.parse(d) - first)) / span : 225,
    158 - (125 * daily.get(d)) / max,
  ]);
  for (const y of [33, 95.5, 158])
    chart.append(svg("path", { d: "M43 " + y + "H414", stroke: "#d2e2de" }));
  chart.append(
    svg("polyline", { points: points.join(" "), fill: "none", stroke: "#087967", "stroke-width": 3 }),
  );
  points.forEach(([cx, cy], i) => {
    const d = dates[i],
      dot = svg("circle", { cx, cy, r: 4, fill: "#087967" });
    dot.append(svg("title", {}, d + " · " + daily.get(d)));
    chart.append(dot);
    if (i === 0 || i === points.length - 1) {
      const align = span ? (i === 0 ? "start" : "end") : "middle";
      chart.append(
        svg("text", { x: cx, y: 187, "text-anchor": align, fill: "#486067" }, d),
        svg("text", { x: cx, y: cy - 12, "text-anchor": align, fill: "#132f35" }, daily.get(d)),
      );
    }
  });
  const list = node("details");
  list.append(
    node("summary", "View recorded days"),
    table(
      ["Date", "Objects"],
      dates.map((d) => [d, daily.get(d)]),
    ),
  );
  $("trend").replaceChildren(chart, list);
}
$("period").onchange = $("classType").onchange = analytics;
function boxTable(boxes) {
  return table(
    ["Model", "Label", "Confidence", "Left", "Top", "Right", "Bottom"],
    boxes.map((b) => [
      (b.modelId || ids.find((i) => names[i].toLowerCase() === b.label) || "—").toUpperCase(),
      b.label,
      percentage(b.score),
      ...[b.left, b.top, b.right, b.bottom].map(Math.round),
    ]),
    "No object detected at this threshold.",
  );
}
async function notes(id) {
  const comments = await Backend.notes(id);
  if (activeRun === id)
    $("notes").replaceChildren(
      ...comments.map((n) => node("p", clock(n.created_at) + " · " + n.issue + " — " + n.note)),
    );
}
async function inspect(r) {
  activeRun = r.id;
  $("feedbackForm").reset();
  $("feedbackMsg").textContent = "";
  $("notes").replaceChildren();
  $("inspection").replaceChildren(
    node("strong", r.source),
    node(
      "p",
      title(r.model) +
        " · " +
        r.boxes.length +
        " objects · " +
        percentage(r.threshold) +
        " threshold · " +
        r.ms.toFixed(1) +
        " ms",
    ),
    node("p", breakdown(r)),
    node("small", "Record " + r.id + " · Box coordinates in pixels"),
    boxTable(r.boxes),
  );
  $("inspect").showModal();
  $("inspect").scrollTop = 0;
  try {
    await notes(r.id);
  } catch (e) {
    $("feedbackMsg").textContent = fail(e);
  }
}
$("close").onclick = () => $("inspect").close();
$("feedbackForm").onsubmit = handle(async (e) => {
  e.preventDefault();
  const note = $("note").value.trim(),
    id = activeRun;
  if (!note) throw Error("Enter a description of the issue.");
  $("send").disabled = true;
  try {
    await Backend.report({ run_id: id, note, issue: $("issue").value });
    if (activeRun === id) {
      $("feedbackMsg").textContent = "Feedback saved.";
      $("note").value = "";
      await notes(id);
    }
  } finally {
    $("send").disabled = false;
  }
}, "feedbackMsg");
async function accounts() {
  $("accounts").replaceChildren();
  $("feedback").replaceChildren();
  const me = await Backend.me();
  if (!me || me.id !== profile.id || me.role !== "admin") {
    location.reload();
    return;
  }
  const [users, feedback] = await Promise.all([Backend.users(), Backend.feedback()]);
  const rows = users.map((u) => {
    const ops = node("div"),
      role = u.role === "admin" ? "user" : "admin";
    if (u.id === profile.id) ops.textContent = "Your account";
    else {
      if (u.active)
        ops.append(
          action("Set as " + role, async () => {
            if (confirm("Set " + u.email + " as " + role + "?")) {
              await Backend.role({ target: u.id, new_role: role });
              await accounts();
            }
          }),
        );
      if (u.role === "user")
        ops.append(
          action(u.active ? "Pause" : "Restore", async () => {
            if (confirm((u.active ? "Pause " : "Restore ") + u.email + "?")) {
              await Backend.access({ target: u.id, enabled: !u.active });
              await accounts();
            }
          }),
        );
    }
    return [u.full_name, u.email, u.role, u.active ? "Active" : "Paused", ops];
  });
  $("accounts").append(table(["Name", "Email", "Role", "Status", "Action"], rows));
  $("feedback").append(
    table(
      ["Date", "Record ID", "Issue", "Notes"],
      feedback.map((f) => [clock(f.created_at), f.run_id, f.issue, f.note]),
      "No feedback submitted yet.",
    ),
  );
}
window.addEventListener("DOMContentLoaded", handle(init, "authMessage"));
