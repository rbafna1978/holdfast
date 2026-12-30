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
  // New rows at one partner wait for each other, so that none is counted before the one ahead of it is in.
  const queue = () => sql`select pg_advisory_xact_lock(hashtext(${partner}))`, NONE = { caller: 1e9, sandbox: 1e9, total: 1e9, since: 0 };
  return {
    // Null: a new row would pass the limit.
    async hold(row, now, limit) {
      const { requestId, sandbox, item, date, price, people, state, reason = null, expiresAt, caller = null } = row, max = limit ?? NONE;
      const insert = (state, reason) => sql`insert into bookings (partner, request_id, sandbox, item, date, price, people, state, reason, expires_at, created_at, caller)
        select ${partner}::text, ${requestId}::uuid, ${sandbox}::uuid, ${item}::text, ${date}::text, ${price}::numeric, ${people}::integer, ${state}::text, ${reason}::text, ${expiresAt}::bigint, ${now}::bigint, ${caller}::text
        from (select count(*) filter (where sandbox = ${sandbox}::uuid) as mine, count(sandbox) as total, count(*) filter (where caller = ${caller}::text and created_at > ${max.since}::bigint) as calls from bookings where partner = ${partner}) n
        where n.mine < ${max.sandbox} and n.total < ${max.total} and n.calls < ${max.caller} on conflict do nothing`;
      const done = await sql.transaction([
        ...(limit ? [queue()] : []),
        sql`update bookings set state = 'expired' where partner = ${partner} and sandbox = ${sandbox} and item = ${item} and date = ${date} and state = 'held' and expires_at <= ${now}`,
        insert(state, reason),
        // Nothing was inserted and the ID is new, so the unique index says the slot is taken, or the limit is reached.
        insert("refused", "Just taken"),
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
    async release(requestId, now, caller = null, limit) {
      const max = limit ?? NONE, done = await sql.transaction([
        ...(limit ? [queue()] : []),
        sql`insert into bookings (partner, request_id, state, created_at, caller) select ${partner}::text, ${requestId}::uuid, 'released', ${now}::bigint, ${caller}::text
            from (select count(*) filter (where sandbox is null) as unused, count(*) filter (where caller = ${caller}::text and created_at > ${max.since}::bigint) as calls from bookings where partner = ${partner}) n
            where n.unused < ${max.total} and n.calls < ${max.caller} on conflict do nothing`,
        sql`update bookings set state = 'released' where partner = ${partner} and request_id = ${requestId} and (state = 'booked' or (state = 'held' and expires_at > ${now}))`,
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
