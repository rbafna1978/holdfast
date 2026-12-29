// Bookings in Postgres, through neon()'s sql`...`. Same methods as memoryStore(). Every write is one
// guarded statement, or one transaction, so two requests cannot act on the same stale read.
const DETAILS = ["sandbox", "item", "date", "people", "reference", "reason"];
function read(rows, now) {
  const r = rows[0]; if (!r) return null;
  const row = { requestId: r.request_id, state: r.state === "held" && Number(r.expires_at) <= now ? "expired" : r.state };
  for (const k of DETAILS) if (r[k] != null) row[k] = r[k];
  if (r.price != null) row.price = Number(r.price);
  if (r.expires_at != null) row.expiresAt = Number(r.expires_at);
  return row;
}

export function sqlStore(sql, partner) {
  const one = requestId => sql`select * from bookings where partner = ${partner} and request_id = ${requestId}`;
  return {
    async hold(row, now) {
      const { requestId, sandbox, item, date, price, people, state, reason = null, expiresAt, caller = null } = row;
      const done = await sql.transaction([
        sql`update bookings set state = 'expired' where partner = ${partner} and sandbox = ${sandbox} and item = ${item} and date = ${date} and state = 'held' and expires_at <= ${now}`,
        sql`insert into bookings (partner, request_id, sandbox, item, date, price, people, state, reason, expires_at, created_at, caller)
            values (${partner}, ${requestId}, ${sandbox}, ${item}, ${date}, ${price}, ${people}, ${state}, ${reason}, ${expiresAt}, ${now}, ${caller}) on conflict do nothing`,
        // Nothing was inserted and the ID is new, so the unique index says the slot is taken.
        sql`insert into bookings (partner, request_id, sandbox, item, date, price, people, state, reason, expires_at, created_at, caller)
            values (${partner}, ${requestId}, ${sandbox}, ${item}, ${date}, ${price}, ${people}, 'refused', 'Just taken', ${expiresAt}, ${now}, ${caller}) on conflict (partner, request_id) do nothing`,
        one(requestId),
      ]);
      return read(done.at(-1), now);
    },
    async get(requestId, now) { return read(await one(requestId), now); },
    async confirm(requestId, reference, now) {
      const done = await sql.transaction([
        sql`update bookings set state = 'booked', reference = ${reference} where partner = ${partner} and request_id = ${requestId} and state = 'held' and expires_at > ${now}`,
        one(requestId),
      ]);
      return read(done.at(-1), now);
    },
    async release(requestId, now, caller = null) {
      const done = await sql.transaction([
        sql`insert into bookings (partner, request_id, state, created_at, caller) values (${partner}, ${requestId}, 'released', ${now}, ${caller})
            on conflict (partner, request_id) do update set state = 'released'
            where bookings.state = 'booked' or (bookings.state = 'held' and bookings.expires_at > ${now})`,
        one(requestId),
      ]);
      return read(done.at(-1), now);
    },
    async purge(before) { await sql`delete from bookings where partner = ${partner} and (created_at < ${before} or (sandbox is null and created_at < ${before + 82_800_000}))`; }, // an unused ID is kept for an hour
    async counts(sandbox, caller = null, since = 0) {
      const [r] = await sql`select count(*) filter (where sandbox = ${sandbox}) as mine, count(sandbox) as total, count(*) filter (where sandbox is null) as unused, count(*) filter (where caller = ${caller} and created_at > ${since}) as caller from bookings where partner = ${partner}`;
      return { sandbox: Number(r.mine), total: Number(r.total), unused: Number(r.unused), caller: Number(r.caller) };
    },
    async taken(sandbox, date, now) {
      return (await sql`select item from bookings where partner = ${partner} and sandbox = ${sandbox} and date = ${date} and (state = 'booked' or (state = 'held' and expires_at > ${now}))`).map(r => r.item);
    },
  };
}
