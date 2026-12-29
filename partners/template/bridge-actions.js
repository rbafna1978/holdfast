// What this site shares with Holdfast's agents: one read. Booking goes through /mcp, after Holdfast's visitor confirms,
// on Holdfast's page or in this site's own window.
import { SITE, CALLER } from "../site.js";
import { holdWindow } from "./hold-window.js";
export function registerActions(actions) {
  actions.register(holdWindow);
  actions.register({
    name: "check_options", description: `Read what ${SITE.label} offers on a date: names, prices and the most people each one serves. Changes nothing.`,
    effect: "read", availability: "bridge", callerOrigins: [CALLER],
    inputSchema: { type: "object", additionalProperties: false, required: ["date"], properties: { date: { type: "string", maxLength: 10, description: "YYYY-MM-DD" } } },
    async execute({ date }) {
      const r = await fetch("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_options", arguments: { date, sandbox: crypto.randomUUID() } } }) });
      const m = await r.json(); if (m.error) return { ok: false, reason: m.error.message };
      // Whether a slot is free depends on the visitor's own demo calendar, which Holdfast's page checks itself.
      return { ok: true, date, options: JSON.parse(m.result.content[0].text).options.map(({ item, detail, price, capacity }) => ({ item, detail, price, maxPeople: capacity })) };
    },
  });
}
