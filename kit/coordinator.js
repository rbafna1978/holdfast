// Books every item of a plan, or none. Plain code: no model takes part.
// plan.outcome is "booked", "none" or "unknown". Unknown is only ever settled by reading a site's answer.
import { partnerClient } from "./client.js";
const OVER = ["refused", "released", "expired", "none"]; // not booked, and it never will be
const pause = (ms, signal) => new Promise(r => { const t = setTimeout(r, ms); signal?.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true }); });
const tools = new WeakMap(); // each plan's network settings and listeners, kept out of the plan so it can be saved
const DEFAULTS = { waits: [250, 750], onChange: () => {}, save: async () => {} };
const kit = plan => tools.get(plan) ?? DEFAULTS;
const busy = new WeakSet(); // plans with a step in progress, so two steps never act on each other's half-done state
async function alone(plan, fn) { busy.add(plan); try { return await fn(); } finally { busy.delete(plan); } }

export function newPlan({ sandbox, date, people, items }) {
  const legs = items.map(({ partner, label, mcpUrl, item, price }) => ({ partner, label, mcpUrl, item, price, requestId: crypto.randomUUID(), state: "waiting" }));
  return { id: crypto.randomUUID(), createdAt: Date.now(), sandbox, date, people, legs, started: false, confirmSent: false, undo: false, outcome: "unknown" };
}

function set(plan, leg, r) {
  for (const k of ["state", "reason", "reference", "expiresAt"]) if (r[k] === undefined) delete leg[k]; else leg[k] = r[k];
  kit(plan).onChange(plan);
}
// Sends a write once. If the answer is lost, it reads the state instead of sending again.
async function write(plan, leg, op, args, send) {
  const { waits, timeoutMs, fetchImpl } = kit(plan), client = partnerClient(leg.mcpUrl, { timeoutMs, fetchImpl });
  let r = await (send ? send(leg) : client[op]({ requestId: leg.requestId, ...args }));
  for (const ms of waits) { if (!r.lost) break; await pause(ms); r = await client.status({ requestId: leg.requestId }); }
  return r.lost ? { state: "unknown" } : r;
}
const each = (legs, fn) => Promise.all(legs.map(fn));

// holdLeg(leg) replaces the direct hold when the visitor confirms in the site's own window.
export async function bookAll(plan, { contact, holdLeg, ...settings }) {
  if (plan.started) throw new Error("This plan was already started.");
  plan.started = true; tools.set(plan, { ...DEFAULTS, ...settings });
  return alone(plan, async () => {
    const { sandbox, date, people } = plan, { save } = kit(plan);
    await save(plan); // the requestIds are on record before anything is sent
    await each(plan.legs, async l => set(plan, l, await write(plan, l, "hold", { sandbox, item: l.item, date, price: l.price, people }, holdLeg)));
    if (!plan.undo && plan.legs.every(l => l.state === "held")) {
      plan.confirmSent = true;
      // A confirm that is not on record could not be followed up after a reload, so without the record none is sent.
      try { await save(plan); } catch { plan.confirmSent = false; }
    }
    if (plan.confirmSent) await each(plan.legs, async l => set(plan, l, await write(plan, l, "confirm", { contact })));
    else plan.undo = true;
    return settle(plan);
  });
}

// Reads every site that has not answered, then does whatever that settles.
export async function recheck(plan, { cancel = false } = {}) {
  if (plan.outcome !== "unknown") return plan;
  if (cancel && !plan.undo) { plan.undo = true; await keep(plan); if (plan.outcome !== "unknown") return plan; }
  if (busy.has(plan)) return plan; // the step in progress sees undo when it settles
  return alone(plan, async () => {
    await each(plan.legs.filter(l => l.state === "unknown"), async l => {
      const { timeoutMs, fetchImpl } = kit(plan), s = await partnerClient(l.mcpUrl, { timeoutMs, fetchImpl }).status({ requestId: l.requestId });
      if (!s.lost) set(plan, l, s);
    });
    return settle(plan);
  });
}

// Keeps checking until the plan is settled or signal aborts: steadily for a minute, then more and more slowly.
export async function watch(plan, { everyMs = 5000, maxMs = 30_000, signal } = {}) {
  const from = Date.now();
  for (let ms = everyMs; plan.outcome === "unknown" && !signal?.aborted; ms = Date.now() - from < 60_000 ? everyMs : Math.min(ms * 2, maxMs)) { await pause(ms, signal); if (!signal?.aborted) await recheck(plan); }
  return plan;
}

// Settling goes on even if the browser stops saving: the sites matter more than the record.
const keep = plan => kit(plan).save(plan).catch(e => console.error("Could not save the plan", e));

async function settle(plan) {
  const { legs } = plan;
  // One site that is certainly not booked makes "all" impossible, so the rest is undone. A silent site
  // proves nothing, even after its hold time: it may have booked before it went silent.
  if (legs.some(l => OVER.includes(l.state) || (plan.confirmSent && l.state === "held"))) plan.undo = true;
  if (plan.undo) {
    await keep(plan);
    // "none" is released too: that blocks a hold which is still on its way. A release whose reply was lost
    // is only read after that, until the site says it is still held or booked.
    await each(legs.filter(l => ["held", "booked"].includes(l.state) || (["unknown", "none"].includes(l.state) && !l.releaseSent)), async l => {
      l.releaseSent = true;
      const r = await write(plan, l, "release");
      // With no confirm ever sent, an unanswered hold can only expire.
      set(plan, l, r.state === "unknown" && !plan.confirmSent ? { state: "expiring", reason: "No answer. The unpaid hold expires by itself." } : r);
    });
  }
  plan.outcome = legs.every(l => l.state === "booked") ? "booked" : legs.every(l => l.state === "expiring" || OVER.includes(l.state)) ? "none" : "unknown";
  await keep(plan); kit(plan).onChange(plan);
  return plan;
}

// Picks up a saved plan after a reload. If no confirm was sent it is undone; if one may have been, the
// sites are read first. Nothing is ever confirmed here: that needs the visitor.
export async function resumePlan(saved, settings = {}) {
  const plan = saved; tools.set(plan, { ...DEFAULTS, ...settings });
  if (plan.outcome !== "unknown") return plan;
  if (!plan.confirmSent) plan.undo = true;
  for (const l of plan.legs) if (["waiting", "held"].includes(l.state)) l.state = "unknown"; // the last save may be behind
  return recheck(plan);
}
