// Three origins, the partners' booking API, a fault switch and the scripted model.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css" };
const CALLER = "http://127.0.0.1:8080";
const json = (res, v, code = 200, h = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...h }); res.end(JSON.stringify(v)); };
const body = async req => { let s = ""; for await (const c of req) s += c; return s ? JSON.parse(s) : {}; };

export function partner() {
  const book = new Map(); let fault = "", writes = [], holdMs = 600_000;
  return async (req, res, url) => {
    if (url.pathname === "/test/fault") { fault = url.searchParams.get("set") || ""; book.dead = false; if (url.searchParams.has("keep")) return json(res, { fault }); // back online, same bookings
      holdMs = Number(url.searchParams.get("holdMs")) || 600_000; book.clear(); writes = []; return json(res, { fault }); }
    if (url.pathname === "/test/log") return json(res, { writes, states: [...book.values()].map(b => b.state) });
    const own = `http://${req.headers.host}`, origin = req.headers.origin;
    if (origin && origin !== CALLER && origin !== own) return json(res, { state: "refused", reason: "Origin not allowed." }, 403);
    const h = { "Access-Control-Allow-Origin": origin || own, "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" };
    if (req.method === "OPTIONS") { res.writeHead(204, h); return res.end(); }
    const op = url.pathname.slice(5), b = op === "status" ? { requestId: url.searchParams.get("requestId") } : await body(req);
    if (op !== "status") writes.push(op);
    if (fault === "down" || fault === "dead" || (fault === "dies-at-confirm" && (op === "confirm" || book.dead))) { book.dead = fault === "dies-at-confirm"; return req.socket.destroy(); }
    let e = book.get(b.requestId);
    if (e?.state === "held" && Date.now() > e.until) e.state = "expired";
    if (op === "hold" && !e) book.set(b.requestId, e = fault === "taken" ? { state: "refused", reason: "Just taken" } : { state: "held", until: Date.now() + holdMs });
    if (op === "confirm" && e?.state === "held") Object.assign(e, fault === "refuses-confirm" ? { state: "refused", reason: "Could not confirm" } : { state: "booked", reference: `R-${book.size}` });
    if (op === "release") { if (!e) book.set(b.requestId, e = { state: "released" }); else if (["held", "booked"].includes(e.state)) e.state = "released"; }
    if (fault === `hang-${op}`) return; // done, but never answers
    if (fault === `dies-after-${op}`) { book.dead = true; fault = "dead"; return req.socket.destroy(); }
    if (fault === `lost-${op}-reply`) return req.socket.destroy(); // done, but the answer never arrives
    json(res, e ? { state: e.state, reason: e.reason, reference: e.reference } : { state: "none" }, 200, h);
  };
}
// The scripted model plays every agent, told apart by the ROLE marker.
const IDS = { hall: "11111111-0000-4000-8000-00000000000a", av: "11111111-0000-4000-8000-00000000000b" };
function script(messages, tools) {
  const sys = messages.filter(m => m.role === "system").map(m => m.content).join("\n"), users = messages.filter(m => m.role === "user"), ask = String(users.at(-1)?.content || "");
  const after = messages.slice(messages.lastIndexOf(users.at(-1)) + 1).filter(m => m.role === "tool"), has = n => tools.some(t => t.function.name === n);
  const c = (name, args) => ({ name, arguments: JSON.stringify(args) });
  if (sys.includes("You are the desk of")) {
    if (after.length) return { text: String(after.at(-1).content).slice(0, 300) };
    const id = /id (\S+)/.exec(ask)?.[1];
    if (/^Hold/.test(ask)) return { calls: [c("website_hold_slot", { requestId: id, date: "2027-02-12" })] };
    if (/^Confirm/.test(ask)) return { calls: [c("website_confirm_slot", { requestId: id })] };
    return { calls: [c("website_check_slot", { date: "2027-02-12" })] };
  }
  if (sys.includes("You are the booker for")) return after.length ? { text: String(after.at(-1).content).slice(0, 400) } : { calls: [c("website_book_plan", { date: "2027-02-12", items: [{ partner: "riverside_hall", item: "Main room", price: 240 }, { partner: "stagecraft_av", item: "PA and projector", price: 130 }] })] };
  const both = f => ({ calls: [c("riverside_hall", { request: f("hall") }), c("stagecraft_av", { request: f("av") })] });
  const verb = /^(Hold|Confirm)/.exec(ask)?.[1];
  if (verb) return after.length ? { text: `${verb}: done.` } : both(k => `${verb} Fri 12 Feb 2027, id ${IDS[k]}`);
  if (!after.length) return both(k => k === "hall" ? "What rooms fit 60 people on Fri 12 Feb 2027, 7pm to 11pm, and what do they cost?" : "Is a PA and projector free on Fri 12 Feb 2027, 7pm to 11pm, and what does it cost?");
  if (after.length === 2 && has("booker")) return { calls: [c("booker", { request: "Book the main room and the PA and projector." })] };
  return { text: "That is the result. The plan board shows each item." };
}
// The probe sets live.model to send the runtime's own requests to a local Ollama model.
export const live = { model: "", extra: {}, log: [] };
async function ollama(req, res, sent) {
  const t = Date.now(), entry = { sent, reply: "", ms: 0 }; live.log.push(entry);
  const stop = new AbortController(); res.on("close", () => stop.abort());
  try {
    const r = await fetch("http://127.0.0.1:11434/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...sent, model: live.model, ...live.extra }), signal: stop.signal });
    entry.status = r.status; res.writeHead(r.status, { "Content-Type": r.headers.get("content-type") });
    for await (const c of r.body) { entry.reply += Buffer.from(c).toString(); res.write(c); }
    res.end();
  } catch (e) { entry.error = e.name; res.destroy(); }
  entry.ms = Date.now() - t;
}
function llm(res, { messages, tools = [], model }) {
  const r = script(messages, tools), send = d => res.write(`data: ${JSON.stringify(d)}\n\n`);
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  send({ model, choices: [{ delta: r.calls ? { tool_calls: r.calls.map((f, index) => ({ index, id: `c${index}-${Math.random()}`, type: "function", function: f })) } : { content: r.text } }] });
  send({ model, choices: [{ delta: {}, finish_reason: r.calls ? "tool_calls" : "stop" }] }); res.end("data: [DONE]\n\n");
}
function serve(dir, port, host, api) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    try {
      if (dir === "caller" && url.pathname === "/api/llm/chat/completions") { const b = await body(req); return live.model ? ollama(req, res, b) : llm(res, b); }
      if (dir === "caller" && url.pathname === "/api/llm/models") return json(res, { data: [{ id: "scripted-model" }] });
      if (api && /^\/(api|test)\//.test(url.pathname)) return await api(req, res, url);
      const p = normalize(url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname);
      const data = await readFile(join(import.meta.dirname, "out", dir, p));
      res.writeHead(200, { "Content-Type": types[extname(p)] || "application/octet-stream", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" }); res.end(data);
    } catch (e) { if (!res.headersSent) json(res, { error: e.code || e.message }, e.code === "ENOENT" ? 404 : 500); }
  }).listen(port, host);
}
export const servers = [serve("caller", 8080, "127.0.0.1"), serve("hall", 8081, "127.0.0.1", partner()), serve("food", 8082, "127.0.0.1", partner()), serve("av", 8083, "::1", partner())];
console.log("One-step: http://127.0.0.1:8080/   Baseline: http://127.0.0.1:8080/?mode=baseline");
