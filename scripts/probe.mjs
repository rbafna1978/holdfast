// How does a real model do on the real page? Usage: node scripts/probe.mjs <ollama model> [rounds] [tag] [nothink]
// A name with a slash is a free OpenRouter model: node --env-file=.env.local scripts/probe.mjs <maker/model:free> [rounds]
// The visitor allows every site and says yes to every dialog. If the agents booked nothing, the visitor uses the board.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { start } from "./dev.mjs";
import { ASK, DATE, SITES, launch, quit, visit } from "../test/browser/driver.mjs";
const [model, rounds = "10", tag = "page", think] = process.argv.slice(2), hosted = model.includes("/");
if (hosted && !model.endsWith(":free")) throw new Error("Only free models: the name must end in :free");
const API = hosted ? "https://openrouter.ai/api/v1/chat/completions" : "http://127.0.0.1:11434/v1/chat/completions", KEY = hosted && process.env.OPENROUTER_API_KEY;
const OUT = `docs/probe/${model.replace(/\W+/g, "-")}.${tag}.json`, commit = execSync("git describe --always --dirty").toString().trim();
if (existsSync(OUT)) throw new Error(`${OUT} exists. Pick another tag, so that no round is lost from the count.`);
// The free allowance is 50 requests per UTC day, and a round takes 13. It is kept for the video from Jan 7 on.
if (hosted && Date.now() >= Date.parse("2027-01-07T00:00:00Z")) throw new Error("No hosted rounds from Jan 7: the allowance is kept for the recording.");
const left = async () => (await (await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${KEY}` } })).json()).data?.free_model_daily_requests?.remaining ?? 0;
const roleOf = b => /You are the (planner|booker|desk)/.exec(JSON.stringify(b.messages))?.[1] ?? "?";
const callsIn = reply => { const out = []; for (const line of reply.split("\n")) if (line.startsWith("data: {")) for (const c of JSON.parse(line.slice(6)).choices?.[0]?.delta?.tool_calls ?? []) { const o = out[c.index ?? 0] ??= { name: "", args: "" }; o.name += c.function?.name ?? ""; o.args += c.function?.arguments ?? ""; } return out.filter(Boolean); };

async function round() {
  const v = await visit(), p = v.page, log = [], from = Date.now(); v.page.setDefaultTimeout(4000);
  await p.route("**/api/llm/chat/completions", async r => {
    const body = r.request().postDataJSON(), t = Date.now();
    try { const a = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", ...(KEY && { Authorization: `Bearer ${KEY}` }) }, body: JSON.stringify({ ...body, model, ...(think === "nothink" && { reasoning_effort: "none" }) }), signal: AbortSignal.timeout(100_000) }), text = await a.text(); log.push({ role: roleOf(body), s: (Date.now() - t) / 1000, calls: a.ok ? callsIn(text) : [`status ${a.status}`], ...(!a.ok && { detail: text.slice(0, 300) }) }); if (!a.ok) console.log(a.status, text.slice(0, 300)); await r.fulfill({ status: a.status, contentType: a.headers.get("content-type"), body: text }); }
    catch (e) { log.push({ role: roleOf(body), error: e.name }); await r.abort().catch(() => {}); }
  });
  const answer = async () => { // plays the visitor for whatever is open
    const card = p.locator(".ask-card:not([data-done])").first(), dialog = p.locator("dialog[open]");
    if (await card.count()) { v.n.cards++; await card.getByRole("button", { name: /^Ask/ }).click().catch(() => {}); }
    if (await dialog.count()) { v.n.dialogs++; await dialog.getByRole("button", { name: /^Book/ }).click().catch(() => {}); }
  };
  await v.say(ASK);
  for (const end = Date.now() + 130_000; Date.now() < end && !(await p.evaluate(() => document.querySelector(".page-check") && !document.querySelector("#ns-input").placeholder.startsWith("Add")));) { await answer(); await p.waitForTimeout(200); }
  const said = (await p.locator("#ns-msgs .ns-msg.bot:not(.ask-card, .ns-consent)").last().innerText().catch(() => "")).trim(), outcome = () => p.locator("#plan").getAttribute("data-outcome");
  const held = () => v.writes("hold_slot").map(s => s.args), good = a => a.length === 3 && a.every(h => h.date === DATE && h.people === 60);
  const r = { askedInFirstStep: (log.find(l => l.role === "planner" && l.calls?.some(c => SITES.includes(c.name)))?.calls ?? []).filter(c => SITES.includes(c.name)).length, optionsFrom: new Set(v.writes("list_options").map(s => s.site)).size, cards: v.n.cards, agentDialogs: v.n.dialogs, agentBooked: await outcome() === "booked" && good(held()), agentSeconds: Math.round((Date.now() - from) / 1000), said, pageCheck: await p.locator(".page-check").last().innerText().catch(() => ""), refusals: await p.locator("#problems li").allInnerTexts() };
  if (!r.agentBooked && await outcome() === "open") { // the fallback: the same visitor, on the board
    r.boardAsked = await p.locator("#ask").isVisible(); if (r.boardAsked) { await p.click("#ask"); await p.waitForTimeout(200); await answer(); }
    r.boardError = await (async () => {
      for (const [site, name] of [["riverside_hall", /^Garden room/], ["larkspur_catering", /^Snack trays/], ["stagecraft_av", /^Projector only/]]) await p.locator(`input[name=${site}]`).first().waitFor().then(() => p.getByRole("radio", { name }).check());
      await p.click("#book"); await p.locator("dialog[open]").waitFor(); await answer(); await v.outcome("booked");
    })().then(() => null, e => e.message.split("\n")[0]);
    r.boardBooked = await outcome() === "booked" && good(held()); r.pageCheckAfter = await p.locator(".page-check").last().innerText().catch(() => "");
  }
  r.steps = log.map(l => `${l.role}: ${l.error ?? (l.calls.map(c => c.name ?? c).join("+") || "text")}`); await v.close(); return r;
}
const servers = await start(), results = []; await launch();
try { for (let i = 0; i < Number(rounds); i++) { if (hosted && i) await new Promise(r => setTimeout(r, 60_000)); /* free accounts get 20 requests a minute */ if (hosted) { const n = await left(); console.log(`${n} free requests left today`); if (n < 13) break; } const r = await round().catch(e => ({ crashed: e.message.split("\n")[0], agentBooked: false, said: "" })); results.push(r); console.log(i + 1, JSON.stringify({ ...r, steps: undefined, said: r.said.slice(0, 160) })); mkdirSync("docs/probe", { recursive: true }); writeFileSync(OUT, `${JSON.stringify({ model, tag, commit, date: new Date().toISOString().slice(0, 10), thinking: think !== "nothink", ask: ASK, results }, null, 1)}\n`); if (r.crashed) break; /* the browser is gone, and the count keeps this round */ } }
finally { await quit(); await Promise.all(Object.values(servers).map(s => s.close())); }
