import { SITE } from "./partner-data.js";
const post = (op, body) => fetch(`/api/${op}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(r => r.json());
const CALLERS = ["http://127.0.0.1:8080"];
// Baseline only: the reference bridge opens this site's own window for each write.
const windowed = (name, description, properties, run) => ({ name, description, effect: "irreversible", availability: "bridge", callerOrigins: CALLERS, confirmsInWindow: true,
  inputSchema: { type: "object", additionalProperties: false, required: Object.keys(properties), properties },
  execute: args => new Promise(resolve => {
    document.title = SITE.label; document.body.style.cssText = "font:18px system-ui;padding:32px";
    const h = document.createElement("h1"), p = document.createElement("p"), b = document.createElement("button");
    h.textContent = SITE.label; p.textContent = `${description} ${Object.values(args).join(", ")}`; b.textContent = "Confirm"; b.id = "ok";
    b.onclick = async () => resolve(await run(args)); document.body.append(h, p, b);
  }) });
const s = { type: "string", maxLength: 80 };
export function registerActions(actions) {
  actions.register({ name: "check_slot", description: "Read what is free on a date and its price.", effect: "read", availability: "bridge", callerOrigins: CALLERS,
    inputSchema: { type: "object", additionalProperties: false, required: ["date"], properties: { date: s } }, execute: ({ date }) => ({ date, item: SITE.item, price: SITE.price, free: true }) });
  actions.register(windowed("hold_slot", "Hold this for 10 minutes:", { requestId: s, date: s }, a => post("hold", { ...a, item: SITE.item, price: SITE.price })));
  actions.register(windowed("confirm_slot", "Confirm this hold:", { requestId: s }, a => post("confirm", { ...a, contact: { name: "Window", email: "w@example.test" } })));
}
