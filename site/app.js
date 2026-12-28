// The page's state and rules. The board, the agents and the buttons all go through these functions.
import { bookAll, newPlan, recheck, resumePlan, watch } from "./kit/coordinator.js";
import { checkPlan, parseEvent } from "./kit/check-plan.js";
import { partnerClient } from "./kit/client.js";
import { journal, withPlanLock } from "./kit/journal.js";
import { PARTNERS } from "./config.js";
export { PARTNERS };
export const CONTACT = { name: "Demo Guest", email: "guest@example.com" }; // the only contact this demo ever sends
export const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD where the visitor is
const FAULTY = "stagecraft_av"; // the site the "Break something" menu acts on

export const App = { event: {}, sites: {}, picks: {}, plan: null, running: false, elsewhere: false, problems: [], fault: "", changed: () => {}, confirm: async () => false };
const saved = () => journal(localStorage);
const siteOf = id => (App.sites[id] ??= {});
export const readable = text => Object.entries(PARTNERS).reduce((t, [id, p]) => t.replaceAll(id, p.label), text);
function sandbox() { let id = localStorage.getItem("holdfast-sandbox"); if (!id) localStorage.setItem("holdfast-sandbox", id = crypto.randomUUID()); return id; }

// The event comes from the visitor: read from their own message by code, or typed into the form. Never from the model.
export const hear = text => setEvent(parseEvent(text, today()));
export function setEvent(change) {
  const before = App.event.date; Object.assign(App.event, change); App.problems = [];
  if (App.event.date !== before) { for (const s of Object.values(App.sites)) { delete s.options; delete s.failed; } App.picks = {}; }
  for (const id of Object.keys(PARTNERS)) if (siteOf(id).allowed) read(id);
  App.changed();
}

// Called once per site the visitor allowed on the card. It reads that site's list for the event's date, once.
export function allowSite(id) { siteOf(id).allowed = true; read(id); }
function read(id) {
  const { date } = App.event, s = siteOf(id); if (!date) return; // waits for a date
  s.allowed = false; s.failed = false;
  s.reading = partnerClient(`${PARTNERS[id].origin}/mcp`).options({ date, sandbox: sandbox() }).then(r => {
    s.reading = null; if (App.event.date !== date) return;
    s.options = r.options; s.failed = !!r.lost; App.changed();
  });
  App.changed();
}

// Every proposal, from an agent or the board, passes here before the dialog can open. Returns what is wrong.
async function problemsWith({ date, items }) {
  if (App.running || App.elsewhere || (App.plan && App.plan.outcome === "unknown")) return ["The last plan is not settled yet."];
  if (App.plan?.outcome === "booked") return ["This event is already booked. Select Plan another event first."];
  await Promise.all(Object.values(App.sites).map(s => s.reading));
  const options = Object.fromEntries(Object.entries(App.sites).filter(([, s]) => s.options).map(([id, s]) => [id, s.options]));
  return checkPlan({ event: App.event, date, items, options, today: today() }).map(readable);
}
let approved = null; // the exact proposal the visitor said yes to
// Resolves to true or false, as the visitor answers. Throws the reasons if the proposal fails a check.
export async function propose(args) {
  approved = null; App.problems = await problemsWith(args); App.changed();
  if (App.problems.length) throw new Error(`Nothing was booked and the visitor was not asked. ${App.problems.join(" ")}`);
  const legs = args.items.map(i => ({ ...i, ...PARTNERS[i.partner] }));
  if (!await App.confirm({ date: args.date, people: App.event.people, legs, total: legs.reduce((n, l) => n + l.price, 0) })) return false;
  approved = JSON.stringify(args); return true;
}

export async function bookPlan(args) {
  if (approved !== JSON.stringify(args)) return { ok: false, outcome: "none", reason: "The visitor has not confirmed this plan. Nothing was sent." };
  approved = null;
  const plan = newPlan({ sandbox: sandbox(), date: args.date, people: App.event.people, items: args.items.map(i => ({ ...i, label: PARTNERS[i.partner].label, mcpUrl: `${PARTNERS[i.partner].origin}/mcp${App.fault && i.partner === FAULTY ? `?fault=${App.fault}` : ""}` })) });
  App.running = true;
  try {
    if (!await locked(() => { App.plan = plan; return bookAll(plan, { contact: CONTACT, onChange, save }); })) return refuse("Another Holdfast tab is still working on a plan. Nothing was sent.");
  } catch (e) { console.error(e); if (!plan.legs.some(l => l.state !== "waiting")) { App.plan = null; return refuse("Your browser would not save the plan, so nothing was sent. Allow storage for this page and try again."); } throw e; }
  finally { App.running = false; App.changed(); }
  for (const l of plan.legs) if (l.reason === "Just taken") { const o = App.sites[l.partner]?.options?.find(o => o.item === l.item); if (o) o.free = false; }
  App.changed();
  return { ok: plan.outcome === "booked", outcome: plan.outcome, items: plan.legs.map(({ label, item, state, reason, reference }) => ({ site: label, item, state, reason, reference })) };
}
const refuse = reason => { App.problems = [reason]; return { ok: false, outcome: "none", reason }; };
const save = plan => saved().save(plan);
function onChange(plan) {
  for (const l of plan.legs) if (l.expiresAt) l.heldUntil = Date.parse(l.expiresAt); // the coordinator drops expiresAt once a site goes silent
  App.changed();
}

// Runs the first step under the one-tab lock and keeps the lock until the plan is settled. False if another tab has it.
function locked(step) {
  return new Promise((resolve, reject) => {
    withPlanLock(navigator.locks, async () => {
      try { await step(); } catch (e) { return reject(e); }
      resolve(true); if (App.plan.outcome === "unknown") { await watch(App.plan); App.changed(); }
    }).then(r => r === "busy" && resolve(false), reject);
  });
}

export async function restore() {
  let plan; try { plan = saved().load(); } catch { return; }
  if (!plan) return;
  App.plan = plan; App.event = { date: plan.date, people: plan.people }; App.changed();
  if (plan.outcome !== "unknown") return;
  App.elsewhere = !await locked(() => resumePlan(plan, { onChange, save })); App.changed();
}
// The tab that holds the lock saves as it goes, and this one follows along.
addEventListener("storage", () => { if (!App.elsewhere) return; App.plan = saved().load(); App.elsewhere = App.plan?.outcome === "unknown"; App.changed(); });

export const checkAgain = () => recheck(App.plan);
export const cancelEverything = () => recheck(App.plan, { cancel: true });
export function startOver() { saved().clear(); Object.assign(App, { plan: null, sites: {}, picks: {}, event: {}, problems: [] }); App.changed(); }

export const count = n => (n === 1 ? "the 1 item is" : n === 2 ? "both are" : `all ${n} are`);
// When the holds of the sites that went silent run out.
export const heldUntil = plan => Math.max(0, ...plan.legs.filter(l => l.state === "unknown").map(l => l.heldUntil ?? 0));
// What is true right now, built from the sites' answers and never from what a model wrote.
export function pageCheck() {
  const p = App.plan; if (!p || p.outcome === "none") return "Page check: nothing is booked.";
  if (p.outcome === "booked") return `Page check: ${count(p.legs.length)} booked.`;
  const quiet = p.legs.filter(l => l.state === "unknown").map(l => l.label);
  return App.running || !quiet.length ? "Page check: still working on it." : `Page check: not known yet. ${quiet.join(" and ")} has not answered.`;
}
export const board = () => ({ event: App.event, plan: App.plan && { outcome: App.plan.outcome, items: App.plan.legs.map(({ label, item, state }) => ({ site: label, item, state })) }, options: Object.fromEntries(Object.entries(App.sites).filter(([, s]) => s.options).map(([id, s]) => [id, s.options])) });
