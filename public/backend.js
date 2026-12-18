"use strict";
const Backend = (() => {
  let local = false,
    db;
  async function json(url, opts = {}) {
    const response = await fetch(url, { cache: "no-store", ...opts });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Request failed.");
    return data;
  }
  const post = (op, data = {}) =>
    json("/local/" + op, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  async function unwrap(request) {
    const { data, error } = await request;
    if (error) throw Error(error.message);
    return data;
  }
  async function init() {
    const cfg = await json("/api/config");
    local = cfg.local === true && ["localhost", "127.0.0.1"].includes(location.hostname);
    if (local) return "Local SQLite";
    if (!cfg.key || !cfg.url) throw Error("Configure Supabase to sign in.");
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/vendor/supabase.js";
      s.onload = resolve;
      s.onerror = () => reject(Error("Could not load the Supabase client."));
      document.head.append(s);
    });
    db = window.supabase.createClient(cfg.url, cfg.key);
    return "Supabase";
  }
  async function me() {
    if (local) return post("me");
    const { session } = await unwrap(db.auth.getSession());
    if (!session) return null;
    const { user } = await unwrap(db.auth.getUser());
    const profile = await unwrap(db.from("profiles").select("*").eq("id", user.id).single());
    if (!profile.active) {
      await logout();
      throw Error("Account paused. Contact the administrator.");
    }
    return profile;
  }
  async function auth(register, full_name, email, password) {
    if (local) return post(register ? "register" : "login", { full_name, email, password });
    const result = await unwrap(
      register
        ? db.auth.signUp({ email, password, options: { data: { full_name } } })
        : db.auth.signInWithPassword({ email, password }),
    );
    return Boolean(result.session);
  }
  const logout = () => (local ? post("logout") : unwrap(db.auth.signOut({ scope: "local" })));
  async function list(op, table, sort, run_id) {
    if (local) return post(op, { run_id });
    const rows = [];
    for (;;) {
      let q = db
        .from(table)
        .select("*")
        .order(sort, { ascending: sort === "joined_at" })
        .order("id");
      if (run_id) q = q.eq("run_id", run_id);
      const page = await unwrap(q.range(rows.length, rows.length + 199));
      if (!page.length) return rows;
      rows.push(...page);
    }
  }
  return {
    init,
    me,
    auth,
    logout,
    json,
    runs: () => list("runs", "runs", "created_at"),
    users: () => list("users", "profiles", "joined_at"),
    feedback: () => list("feedback", "feedback", "created_at"),
    notes: (id) => list("notes", "feedback", "created_at", id),
    save: (row) =>
      local ? post("save", row) : unwrap(db.from("runs").insert(row).select("id").single()),
    report: (row) => (local ? post("report", row) : unwrap(db.from("feedback").insert(row))),
    role: (d) => (local ? post("role", d) : unwrap(db.rpc("set_exam_role", d))),
    access: (d) => (local ? post("access", d) : unwrap(db.rpc("set_exam_access", d))),
  };
})();
