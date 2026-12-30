// Settles plans whose page never came back: a crash or a lost connection between the confirms. The page leaves the
// booking IDs here before it confirms, and takes them off once the plan is settled. Runs on the server, now and then.
import { resumePlan } from "./coordinator.js";
// No site holds a slot for longer than 10 minutes, so after that nothing can still be confirmed.
const AGE = 600_000, KEEP = 2 * 86_400_000, AT_ONCE = 20;

// sites: { [partner]: mcpUrl }. The addresses come from this server's settings, never from the record.
export async function sweep({ store, sites, now = Date.now, ...settings }) {
  const at = now(), tally = { booked: 0, undone: 0, waiting: 0 }; await store.purge(at - KEEP);
  await Promise.all((await store.due(at - AGE, AT_ONCE)).map(async ({ id, legs }) => {
    // The same rules as a page that was reopened: read every site, undo unless all are booked, never confirm.
    const plan = await resumePlan({ id, confirmSent: true, undo: false, outcome: "unknown", legs: legs.map(({ partner, requestId }) => ({ partner, requestId, mcpUrl: sites[partner], state: "unknown" })) }, settings);
    if (plan.outcome !== "unknown") await store.remove(id);
    tally[{ booked: "booked", none: "undone", unknown: "waiting" }[plan.outcome]]++;
  }));
  return tally;
}

// Plans left open at once: per network address, and in all.
const LIMIT = { caller: 60, total: 1000 };
export function memoryPlans() {
  const rows = new Map();
  return {
    async save({ id, legs }, now, caller, max = LIMIT) { if (!rows.has(id) && rows.size < max.total && (!caller || [...rows.values()].filter(r => r.caller === caller).length < max.caller)) rows.set(id, { id, legs, caller, createdAt: now }); },
    async remove(id) { rows.delete(id); },
    async due(before, n) { return [...rows.values()].filter(r => r.createdAt <= before).slice(0, n).map(({ id, legs }) => ({ id, legs })); },
    async purge(before) { for (const [id, r] of rows) if (r.createdAt < before) rows.delete(id); },
  };
}
export const sqlPlans = sql => ({
  async save({ id, legs }, now, caller, max = LIMIT) {
    await sql`insert into plans (id, legs, created_at, caller) select ${id}::uuid, ${JSON.stringify(legs)}::jsonb, ${now}::bigint, ${caller}::text
      from (select count(*) as total, count(*) filter (where caller = ${caller}::text) as mine from plans) n where n.total < ${max.total} and n.mine < ${max.caller} on conflict do nothing`;
  },
  async remove(id) { await sql`delete from plans where id = ${id}`; },
  // In random order, so that plans waiting for a silent site never keep the others from their turn.
  due: async (before, n) => await sql`select id, legs from plans where created_at <= ${before} order by random() limit ${n}`,
  async purge(before) { await sql`delete from plans where created_at < ${before}`; },
});
