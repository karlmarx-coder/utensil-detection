"use strict";
function frame(source, w, h) {
  if (!(w && h)) throw Error("Image or video frame unavailable.");
  const scale = Math.min(1, 1600 / Math.max(w, h)),
    c = node("canvas", "");
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
  return c;
}
function draw(c, boxes) {
  const ctx = c.getContext("2d"),
    font = Math.max(12, Math.round(Math.max(c.width, c.height) / 34));
  ctx.font = "bold " + font + "px sans-serif";
  ctx.lineWidth = Math.max(2, font / 7);
  for (const b of boxes) {
    const label = b.label + " " + (100 * b.score).toFixed(1) + "%",
      width = ctx.measureText(label).width + 8;
    ctx.fillStyle = ctx.strokeStyle =
      { spoon: "#76ebcd", fork: "#ffd05e", knife: "#b6b5ff" }[b.label] || "#9bdcff";
    ctx.strokeRect(b.left, b.top, b.right - b.left, b.bottom - b.top);
    const x = Math.max(0, Math.min(b.left, c.width - width)),
      y = Math.max(0, b.top - font - 6);
    ctx.fillRect(x, y, width, font + 6);
    ctx.fillStyle = "#101c32";
    ctx.fillText(label, x + 4, y + font);
  }
}
let mode = "single",
  stream = null,
  busy = false,
  active = false,
  lastFrame,
  previewId = 0;
const tell = (t) => ($("detectMsg").textContent = t);
function groupFor(id) {
  const group = (id === "all" ? ids : [id]).map((code) =>
    models.find(
      (m) =>
        m.id === code &&
        m.labels?.length === 1 &&
        m.labels[0] === names[code]?.toLowerCase() &&
        m.size === 320,
    ),
  );
  return group.every(Boolean) && new Set(group.map((m) => m.file)).size === group.length ? group : [];
}
function options() {
  const id = $("select").value,
    group = groupFor(id),
    threshold = Number($("slider").value) / 100;
  if (!group.length || !(threshold > 0 && threshold <= 1))
    throw Error("Check your detectors and threshold.");
  return { id, group, threshold };
}
function compare(original, annotated) {
  const pair = node("div");
  pair.className = "pair";
  for (const [label, img, msg] of [
    ["Original input", original, mode === "camera" ? "Start the camera" : "Choose a photo"],
    ["Annotated detection", annotated, "Results appear here"],
  ]) {
    const pane = node("div"),
      area = node("div");
    area.className = "preview";
    area.append(img || msg);
    pane.append(node("strong", label), area);
    pair.append(pane);
  }
  return pair;
}
function resetDetector() {
  previewId++;
  $("files").value = "";
  $("files").multiple = mode === "batch";
  $("chooser").hidden = mode === "camera";
  $("run").textContent = mode === "camera" ? "Start Camera" : "Detect Objects";
  const live = groupFor($("select").value).length > 0 && !!window.ort;
  $("run").disabled = !live;
  $("combinedHelp").hidden = $("select").value !== "all";
  tell(
    !live
      ? "Check your model exports. Run python setup_portal.py and restart Node. Combined mode requires all three models."
      : mode === "camera"
        ? "Save a frame to add it to history."
        : mode === "batch"
          ? "Select up to 12 images. Each result saves automatically."
          : "Results save automatically to History.",
  );
  const card = node("article");
  card.append(compare());
  $("results").replaceChildren(card);
}
$("select").onchange = resetDetector;
for (const button of $("modes").children)
  button.onclick = () => {
    if (busy) return;
    mode = button.dataset.mode;
    for (const b of $("modes").children) b.setAttribute("aria-pressed", b === button);
    resetDetector();
  };
$("slider").oninput = () => ($("percent").value = $("slider").value + "%");
async function readImage(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    !file.size ||
    file.size > 10 * 1024 * 1024
  )
    throw Error("Choose a JPG, PNG or WebP up to 10 MiB.");
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    if (img.naturalWidth * img.naturalHeight > 40000000)
      throw Error("Resize the photo to 40 megapixels or less.");
    return frame(img, img.naturalWidth, img.naturalHeight);
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
$("files").onchange = handle(async () => {
  const list = $("files").files;
  if (!list.length) return resetDetector();
  const id = ++previewId;
  if (list.length > 12) throw Error("Select up to 12 images.");
  $("results").replaceChildren();
  const c = await readImage(list[0]);
  if (id !== previewId) return;
  const card = node("article");
  card.append(compare(c));
  $("results").replaceChildren(card);
  tell(list.length + " selected · Previewing " + list[0].name);
}, "detectMsg");
async function detect(canvas, source, { id, group, threshold }, kind) {
  const { ms, boxes, times, capped } = await Detector.runGroup(canvas, group, threshold);
  const counts = Object.fromEntries(group.map((m) => [m.labels[0], 0]));
  for (const b of boxes) counts[b.label]++;
  const row = { source, model: id, mode: kind, ms, threshold, counts, boxes };
  const result = frame(canvas, canvas.width, canvas.height);
  draw(result, boxes);
  const card = node("article"),
    status = node("small"),
    buttons = node("div");
  buttons.className = "row";
  const details = node("details");
  details.append(node("summary", "Detected boxes (" + boxes.length + ")"), boxTable(boxes));
  if (!boxes.length) card.append(node("h3", "No object detected"));
  card.append(
    node("h3", source),
    compare(canvas, result),
    node(
      "strong",
      title(id) +
        " · " +
        boxes.length +
        " detected · " +
        ms.toFixed(1) +
        " ms inference · " +
        percentage(threshold) +
        " threshold",
    ),
  );
  if (id === "all") {
    const tags = node("div");
    tags.className = "row";
    for (const code of ids) {
      const chip = node(
        "span",
        names[code] + " × " + classCount(row, code) + " · " + times[code].toFixed(1) + " ms",
      );
      chip.className = "tag " + code;
      tags.append(chip);
    }
    card.append(tags);
  }
  if (capped)
    card.append(
      node(
        "p",
        "Showing and saving the 300 highest scoring boxes. Raise the threshold for fewer results.",
      ),
    );
  card.append(details);
  buttons.append(
    action("Download PNG", () =>
      result.toBlob((blob) => download(blob, id + "-" + source.replace(/\.[^.]*$/, "") + "-result.png")),
    ),
  );
  card.append(status, buttons);
  return { card, row, status, buttons };
}
async function save(result) {
  const { row, status, buttons } = result;
  status.textContent = "Saving…";
  try {
    const { id } = await Backend.save(row);
    status.textContent = "Saved to History";
    buttons.append(action("Report Issue", () => inspect({ ...row, id })));
  } catch (e) {
    status.textContent = "Could not save. " + fail(e);
    throw e;
  }
}
async function upload() {
  const files = Array.from($("files").files),
    opts = options();
  if (!files.length || files.length > (mode === "batch" ? 12 : 1))
    throw Error(mode === "batch" ? "Choose 1–12 images." : "Choose one image.");
  $("results").replaceChildren();
  let errors = 0;
  for (const file of files) {
    tell("Processing " + file.name + " · " + title(opts.id));
    let result;
    try {
      result = await detect(await readImage(file), file.name, opts, mode);
      $("results").append(result.card);
      await save(result);
    } catch (e) {
      errors++;
      if (!result) $("results").append(node("p", file.name + " failed. " + fail(e)));
    }
  }
  tell(files.length - errors + " saved · " + errors + " failed.");
  await refresh();
}
function stopCamera() {
  active = false;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $("video").srcObject = null;
  $("stop").hidden = $("snapshot").hidden = true;
}
$("stop").onclick = () => {
  stopCamera();
  tell("Camera stopped.");
};
window.addEventListener("pagehide", stopCamera);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && active) $("stop").click();
});
async function camera() {
  if (!navigator.mediaDevices?.getUserMedia) throw Error("Camera access requires localhost or HTTPS.");
  const v = $("video");
  active = true;
  lastFrame = null;
  $("stop").hidden = false;
  tell("Allow access to the camera.");
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    if (!active) return;
    v.srcObject = stream;
    await v.play();
    tell("Live · Save a frame to add it to History and report issues.");
    while (active) {
      if (stream.getVideoTracks()[0]?.readyState !== "live") throw Error("Camera disconnected.");
      const result = await detect(
        frame(v, v.videoWidth, v.videoHeight),
        "camera_" + Date.now() + ".png",
        options(),
        "camera",
      );
      if (!active) break;
      lastFrame = result;
      $("results").replaceChildren(result.card);
      $("snapshot").hidden = false;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } catch (e) {
    if (active) throw Error("Camera or model failed. " + fail(e));
  } finally {
    stopCamera();
  }
}
$("snapshot").onclick = handle(async () => {
  if (!lastFrame || !active) return;
  const r = lastFrame;
  stopCamera();
  tell("Saving snapshot…");
  await save(r);
  tell("Frame saved. Start Camera to resume.");
  await refresh();
}, "detectMsg");
$("run").onclick = handle(async () => {
  if (busy) return;
  previewId++;
  busy = true;
  $("inputs").disabled = true;
  try {
    if (mode === "camera") await camera();
    else await upload();
  } finally {
    busy = false;
    $("inputs").disabled = false;
  }
}, "detectMsg");
