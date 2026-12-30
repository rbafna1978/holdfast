// Bookings in memory, for tests and local use. Every method finishes in one step, so none can interleave.
const active = (r, now) => r.state === "booked" || (r.state === "held" && r.expiresAt > now);
const seen = (r, now) => r && { ...r, state: r.state === "held" && r.expiresAt <= now ? "expired" : r.state };

export function memoryStore() {
  const rows = new Map();
  const tally = (sandbox, caller = null, since = 0) => { const all = [...rows.values()]; return { sandbox: all.filter(r => r.sandbox === sandbox).length, total: all.filter(r => r.sandbox).length, unused: all.filter(r => !r.sandbox).length, caller: all.filter(r => caller && r.caller === caller && r.createdAt > since).length }; };
  return {
    // Records a hold or a refusal. A requestId seen before keeps its first answer. Null: a new row would pass the limit.
    async hold(row, now, limit) {
      if (!rows.has(row.requestId)) {
        if (limit) { const n = tally(row.sandbox, row.caller, limit.since); if (n.caller >= limit.caller || n.sandbox >= limit.sandbox || n.total >= limit.total) return null; }
        const taken = row.state === "held" && [...rows.values()].some(r => active(r, now) && r.sandbox === row.sandbox && r.item === row.item && r.date === row.date);
        rows.set(row.requestId, { ...row, createdAt: now, ...(taken && { state: "refused", reason: "Just taken" }) });
      }
      return seen(rows.get(row.requestId), now);
    },
    async get(requestId, now) { return seen(rows.get(requestId), now) ?? null; },
    async confirm(requestId, reference, now) {
      const r = rows.get(requestId);
      if (r?.state === "held" && active(r, now)) Object.assign(r, { state: "booked", reference });
      return seen(r, now) ?? null;
    },
    // An unseen requestId is recorded as released, so its hold does nothing if it arrives later.
    async release(requestId, now, caller = null, limit) {
      const r = rows.get(requestId);
      if (!r && limit) { const n = tally(null, caller, limit.since); if (n.caller >= limit.caller || n.unused >= limit.total) return null; }
      if (!r) rows.set(requestId, { requestId, state: "released", createdAt: now, caller });
      else if (active(r, now)) r.state = "released";
      return seen(rows.get(requestId), now);
    },
    async purge(before) { for (const [id, r] of rows) if (r.createdAt < (r.sandbox ? before : before + 82_800_000)) rows.delete(id); }, // an unused ID is kept for an hour
    async counts(...of) { return tally(...of); },
    async taken(sandbox, date, now) { return [...rows.values()].filter(r => active(r, now) && r.sandbox === sandbox && r.date === date).map(r => r.item); },
  };
}
