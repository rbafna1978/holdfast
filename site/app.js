// The page's state and rules. The board, the agents and the buttons all go through these functions.
import { bookAll, newPlan, recheck, resumePlan, watch } from "./kit/coordinator.js";
import { checkPlan, mergeEvent, parseEvent } from "./kit/check-plan.js";
import { partnerClient } from "./kit/client.js";
import { journal, vault, withPlanLock } from "./kit/journal.js";
import { PARTNERS } from "./config.js";
import { mergeNeeds } from "./needs.js";
import { windowHolds } from "./window-flow.js";
export { PARTNERS };
export const CONTACT = { name: "Demo Guest", email: "guest@example.com" }; // the only contact this demo ever sends
export const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD where the visitor is
// Where the visitor confirms each hold: on this "page", or in each site's own "window". ?confirm= overrides it.
const DEFAULT_CONFIRM = "page";
const FAULTY = "stagecraft_av"; // the site the "Break something" menu acts on

export const App = { event: {}, needs: null, sites: {}, blocked: new Set(), picks: {}, plan: null, running: false, elsewhere: false, problems: [], fault: "", confirmOn: { page: "page", window: "window" }[new URLSearchParams(location.search).get("confirm")] ?? DEFAULT_CONFIRM, changed: () => {}, confirm: async () => false };
// The two-visitor demo: ?visitor=2 shares this browser's demo calendar but keeps its own plan, like another person would.
export const VISITOR = new URLSearchParams(location.search).get("visitor") === "2" ? 2 : 1;
const PLAN = VISITOR === 2 ? "holdfast-plan-2" : "holdfast-plan", saved = () => journal(localStorage, Date.now, PLAN);
const siteOf = id => (App.sites[id] ??= {});
export const readable = text => Object.entries(PARTNERS).reduce((t, [id, p]) => t.replaceAll(id, p.label), text);
// Each browser gets its own copy of the demo calendar, so visitors never take each other's slots.
let own;
function sandbox() { try { own = localStorage.getItem("holdfast-sandbox") ?? own; localStorage.setItem("holdfast-sandbox", own ??= crypto.randomUUID()); } catch { own ??= crypto.randomUUID(); } return own; }
export function emptyCalendar() { if (App.running || App.plan?.outcome === "unknown") return; own = undefined; try { localStorage.removeItem("holdfast-sandbox"); } catch { /* nothing was saved */ } startOver(); }

// The event comes from the visitor: read from their own message by code, or typed into the form. Never from the model.
// While a plan is booked or not settled, the event is that plan's and stays put.
export const fixed = () => !!App.plan && App.plan.outcome !== "none";
export function hear(text) { if (fixed()) return; App.needs = mergeNeeds(App.needs, text); const { event, clashes } = mergeEvent(App.event, parseEvent(text, today())); replaceEvent(event, clashes); }
export function setEvent(change) { if (!fixed()) replaceEvent({ ...App.event, ...change }); }
function replaceEvent(event, problems = []) {
  const before = App.event.date;
  // A plan that booked nothing is done with once the event changes.
  if (App.plan && JSON.stringify(event) !== JSON.stringify(App.event)) forget();
  App.event = event; App.problems = problems;
  if (App.event.date !== before) { for (const s of Object.values(App.sites)) { delete s.options; delete s.failed; } App.picks = {}; }
  for (const id of Object.keys(PARTNERS)) if (siteOf(id).allowed) read(id);
  App.changed();
}

// Did the visitor ask for what this site offers? Ticking it on the card, or asking it from the board, counts as asking.
export const wanted = id => !App.needs || App.needs.includes(id);
export function want(id) { if (!wanted(id)) App.needs = [...App.needs, id]; }

// Called once per site the visitor allowed on the card. It reads that site's list for the event's date, once.
export function allowSite(id) { if (App.blocked.has(id)) return; siteOf(id).allowed = true; read(id); }
// The published manifest decides which sites this page may contact, for its own booking calls as for the agents.
// Dropping what was read also keeps it out of any proposal, and allowSite never reads it again.
export function blockSite(id) { App.blocked.add(id); delete App.sites[id]; delete App.picks[id]; App.changed(); }
export function agentFiles(id, ok) { siteOf(id).agentDown = !ok; App.changed(); }
function read(id) {
  const { date } = App.event, s = siteOf(id); if (!date) return; // waits for a date
  s.allowed = false; s.failed = false;
  const reading = s.reading = partnerClient(`${PARTNERS[id].origin}/mcp`).options({ date, sandbox: sandbox() }).then(r => {
    if (s.reading !== reading) return; // a newer date was asked for since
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
const approved = new Set(); // the exact proposals the visitor said yes to, each good for one booking
const key = args => JSON.stringify([args, App.event.people]); // a change to the party size makes an earlier yes worthless
// Resolves to true or false, as the visitor answers. Throws the reasons if the proposal fails a check.
export async function propose(args) {
  ahead = null;
  App.problems = await problemsWith(args); App.changed();
  if (App.problems.length) throw new Error(`Nothing was booked and the visitor was not asked. ${App.problems.join(" ")}`);
  const yes = key(args), legs = args.items.map(i => ({ ...i, ...PARTNERS[i.partner] }));
  if (!await App.confirm({ date: args.date, people: App.event.people, legs, total: legs.reduce((n, l) => n + l.price, 0) })) return false;
  approved.add(yes); return true;
}

// For the agents. With partner windows the booking runs here, while the message's 90-second clock is stopped for
// the visitor. The book_plan action that follows then only reports what happened.
let ahead = null;
export async function proposeForAgent(args) {
  const extra = args.items.filter(i => PARTNERS[i.partner] && !wanted(i.partner)).map(i => PARTNERS[i.partner].offers);
  if (extra.length) { ahead = null; App.problems = [extra.map(o => `You didn't ask for ${o}.`).join(" ")]; App.changed(); throw new Error(`Nothing was booked and the visitor was not asked. They did not ask for ${extra.join(" or ")}. Propose the plan again without it.`); }
  if (!await propose(args)) return false;
  if (App.confirmOn === "window") ahead = { args: JSON.stringify(args), result: await bookPlan(args) };
  return true;
}
export async function bookPlan(args) {
  if (ahead?.args === JSON.stringify(args)) { const { result } = ahead; ahead = null; return result; }
  if (!approved.delete(key(args))) return { ok: false, outcome: "none", reason: "The visitor has not confirmed this plan. Nothing was sent." };
  // Two proposals may have been confirmed in a row, and only the first can be booked.
  if (App.running || fixed()) return refuse("Another plan was booked first. Nothing was sent for this one.");
  let earlier = null, was;
  const plan = newPlan({ sandbox: sandbox(), date: args.date, people: App.event.people, items: args.items.map(i => ({ ...i, label: PARTNERS[i.partner].label, mcpUrl: `${PARTNERS[i.partner].origin}/mcp${App.fault && i.partner === FAULTY ? `?fault=${App.fault}` : ""}` })) });
  App.running = true;
  try {
    if (!await locked(() => {
      // A tab that was closed mid-plan left its record behind. That plan is settled first, and this one is not started.
      earlier = saved().load(); if (!["unknown", "booked"].includes(earlier?.outcome)) earlier = null;
      was = earlier?.outcome; if (earlier) App.event = { date: earlier.date, people: earlier.people };
      App.plan = earlier ?? plan; App.changed(); return earlier ? resumePlan(earlier, { onChange, save }) : bookAll(plan, { contact: CONTACT, onChange, save, ...(App.confirmOn === "window" && { holdLeg: windowHolds(plan) }) });
    })) return refuse("Another Holdfast tab is still working on a plan. Nothing was sent.");
  } catch (e) { console.error(e); if (!plan.legs.some(l => l.state !== "waiting")) { App.plan = null; return refuse("Your browser would not save the plan, so nothing was sent. Allow storage for this page and try again."); } throw e; }
  finally { App.running = false; App.changed(); }
  if (earlier && was === "booked") return refuse("Another tab already booked a plan, and it is shown here now. Nothing was sent for the new one. Select Plan another event to start one.");
  if (earlier) return refuse("An earlier plan was cut short, so the page is finishing or undoing that one first. Nothing was sent for the new one.");
  for (const l of plan.legs) if (l.reason === "Just taken") { const o = App.sites[l.partner]?.options?.find(o => o.item === l.item); if (o) o.free = false; }
  App.changed();
  return { ok: plan.outcome === "booked", outcome: plan.outcome, items: plan.legs.map(({ label, item, state, reason, reference }) => ({ site: label, item, state, reason, reference })) };
}
const refuse = reason => { App.problems = [reason]; App.changed(); return { ok: false, outcome: "none", reason }; };
// Chrome may keep localStorage in memory for a while, so a crash can lose it. The vault is on disk before this returns.
const disk = vault(globalThis.indexedDB, PLAN), save = async plan => { await saved().save(plan); await disk.save(plan); await onServer(plan); };
// While a plan is being confirmed, its booking IDs are also on Holdfast's server, where a sweep can settle them if this
// browser never comes back. If the server does not answer, the booking goes on with the browser's own record.
const tell = (method, body) => fetch("/api/plans", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(3000) }).then(r => r.ok, () => false);
async function onServer(plan) {
  if (plan.outcome !== "unknown") { if (plan.recorded) { plan.recorded = false; tell("DELETE", { id: plan.id }); } }
  else if (plan.confirmSent && !plan.recorded) plan.recorded = await tell("POST", { id: plan.id, legs: plan.legs.map(({ partner, requestId }) => ({ partner, requestId })) });
}
function onChange(plan) {
  // The coordinator drops expiresAt once a site goes silent. No hold lasts over 10 minutes, whatever a site says.
  for (const l of plan.legs) if (l.expiresAt) { l.heldUntil = Math.min(Date.parse(l.expiresAt) || Infinity, Date.now() + 600_000); delete l.expiresAt; }
  App.changed();
}

// Runs the first step under the one-tab lock and keeps the lock until the plan is settled. False if another tab has it.
function locked(step, options) {
  return new Promise((resolve, reject) => {
    withPlanLock(navigator.locks, async () => {
      try { await step(); } catch (e) { return reject(e); }
      resolve(true); if (App.plan?.outcome === "unknown") { await watch(App.plan); App.changed(); }
    }, { ...options, name: PLAN }).then(r => r === "busy" && resolve(false), reject);
  });
}

export async function restore() {
  let plan; const kept = await disk.load();
  try { plan = saved().load(); if (kept && !(plan?.savedAt >= kept.savedAt)) { await saved().save(kept, kept.savedAt); plan = saved().load(); } } catch { return; }
  if (!plan) return;
  App.plan = plan; App.event = { date: plan.date, people: plan.people }; App.changed();
  if (plan.outcome !== "unknown") return;
  const step = () => {
    App.elsewhere = false; App.plan = saved().load() ?? App.plan; App.changed(); // the other tab may have got further
    if (App.plan) return resumePlan(App.plan, { onChange, save });
  };
  if (await locked(step)) return;
  App.elsewhere = true; App.changed();
  locked(step, { wait: true }).then(() => App.changed(), console.error); // if that tab closes, this one takes over
}
// The tab that holds the lock saves as it goes, and this one follows along.
addEventListener("storage", () => { if (!App.elsewhere) return; App.plan = saved().load() ?? App.plan; App.changed(); });

export const checkAgain = () => recheck(App.plan);
export const cancelEverything = () => recheck(App.plan, { cancel: true });
function forget() { disk.clear(App.plan?.id); try { saved().clear(App.plan?.id); } catch { /* nothing was saved */ } App.plan = null; }
export function startOver() { forget(); Object.assign(App, { sites: {}, picks: {}, event: {}, needs: null, problems: [] }); App.changed(); }

export const count = n => (n === 1 ? "the 1 item is" : n === 2 ? "both are" : `all ${n} are`);
// When the holds of the sites that went silent run out.
export const heldUntil = plan => Math.max(0, ...plan.legs.filter(l => l.state === "unknown").map(l => l.heldUntil ?? 0));
// What is true right now, built from the sites' answers and never from what a model wrote.
// `claimed`: the agent's answer says something is booked. Red only when the page knows that nothing is.
export const pageCheckIsWarning = claimed => !!claimed && !App.running && !App.elsewhere && (!App.plan || App.plan.outcome === "none");
export function pageCheck(claimed) {
  if (pageCheckIsWarning(claimed)) return "Page check: the agent said this is booked, but nothing is booked in this plan.";
  const p = App.plan; if (!p || p.outcome === "none") return "Page check: nothing is booked in this plan.";
  if (p.outcome === "booked") return `Page check: ${count(p.legs.length)} booked.`;
  const quiet = p.legs.filter(l => l.state === "unknown").map(l => l.label);
  return App.running || !quiet.length ? "Page check: still working on it." : `Page check: not known yet. ${quiet.join(" and ")} has not answered.`;
}
export const board = () => ({ event: App.event, plan: App.plan && { outcome: App.plan.outcome, items: App.plan.legs.map(({ label, item, state }) => ({ site: label, item, state })) }, options: Object.fromEntries(Object.entries(App.sites).filter(([, s]) => s.options).map(([id, s]) => [id, s.options])) });
