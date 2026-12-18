const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const models = require("./api/models.js");

const envFile = path.join(__dirname, ".env.local");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const local =
  !process.env.SUPABASE_URL && !process.env.SUPABASE_PUBLISHABLE_KEY
    ? require("./database/local.cjs")
    : null;
const publicDir = path.join(__dirname, "public");
const types = {
  ".svg": "image/svg+xml",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".json": "application/json",
  ".txt": "text/plain",
};

const server = http.createServer((req, res) => {
  if (!["localhost:" + port, "127.0.0.1:" + port].includes(req.headers.host))
    return res.writeHead(403).end();
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  let url;
  try {
    url = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (local && url.startsWith("/local/")) return local(req, res, url.slice(7));
  if (url === "/api/config" && local) {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ local: true }));
  }
  if (url === "/api/config") return require("./api/config.js")(req, res);
  if (url === "/api/models") return models(req, res);
  if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
  const file = path.resolve(publicDir, "." + (url === "/" ? "/index.html" : url));
  if (!file.startsWith(publicDir + path.sep)) return res.writeHead(404).end();
  fs.stat(file, (error, stats) => {
    if (error || !stats.isFile()) return res.writeHead(404).end("File not found");
    res.writeHead(200, {
      "Content-Type": types[path.extname(file)] || "application/octet-stream",
      "Content-Length": stats.size,
      "Cache-Control": "no-cache",
    });
    if (req.method === "HEAD") return res.end();
    const stream = fs.createReadStream(file);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  });
});
const port = Number(process.env.PORT || 3000);
server.listen(port, "127.0.0.1", () => console.log("Utensil Lab: http://localhost:" + port));
