// Opens the built page in Chrome and plays the visitor. Each visit is its own browser profile.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { availableParallelism } from "node:os";
// scripts/live-check.mjs plays the same visits on the deployed sites.
const TARGET = process.env.HOLDFAST_TARGET ?? "local", ORIGINS = JSON.parse(readFileSync("origins.json", "utf8"))[TARGET];
export const SITES = Object.keys(ORIGINS).filter(k => k !== "site");
// Each visit runs a whole page with its agents. More of them than processors, and all of them miss their timeouts.
export const AT_ONCE = Math.min(8, availableParallelism()), PATIENCE = process.env.CI || TARGET === "live" ? 15_000 : 5000;
export const DATE = "2027-02-12", ASK = "Book a room, food and AV for 60 people on Friday 12 February 2027.";
export const GOOD = { date: DATE, items: [{ partner: "riverside_hall", item: "Main room", price: 240 }, { partner: "larkspur_catering", item: "Hot buffet", price: 540 }, { partner: "stagecraft_av", item: "PA and projector", price: 130 }] };
let browser; export const launch = async () => { browser ??= await chromium.launch({ channel: "chrome", headless: true }); }, quit = () => browser?.close();

const call = (name, args) => ({ name, arguments: JSON.stringify(args) });
// A model that asks some sites, then proposes exactly `plan`, then says `answer`.
export const model = ({ plan = GOOD, ask = SITES, answer = "Done." } = {}) => messages => {
  const system = messages.filter(m => m.role === "system").map(m => m.content).join("\n"), last = messages.findLastIndex(m => m.role === "user"), tools = messages.slice(last + 1).filter(m => m.role === "tool");
  if (/You are the desk of/.test(system)) return tools.length ? { text: tools.at(-1).content } : { calls: [call("website_check_options", { date: DATE })] };
  if (/You are the booker/.test(system)) return tools.length ? { text: tools.at(-1).content } : { calls: [call("website_book_plan", plan)] };
  if (ask.length && !tools.length) return { calls: ask.map(s => call(s, { request: `What do you have for 60 people on ${DATE}, and what does it cost?` })) };
  if (plan && tools.length <= ask.length) return { calls: [call("booker", { request: "Book it." })] };
  return { text: answer };
};
const sse = r => [{ choices: [{ delta: r.calls ? { tool_calls: r.calls.map((f, index) => ({ index, id: `c${index}${Math.random()}`, type: "function", function: f })) } : { content: r.text } }] }, { choices: [{ delta: {}, finish_reason: r.calls ? "tool_calls" : "stop" }] }].map(d => `data: ${JSON.stringify({ model: "test", ...d })}\n\n`).join("") + "data: [DONE]\n\n";

export async function visit({ script, fault, context, userAgent, path = "/" } = {}) {
  const ctx = context ?? await browser.newContext({ viewport: { width: 1280, height: 800 }, ...(userAgent && { userAgent }) }), page = await ctx.newPage(); page.setDefaultTimeout(PATIENCE);
  const v = { ctx, page, turns: 0, n: { cards: 0, dialogs: 0, windows: 0, clicks: 0 }, llm: [], sent: [], errors: [] };
  page.on("pageerror", e => v.errors.push(e.message));
  const listen = (p, by) => p.on("request", r => {
    const url = new URL(r.url()), site = SITES.find(s => ORIGINS[s] === url.origin);
    if (url.pathname.endsWith("/chat/completions")) v.llm.push(r.postData() ?? "");
    if (!site || r.method() !== "POST" && r.method() !== "GET") return;
    const params = r.method() === "POST" ? JSON.parse(r.postData()).params : null; v.sent.push({ site, by, op: params?.name ?? "file", args: params?.arguments, path: url.pathname });
  });
  listen(page, "page"); page.on("popup", p => { v.n.windows++; p.setDefaultTimeout(PATIENCE); listen(p, "window"); });
  if (script) await page.route("**/api/llm/chat/completions", r => r.fulfill({ contentType: "text/event-stream", body: sse(script(r.request().postDataJSON().messages)) }));
  Object.assign(v, {
    writes: op => v.sent.filter(s => s.op === op), click: async l => { v.n.clicks++; await l.click(); },
    open: async () => { await page.goto(`${ORIGINS.site}${path}`); await page.waitForFunction(() => document.body.dataset.ready === "yes"); if (fault) await page.selectOption("#fault", fault); },
    say: async text => { v.turns++; await page.fill("#ns-input", text); await page.press("#ns-input", "Enter"); },
    consent: async (yes = true) => { const c = page.locator(".ask-card:not([data-done])"); await c.waitFor(); v.n.cards++; await v.click(c.getByRole("button", { name: yes ? /^Ask/ : "Don't ask" })); },
    dialog: async () => { const d = page.locator("dialog[open]"); await d.waitFor(); v.n.dialogs++; return d; },
    confirm: async (yes = true) => v.click((await v.dialog()).getByRole("button", { name: yes ? /^Book/ : "Don't book" })),
    // Presses the page's own "Open <site>" and returns that site's window, ready to answer.
    window: async label => { const [p] = await Promise.all([page.waitForEvent("popup"), v.click(page.getByRole("button", { name: `Open ${label}` }))]); return p; },
    hold: async label => { const w = await v.window(label); await v.click(w.getByRole("button", { name: "Hold it", exact: true })); },
    settled: () => page.waitForFunction(n => document.querySelectorAll(".page-check").length >= n && !document.querySelector("#ns-input").placeholder.startsWith("Add"), v.turns),
    outcome: name => page.locator(`#plan[data-outcome="${name}"]`).waitFor().catch(async e => { // say what the page showed instead
      const seen = await page.evaluate(() => ({ outcome: document.querySelector("#plan").dataset.outcome, board: document.querySelector("#plan").innerText, problems: document.querySelector("#problems").innerText, dialog: !!document.querySelector("dialog[open]"), chat: document.querySelector("#ns-input").closest("section, main, body").innerText.slice(-600), saved: Object.entries(localStorage).filter(([k]) => /plan/.test(k)) }));
      throw new Error(`${e.message}\n${JSON.stringify({ ...seen, sent: v.sent.filter(s => s.args?.requestId).map(s => `${s.site} ${s.op}`), errors: v.errors }, null, 1)}`);
    }),
    text: s => page.locator(s).innerText(),
    // What each site itself says about every requestId this visit held.
    truth: () => Promise.all(v.writes("hold_slot").map(async h => JSON.parse((await (await fetch(`${ORIGINS[h.site]}/mcp`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "slot_status", arguments: { requestId: h.args.requestId } } }) })).json()).result.content[0].text).state)),
    close: () => ctx.close(),
  });
  await v.open(); return v;
}
// Nothing was written at any site.
export const none = v => { for (const op of ["hold_slot", "confirm_slot", "release_slot"]) assert.equal(v.writes(op).length, 0, op); };
// Lets only the first `sent` confirms leave the tab, and can shorten the holds. The page itself stops the rest: a request held by the test is sent when the tab closes.
export const cutConfirms = (v, sent, holdSeconds) => v.page.evaluate(([sent, holdSeconds]) => {
  const send = window.fetch; window.confirms = 0;
  window.fetch = (url, o) => {
    if (/"confirm_slot"/.test(o?.body) && ++window.confirms > sent) return new Promise(() => {});
    if (holdSeconds && /"hold_slot"/.test(o?.body)) { const b = JSON.parse(o.body); b.params.arguments.holdSeconds = holdSeconds; o = { ...o, body: JSON.stringify(b) }; }
    return send(url, o);
  };
}, [sent, holdSeconds]);
// Closes the tab once all three confirms were tried and the ones let through are booked.
const booked = async v => (await v.truth()).filter(s => s === "booked").length;
export const tried = async (v, sent) => { for (let i = 0; i < 200 && !(await v.page.evaluate(() => window.confirms) === 3 && await booked(v) === sent); i++) await v.page.waitForTimeout(50); };
export const closeMidConfirm = async (v, sent) => { await tried(v, sent); await v.page.close(); assert.equal(await booked(v), sent); };
// A Chrome of its own with a profile on disk, and a way to end it like a crash would.
export const profile = dir => chromium.launchPersistentContext(dir, { channel: "chrome", headless: true, viewport: { width: 1280, height: 800 } });
export const kill = dir => { for (const line of execFileSync("ps", ["-Ao", "pid=,command="], { encoding: "utf8", maxBuffer: 1e8 }).split("\n")) if (line.includes(`--user-data-dir=${dir}`)) try { process.kill(Number(line.trim().split(" ")[0]), "SIGKILL"); } catch { /* it is gone already */ } };
