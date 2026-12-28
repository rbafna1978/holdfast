// Books every item or none. The model never runs this; it only proposes the plan.
// Outcomes: booked | none | unknown. "unknown" is never retried as a write, only read.
async function call(item, op, body, timeout = 4000) {
  const url = `${item.origin}/api/${op}`;
  try {
    const r = await fetch(op === "status" ? `${url}?requestId=${encodeURIComponent(body.requestId)}` : url, {
      method: op === "status" ? "GET" : "POST", credentials: "omit", redirect: "error",
      headers: op === "status" ? {} : { "Content-Type": "application/json" },
      body: op === "status" ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout),
    });
    return r.status >= 500 ? { lost: true } : await r.json();
  } catch { return { lost: true }; } // sent, but no answer: the outcome is unknown
}
// A lost write is resolved by reading its state, never by sending it again.
async function settle(item, op, body) {
  const first = await call(item, op, body);
  if (!first.lost) return first;
  for (const wait of [200, 600]) {
    await new Promise(r => setTimeout(r, wait));
    const s = await call(item, "status", body);
    if (!s.lost) return s;
  }
  return { state: "unknown" };
}
const DEAD = ["refused", "released", "expired", "none"]; // not booked, and it never will be
const pause = ms => new Promise(r => setTimeout(r, ms));
const set = (plan, l, r) => { Object.assign(l, { state: r.state, reason: r.reason, reference: r.reference }); plan.onChange(plan.legs); };

export async function bookAll(items, contact, onChange = () => {}) {
  const plan = { legs: items.map(i => ({ ...i, requestId: crypto.randomUUID(), state: "waiting" })), confirmSent: false, undo: false, outcome: "unknown", onChange };
  await Promise.all(plan.legs.map(async l => set(plan, l, await settle(l, "hold", { requestId: l.requestId, item: l.item, date: l.date, price: l.price }))));
  if (plan.legs.every(l => l.state === "held")) {
    plan.confirmSent = true;
    await Promise.all(plan.legs.map(async l => set(plan, l, await settle(l, "confirm", { requestId: l.requestId, contact }))));
  } else plan.undo = true;
  return finish(plan);
}
// One look at every site that has not answered, then whatever that settles.
export async function recheck(plan, { cancel = false } = {}) {
  if (cancel && plan.outcome === "unknown") plan.undo = true;
  await Promise.all(plan.legs.filter(l => l.state === "unknown").map(async l => {
    const s = await call(l, "status", { requestId: l.requestId });
    if (!s.lost) set(plan, l, s);
  }));
  return finish(plan);
}
export async function watch(plan, { every = 5000, forMs = 900_000 } = {}) {
  for (const end = Date.now() + forMs; plan.outcome === "unknown" && Date.now() < end;) { await pause(every); await recheck(plan); }
  return plan;
}
async function finish(plan) {
  const { legs } = plan;
  // One site that is certainly not booked means "all" is impossible, so the rest is undone.
  // A silent site proves nothing, even after its hold time: it may have booked first.
  if (legs.some(l => DEAD.includes(l.state) || (plan.confirmSent && l.state === "held"))) plan.undo = true;
  if (plan.undo) await Promise.all(legs.filter(l => ["held", "booked", "unknown"].includes(l.state)).map(async l => {
    const r = await settle(l, "release", { requestId: l.requestId });
    // No confirm was ever sent, so this hold can only expire.
    set(plan, l, r.state === "unknown" && !plan.confirmSent ? { state: "expiring", reason: "No answer. The unpaid hold expires by itself." } : r);
  }));
  plan.outcome = legs.every(l => l.state === "booked") ? "booked" : legs.every(l => l.state === "expiring" || DEAD.includes(l.state)) ? "none" : "unknown";
  return plan;
}
