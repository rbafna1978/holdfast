// Postgres inside Node, with the same small interface as neon(): sql`...` and sql.transaction([...]).
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
export async function pglite() {
  const db = new PGlite(); await db.exec(readFileSync(new URL("../../kit/schema.sql", import.meta.url), "utf8"));
  const sql = (parts, ...values) => {
    const text = parts.reduce((s, p, i) => `${s}$${i}${p}`), run = on => on.query(text, values).then(r => r.rows);
    return { run, then: (yes, no) => run(db).then(yes, no) };
  };
  sql.transaction = queries => db.transaction(async tx => { const out = []; for (const q of queries) out.push(await q.run(tx)); return out; });
  sql.close = () => db.close();
  return sql;
}
