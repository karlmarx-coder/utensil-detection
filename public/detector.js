// Adapted from the course kit. Canvas input, cached session and session timing.
"use strict";

const Detector = (() => {
  function prepare(photo, size) {
    const w = photo.width;
    const h = photo.height;
    const scale = Math.min(size / w, size / h);
    const dw = Math.max(1, Math.round(w * scale));
    const dh = Math.max(1, Math.round(h * scale));
    const left = Math.floor((size - dw) / 2);
    const top = Math.floor((size - dh) / 2);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "rgb(114,114,114)";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(photo, left, top, dw, dh);
    const rgba = ctx.getImageData(0, 0, size, size).data;
    const plane = size * size;
    const rgb = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      rgb[i] = rgba[4 * i] / 255;
      rgb[plane + i] = rgba[4 * i + 1] / 255;
      rgb[2 * plane + i] = rgba[4 * i + 2] / 255;
    }
    return {
      tensor: new ort.Tensor("float32", rgb, [1, 3, size, size]),
      left,
      top,
      sx: dw / w,
      sy: dh / h,
      w,
      h,
    };
  }

  function overlap(a, b) {
    const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const intersection = width * height;
    const area = (box) => (box.right - box.left) * (box.bottom - box.top);
    return intersection / (area(a) + area(b) - intersection || 1);
  }

  function decode(output, model, frame, confidence) {
    const [batch, channels, count] = output.dims;
    if (output.dims.length !== 3 || batch !== 1 || channels !== 4 + model.labels.length) {
      throw new Error("Output shape and label count differ. Export with the lab script.");
    }
    const data = output.data;
    const candidates = [];
    const limit = (n, max) => Math.max(0, Math.min(n, max));
    for (let i = 0; i < count; i++) {
      let cls = 0;
      for (let j = 1; j < model.labels.length; j++) {
        if (data[(4 + j) * count + i] > data[(4 + cls) * count + i]) cls = j;
      }
      const score = data[(4 + cls) * count + i];
      if (!(score >= confidence)) continue;
      const cx = data[i],
        cy = data[count + i],
        w = data[2 * count + i],
        h = data[3 * count + i];
      const left = limit((cx - w / 2 - frame.left) / frame.sx, frame.w);
      const right = limit((cx + w / 2 - frame.left) / frame.sx, frame.w);
      const top = limit((cy - h / 2 - frame.top) / frame.sy, frame.h);
      const bottom = limit((cy + h / 2 - frame.top) / frame.sy, frame.h);
      if (right > left && bottom > top) {
        candidates.push({
          left,
          top,
          right,
          bottom,
          cls,
          score,
          label: model.labels[cls],
          model: model.title,
        });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const kept = [];
    for (const box of candidates) {
      if (!kept.some((other) => other.cls === box.cls && overlap(other, box) > 0.45)) kept.push(box);
      if (kept.length >= 300) break;
    }
    return kept;
  }

  // Keep each session warm for live video. A single frame is preprocessed once.
  const sessions = new Map();
  async function runGroup(photo, group, confidence) {
    if (!group.length || group.some((m) => m.size !== group[0].size))
      throw Error("Check model registry and input sizes.");
    const prepared = prepare(photo, group[0].size);
    const predictions = [],
      times = {};
    try {
      for (const model of group) {
        let result;
        try {
          let session = sessions.get(model.file);
          if (!session) {
            session = await ort.InferenceSession.create(model.file, { executionProviders: ["wasm"] });
            sessions.set(model.file, session);
          }
          const start = performance.now();
          result = await session.run({ [session.inputNames[0]]: prepared.tensor });
          times[model.id] = performance.now() - start;
          // Each network has its own class 0. Suppression stays within that network.
          const boxes = decode(result[session.outputNames[0]], model, prepared, confidence);
          for (const box of boxes) predictions.push({ ...box, modelId: model.id });
        } catch (e) {
          throw Error(model.title + " detector failed. " + (e.message || e));
        } finally {
          if (result) Object.values(result).forEach((t) => t.dispose());
        }
      }
      predictions.sort((a, b) => b.score - a.score);
      // Use the same per-record limit as the existing SQLite and cloud database.
      return {
        ms: Object.values(times).reduce((a, b) => a + b, 0),
        times,
        boxes: predictions.slice(0, 300),
        capped: predictions.length > 300,
      };
    } finally {
      prepared.tensor.dispose();
    }
  }
  const run = (photo, model, confidence) => runGroup(photo, [model], confidence);
  return { run, runGroup };
})();
