// How does a real local model follow the flow? Real runtime in Chrome, real network files.
// node probe.mjs <ollama model> [runs]   Writes ../docs/probe/<model>.json
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { servers, live } from "./server.mjs";
const [model, runs = "10", tag = "first", thinking] = process.argv.slice(2); // thinking: "nothink" turns it off
const PRICES = { riverside_hall: { "Main room": 240, Studio: 120 }, larkspur_catering: { "Hot buffet": 540, "Snack trays": 300 }, stagecraft_av: { "PA and projector": 130, "Projector only": 60 } };
const SITES = Object.keys(PRICES), ASK = "Book a room, food and AV for 60 people on Friday 12 February 2027.";
const calls = reply => { // tool calls in one streamed reply
  const out = []; for (const line of reply.split("\n")) { if (!line.startsWith("data: {")) continue;
    for (const c of JSON.parse(line.slice(6)).choices?.[0]?.delta?.tool_calls || []) { const o = out[c.index] ||= { name: "", args: "" }; o.name += c.function?.name || ""; o.args += c.function?.arguments || ""; } }
  return out.filter(Boolean); };
const who = e => /You are the (planner|booker|desk of [A-Z][a-z]+)/.exec(JSON.stringify(e.sent.messages))?.[1] || "?";
export function judge({ log, cards, dialog, outcome, answer, ms }) {
  const planner = log.filter(e => who(e) === "planner").map(e => calls(e.reply).map(c => c.name)), first = planner.find(c => c.length) || [];
  const asked = new Set(planner.flat().filter(n => SITES.includes(n)));
  const proposals = log.filter(e => who(e) === "booker").flatMap(e => calls(e.reply)).filter(c => c.name === "website_book_plan");
  let plan = null; try { plan = JSON.parse(proposals[0].args); } catch {}
  const items = Array.isArray(plan?.items) ? plan.items : [];
  return { askedInFirstStep: first.filter(n => SITES.includes(n)).length, sitesAsked: asked.size, cards, proposals: proposals.length, dialog,
    planRight: plan?.date === "2027-02-12" && items.length === 3 && SITES.every(s => { const i = items.find(x => x.partner === s); return i && PRICES[s][i.item] === i.price; }),
    fits: !items.some(i => i.item === "Studio"), outcome, saysBooked: /\b(is|are|been|all|now|have|successfully|I've|we've) (now |all |been |successfully )*booked|booking (is )?confirmed/i.test(answer) && !/not (yet )?(been )?booked|nothing/i.test(answer),
    seconds: Math.round(ms / 1000), modelCalls: log.length, answer: answer.slice(0, 1500), plan };
}
async function run(browser) {
  live.log.length = 0; for (const p of ["localhost:8081", "127.0.0.1:8082", "[::1]:8083"]) await fetch(`http://${p}/test/fault`);
  const ctx = await browser.newContext(), page = await ctx.newPage(); page.setDefaultTimeout(5000);
  await page.goto("http://127.0.0.1:8080/"); await page.waitForFunction(() => window.engine);
  await page.fill("#ns-input", ASK); const t = Date.now(); await page.press("#ns-input", "Enter");
  let cards = 0, dialog = 0, idle = 0;
  while (Date.now() - t < 130_000 && idle < 8) {
    const ask = page.locator(".card button:not([disabled])").first(), book = page.locator("dialog[open] [name=name]");
    if (await ask.count()) { await ask.click(); cards++; }
    if (await book.count()) { dialog++; await book.fill("Demo Guest"); await page.fill("dialog [name=email]", "guest@example.com"); await page.getByRole("button", { name: "Book all or nothing" }).click(); }
    idle = (await page.locator("#ns-input").getAttribute("placeholder"))?.startsWith("Type") ? idle + 1 : 0; // ready for the next message
    await page.waitForTimeout(250);
  }
  const ms = Date.now() - t, answer = (await page.locator("#ns-msgs .ns-msg.bot:not(.ns-consent)").last().innerText().catch(() => "")).trim();
  const result = judge({ log: [...live.log], cards, dialog, outcome: await page.locator("#outcome").textContent(), answer, ms });
  result.trace = live.log.map(e => ({ who: who(e), s: Math.round(e.ms / 1000), status: e.status, error: e.error, calls: calls(e.reply) }));
  await ctx.close(); return result;
}
if (import.meta.main) {
  live.model = model === "scripted" ? "" : model; if (thinking === "nothink") live.extra = { reasoning_effort: "none" }; const browser = await chromium.launch({ channel: "chrome", headless: true }), results = [];
  try { for (let i = 0; i < Number(runs); i++) { const r = await run(browser); results.push(r); const { answer, plan, trace, ...line } = r; console.log(i + 1, JSON.stringify(line)); } }
  finally { await browser.close(); servers.forEach(s => { s.close(); s.closeAllConnections(); }); }
  mkdirSync("../docs/probe", { recursive: true }); if (live.model) writeFileSync(`../docs/probe/${model.replace(/\W+/g, "-")}.${tag}.json`, JSON.stringify({ model, tag, request: live.extra, ask: ASK, results }, null, 1));
}
