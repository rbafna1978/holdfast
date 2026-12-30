// Serves everything in dist/ on this machine, with the headers from each vercel.json. Bookings are kept in memory, or on
// Neon with HOLDFAST_STORE=neon (reads DATABASE_URL, or .env.local).
// Usage: npm run dev
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { makeHandler } from "../partners/handler.js";
import { memoryStore } from "../kit/store-memory.js";
import { sqlStore } from "../kit/store-sql.js";
import { memoryPlans, sqlPlans } from "../kit/sweep.js";
import { neon } from "@neondatabase/serverless";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

function serve(name, url, api) {
  const { port, hostname } = new URL(url), pub = `dist/${name}/public`, { headers: rules = [] } = JSON.parse(readFileSync(`dist/${name}/vercel.json`, "utf8")), log = [];
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, url);
    try {
      if (api[pathname]) {
        // The tests ask for a slow network by user agent: each site then takes its own time to allow a request.
        const slow = req.method === "OPTIONS" && /slow-preflight/.test(req.headers["user-agent"]); if (slow) { res.setHeader("Access-Control-Max-Age", "0"); await new Promise(r => setTimeout(r, (port % 10 - 1) * 200)); }
        let body = ""; for await (const c of req) body += c; log.push({ path: req.url, origin: req.headers.origin, body });
        const r = await api[pathname](new Request(new URL(req.url, url), { method: req.method, headers: Object.entries(req.headers).filter(([k]) => !["connection", "content-length", "transfer-encoding"].includes(k)), ...(body && { body }) }));
        res.writeHead(r.status, Object.fromEntries(r.headers)); if (r.body) for await (const c of r.body) res.write(c); return res.end();
      }
      const path = normalize(pathname.endsWith("/") ? `${pathname}index.html` : decodeURIComponent(pathname)), data = await readFile(join(pub, path));
      const extra = rules.filter(r => r.source === pathname).flatMap(r => r.headers.map(h => [h.key, h.value]));
      res.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream", "Cache-Control": "no-store", ...Object.fromEntries(extra) }); res.end(data);
    } catch (e) { if (!res.headersSent) res.writeHead(["ENOENT", "EISDIR"].includes(e.code) ? 404 : 500); res.end(); if (e.code !== "ENOENT") console.error(e); }
  });
  return new Promise((ok, no) => server.once("error", no).listen(port, hostname, () => ok({ url, log, close: () => { server.closeAllConnections(); return new Promise(r => server.close(r)); } })));
}

// Returns { [name]: { url, log, close } }.
export async function start() {
  const origins = JSON.parse(readFileSync("origins.json", "utf8")).local, out = {};
  const onNeon = process.env.HOLDFAST_STORE === "neon"; if (onNeon && existsSync(".env.local")) process.loadEnvFile(".env.local");
  const sql = onNeon && neon(process.env.DATABASE_URL), plans = sql ? sqlPlans(sql) : memoryPlans();
  for (const [name, url] of Object.entries(origins)) {
    if (!existsSync(`dist/${name}`)) continue;
    if (name === "site") { const { plansApi } = await import(pathToFileURL("dist/site/plans-api.js")), { SITES } = await import(pathToFileURL("dist/site/config.js")), api = plansApi({ store: plans, sites: SITES, secret: "local" }); out[name] = { plans, ...await serve(name, url, { "/api/llm/chat/completions": (await import(pathToFileURL("dist/site/api/llm.js"))).POST, "/api/plans": api.plans, "/api/sweep": api.sweep }) }; continue; }
    out[name] = await serve(name, url, { "/mcp": makeHandler({ site: JSON.parse(readFileSync(`partners/data/${name}.json`, "utf8")), caller: origins.site, store: sql ? sqlStore(sql, name) : memoryStore() }) });
  }
  return out;
}
if (import.meta.main) console.log(Object.values(await start()).map(s => s.url).join("\n"));
