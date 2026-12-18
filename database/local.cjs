// Local-only account store. Vercel uses Supabase and never loads this module.
"use strict";
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const derive = require("node:util").promisify(crypto.scrypt);
const uuid = crypto.randomUUID;
const folder = path.join(__dirname, "..", ".local");
fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(path.join(folder, "utensils.sqlite"));
db.exec(`
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS profiles(
 id TEXT PRIMARY KEY, full_name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
 salt TEXT NOT NULL, digest BLOB NOT NULL, role TEXT CHECK(role IN ('user','admin')),
 active INTEGER DEFAULT 1, joined_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
 digest TEXT PRIMARY KEY, owner TEXT REFERENCES profiles(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS runs(
 id TEXT PRIMARY KEY, owner TEXT REFERENCES profiles(id), created_at TEXT NOT NULL,
 source TEXT, model TEXT, mode TEXT, threshold REAL, ms REAL, boxes TEXT, counts TEXT,
 total INTEGER GENERATED ALWAYS AS (json_array_length(boxes)) STORED, UNIQUE(id,owner));
CREATE INDEX IF NOT EXISTS by_owner ON runs(owner,created_at DESC);
CREATE TABLE IF NOT EXISTS feedback(
 id TEXT PRIMARY KEY, owner TEXT, run_id TEXT, issue TEXT, note TEXT, created_at TEXT,
 FOREIGN KEY(run_id,owner) REFERENCES runs(id,owner));
`);
const fields = "id,full_name,email,role,active,joined_at";
const stamp = () => new Date().toISOString();
const hash = (v) => crypto.createHash("sha256").update(v).digest("hex");
const key = (pw, salt) => derive(pw, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
const valid = (condition, msg = "Invalid input.", code = 400) => {
  if (!condition) throw Object.assign(Error(msg), { codeHTTP: code });
};
const clean = (s, n) => {
  valid(typeof s === "string" && s.trim().length > 0 && s.length <= n);
  return s.trim();
};
const between = (n, hi) => Number.isFinite(n) && n >= 0 && n <= hi;
const failures = new Map();
module.exports = async function local(req, res, op) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  const send = (value, status = 200) => {
    res.statusCode = status;
    res.end(JSON.stringify(value));
  };
  try {
    valid(
      req.method === "POST" &&
        req.headers["content-type"]?.split(";")[0] === "application/json" &&
        req.headers.origin === "http://" + req.headers.host,
      "Open this page on localhost.",
      403,
    );
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      valid(raw.length < 160000, "Request too large.", 413);
    }
    const d = JSON.parse(raw);
    valid(d && typeof d === "object");
    const sid = hash(/(?:^|; *)utensil=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1] || "");
    const cookie = (token, age) =>
      res.setHeader(
        "Set-Cookie",
        "utensil=" + token + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + age,
      );
    db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
    if (op === "logout") {
      db.prepare("DELETE FROM sessions WHERE digest=?").run(sid);
      cookie("", 0);
      return send(true);
    }
    if (op === "register" || op === "login") {
      const email = clean(d.email, 254).toLowerCase();
      valid(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Enter a valid email address.");
      valid(
        typeof d.password === "string" && d.password.length >= 8 && d.password.length <= 128,
        "Use 8 to 128 characters for the password.",
      );
      const recent = (failures.get(email) || []).filter((t) => Date.now() - t < 60000);
      valid(recent.length < 6, "Wait one minute before trying again.", 429);
      recent.push(Date.now());
      failures.set(email, recent);
      let p = db.prepare("SELECT * FROM profiles WHERE email=?").get(email);
      if (op === "register") {
        const name = clean(d.full_name, 80);
        valid(!p, "This email is already registered. Choose Login.", 409);
        const salt = crypto.randomBytes(16).toString("hex"),
          digest = await key(d.password, salt);
        const saved = db
          .prepare(
            `INSERT OR IGNORE INTO profiles(id,full_name,email,salt,digest,role,joined_at)
          VALUES(?,?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM profiles) THEN 'user' ELSE 'admin' END,?)`,
          )
          .run(uuid(), name, email, salt, digest, stamp());
        valid(saved.changes, "This email is already registered. Choose Login.", 409);
        p = db.prepare("SELECT * FROM profiles WHERE email=?").get(email);
      } else {
        const test = await key(d.password, p?.salt || "unknown");
        valid(p && crypto.timingSafeEqual(p.digest, test), "Incorrect email or password.", 401);
      }
      valid(p.active, "Account paused. Contact the administrator.", 403);
      failures.delete(email);
      const token = crypto.randomBytes(32).toString("hex");
      db.prepare("DELETE FROM sessions WHERE digest=?").run(sid);
      db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash(token), p.id, Date.now() + 86400000);
      cookie(token, 86400);
      return send(true);
    }
    const me = db
      .prepare(
        "SELECT " +
          fields +
          " FROM profiles WHERE id=(SELECT owner FROM sessions WHERE digest=?) AND active=1",
      )
      .get(sid);
    if (op === "me") return send(me || null);
    valid(me, "Please sign in again.", 401);
    if (op === "runs")
      return send(
        db
          .prepare("SELECT * FROM runs WHERE owner=? ORDER BY created_at DESC")
          .all(me.id)
          .map((r) => ({ ...r, boxes: JSON.parse(r.boxes), counts: JSON.parse(r.counts) })),
      );
    if (op === "save") {
      const labels = new Map([
        ["m1", ["spoon"]],
        ["m2", ["fork"]],
        ["m3", ["knife"]],
        ["all", ["spoon", "fork", "knife"]],
      ]).get(d.model);
      valid(
        labels &&
          ["single", "batch", "camera"].includes(d.mode) &&
          between(d.ms, 3600000) &&
          between(d.threshold, 1) &&
          d.threshold > 0,
      );
      valid(
        Array.isArray(d.boxes) &&
          d.boxes.length <= 300 &&
          d.boxes.every(
            (b) =>
              b &&
              labels.includes(b.label) &&
              between(b.score, 1) &&
              ["left", "right", "bottom", "top"].every((k) => between(b[k], 1600)) &&
              b.right > b.left &&
              b.bottom > b.top,
          ),
        "Check model output.",
      );
      const counts = Object.fromEntries(labels.map((label) => [label, 0]));
      for (const b of d.boxes) counts[b.label]++;
      const id = uuid();
      db.prepare(
        "INSERT INTO runs(id,owner,created_at,source,model,mode,threshold,ms,boxes,counts) VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        id,
        me.id,
        stamp(),
        clean(d.source, 300),
        d.model,
        d.mode,
        d.threshold,
        d.ms,
        JSON.stringify(d.boxes),
        JSON.stringify(counts),
      );
      return send({ id });
    }
    if (op === "report") {
      const id = clean(d.run_id, 40);
      valid(
        db.prepare("SELECT 1 FROM runs WHERE owner=? AND id=?").get(me.id, id),
        "Record unavailable.",
        403,
      );
      db.prepare("INSERT INTO feedback VALUES(?,?,?,?,?,?)").run(
        uuid(),
        me.id,
        id,
        clean(d.issue, 70),
        clean(d.note, 500),
        stamp(),
      );
      return send(true);
    }
    if (op === "notes")
      return send(
        db
          .prepare("SELECT * FROM feedback WHERE owner=? AND run_id=? ORDER BY created_at DESC")
          .all(me.id, clean(d.run_id, 40)),
      );
    valid(me.role === "admin", "Administrator required.", 403);
    if (op === "users")
      return send(db.prepare("SELECT " + fields + " FROM profiles ORDER BY joined_at").all());
    if (op === "feedback")
      return send(db.prepare("SELECT * FROM feedback ORDER BY created_at DESC").all());
    valid(me.id !== d.target, "You cannot edit your own role.", 403);
    if (op === "role") {
      valid(["admin", "user"].includes(d.new_role));
      valid(
        db
          .prepare("UPDATE profiles SET role=? WHERE id=? AND active=1")
          .run(d.new_role, clean(d.target, 40)).changes,
      );
      return send(true);
    }
    if (op === "access") {
      valid(typeof d.enabled === "boolean");
      valid(
        db
          .prepare("UPDATE profiles SET active=? WHERE id=? AND role='user'")
          .run(Number(d.enabled), clean(d.target, 40)).changes,
      );
      db.prepare("DELETE FROM sessions WHERE owner=?").run(d.target);
      return send(true);
    }
    return send({ error: "Unknown action" }, 404);
  } catch (e) {
    send(
      {
        error: e.codeHTTP
          ? e.message
          : e instanceof SyntaxError
            ? "Invalid JSON."
            : "Local database request failed.",
      },
      e.codeHTTP || (e instanceof SyntaxError ? 400 : 500),
    );
  }
};
