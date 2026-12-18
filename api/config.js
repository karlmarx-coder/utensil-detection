// Only public browser configuration belongs here.
module.exports = function config(req, res) {
  const url = process.env.SUPABASE_URL || "",
    key = process.env.SUPABASE_PUBLISHABLE_KEY || "";
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  if (!url.startsWith("https://") || !key.startsWith("sb_publishable_")) {
    res.statusCode = 503;
    return res.end(
      JSON.stringify({ error: "Set the Supabase URL and publishable key. Restart or redeploy." }),
    );
  }
  res.end(JSON.stringify({ url, key }));
};
